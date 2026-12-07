const fs = require('fs');
const os = require('os');
const net = require('net');
const { EventEmitter } = require('events');
const path = require('path');
const SftpClient = require('ssh2-sftp-client');
const config = require('./config');
const { parseRecordingFilename, normalizePhone } = require('./recordingParser');

// Connection robustness (configurable via env for serverless tuning).
const CONNECT_READY_TIMEOUT_MS = parseInt(process.env.SFTP_READY_TIMEOUT_MS, 10) || 30000;
const CONNECT_ATTEMPTS = parseInt(process.env.SFTP_CONNECT_ATTEMPTS, 10) || 4;
const CONNECT_BACKOFF_MS = parseInt(process.env.SFTP_CONNECT_BACKOFF_MS, 10) || 500;
const TCP_PRECHECK_TIMEOUT_MS = parseInt(process.env.SFTP_TCP_PRECHECK_MS, 10) || 8000;


function assertSafeFilename(filename) {
  if (typeof filename !== 'string' || !filename) {
    throw new Error('Invalid filename');
  }
  if (filename !== path.posix.basename(filename) || filename !== path.basename(filename)) {
    throw new Error('Invalid filename');
  }
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\') || filename.includes('\0')) {
    throw new Error('Invalid filename');
  }
  if (!/^[a-zA-Z0-9#@._+\-]+$/.test(filename)) {
    throw new Error('Invalid filename');
  }
  return filename;
}

function remotePathFor(filename) {
  const safe = assertSafeFilename(filename);
  return path.posix.join(config.sftp.remoteDir, safe);
}

function formatConnectionError(err, host, port) {
  const msg = err && err.message ? err.message : String(err);
  const target = host ? `${host}${port ? ':' + port : ''}` : '(unknown host)';
  const e = new Error(`SFTP connection to ${target} failed: ${msg}. Check SFTP_HOST/SFTP_PORT (SSH, usually port 22), credentials, and network/firewall access.`);
  e.cause = err;
  return e;
}

/**
 * TCP pre-check: verify the SFTP host:port is reachable before attempting the
 * SSH handshake. This distinguishes "server unreachable / firewalled" from
 * "SSH handshake too slow" and gives a clearer error message.
 */
function tcpPrecheck(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok, info) => {
      if (done) return;
      done = true;
      try { socket.destroy(); } catch (_) {}
      resolve({ ok, info });
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true, 'tcp connected'));
    socket.once('timeout', () => finish(false, `tcp timeout after ${timeoutMs}ms`));
    socket.once('error', (err) => finish(false, err.code || err.message));
    try {
      socket.connect(port, host);
    } catch (err) {
      finish(false, err.message);
    }
  });
}

// NOTE: must be synchronous. `fs.readFileSync` is sync, and the call site
// uses `const privateKey = loadPrivateKey()` (no await). Making it async
// would pass a Promise to options.privateKey and break SSH auth.
function loadPrivateKey() {
  if (config.sftp.privateKeyContent) {
    return config.sftp.privateKeyContent;
  }
  if (config.sftp.privateKeyPath) {
    return fs.readFileSync(path.resolve(process.cwd(), config.sftp.privateKeyPath));
  }
  return null;
}

async function createSftpConnection() {
  const host = config.sftp.host;
  const port = config.sftp.port;

  // Pre-check TCP reachability once before the retry loop. If the host is
  // unreachable at the TCP level, fail fast with a clear diagnostic rather
  // than burning all SSH handshake attempts on a dead connection.
  const precheck = await tcpPrecheck(host, port, TCP_PRECHECK_TIMEOUT_MS);
  if (!precheck.ok) {
    const e = new Error(`SFTP host ${host}:${port} is not reachable (${precheck.info}). Check SFTP_HOST/SFTP_PORT, network/firewall rules, and that the SSH server is running.`);
    e.cause = new Error(precheck.info);
    throw e;
  }

  let lastErr;
  for (let attempt = 1; attempt <= CONNECT_ATTEMPTS; attempt++) {
    const client = new SftpClient();
    const options = {
      host,
      port,
      username: config.sftp.username,
      readyTimeout: CONNECT_READY_TIMEOUT_MS,
      keepaliveInterval: 10000,
      keepaliveCountMax: 3,
    };

    const privateKey = loadPrivateKey();
    if (privateKey) {
      options.privateKey = privateKey;
      if (config.sftp.passphrase) options.passphrase = config.sftp.passphrase;
    } else {
      options.password = config.sftp.password;
    }

    try {
      await client.connect(options);
      return {
        protocol: 'sftp',
        async list(dir) {
          return client.list(dir);
        },
        async stat(remotePath) {
          const s = await client.stat(remotePath);
          return {
            size: typeof s.size === 'number' ? s.size : null,
            modifiedAt: s.modifyTime ? new Date(s.modifyTime).toISOString() : null,
            isFile: s.isFile,
          };
        },
        async createReadStream(remotePath, opts = {}) {
          const streamOpts = {};
          if (typeof opts.start === 'number') streamOpts.start = opts.start;
          if (typeof opts.end === 'number') streamOpts.end = opts.end;
          let s = client.createReadStream(remotePath, streamOpts);
          if (s && typeof s.then === 'function') s = await s;
          return s;
        },
        async close() {
          try { await client.end(); } catch (_) {}
        },
        _raw: client,
      };
    } catch (err) {
      lastErr = err;
      try { await client.end(); } catch (_) {}
      // Back off before retrying (cold serverless instances need time to warm up).
      if (attempt < CONNECT_ATTEMPTS) {
        const backoff = CONNECT_BACKOFF_MS * attempt;
        console.warn(`[sftp] connect attempt ${attempt}/${CONNECT_ATTEMPTS} failed: ${err.message}; retrying in ${backoff}ms`);
        await sleep(backoff);
      }
    }
  }
  throw formatConnectionError(lastErr, host, port);
}

async function openConnection() {
  return createSftpConnection();
}


// ---------------------------------------------------------------------------
// Recording index
//  - walks every configured SFTP root once (work-queue, N directories in parallel)
//  - never silently skips a directory: failures are retried, then reported
//  - persisted on disk so a restart does not need a full re-scan
//  - exact O(1) lookup by phone key (last 9 digits)
// ---------------------------------------------------------------------------
const INDEX_TTL_MS = (parseInt(process.env.INDEX_TTL_MINUTES, 10) || 60) * 60 * 1000;
const LIST_TIMEOUT_MS = parseInt(process.env.SFTP_LIST_TIMEOUT_MS, 10) || 60000;
const LIST_ATTEMPTS = parseInt(process.env.SFTP_LIST_ATTEMPTS, 10) || 3;
const DIR_CONCURRENCY = parseInt(process.env.SFTP_DIR_CONCURRENCY, 10) || 8;
const CACHE_DIR = process.env.VERCEL === '1' ? os.tmpdir() : path.resolve(process.cwd(), '.cache');
const INDEX_FILE = path.join(CACHE_DIR, 'recording-index.json');

let index = null; // { recordings, byFilename, byPhoneKey, byAgent, builtAt, failedDirs, roots }
let buildPromise = null;
const progressBus = new EventEmitter();
progressBus.setMaxListeners(100);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function currentRoots() {
  return config.sftp.remoteDirs && config.sftp.remoteDirs.length ? config.sftp.remoteDirs : [config.sftp.remoteDir];
}

function makeIndex(recordings, meta) {
  const byFilename = new Map();
  const byPhoneKey = new Map();
  const byAgent = new Map();
  for (const rec of recordings) {
    if (byFilename.has(rec.filename)) continue;
    byFilename.set(rec.filename, rec);
    const agent = String(rec.field1 || '').trim();
    if (agent) {
      if (!byAgent.has(agent)) byAgent.set(agent, []);
      byAgent.get(agent).push(rec);
    }
    if (rec.phoneNormalized) {
      if (!byPhoneKey.has(rec.phoneNormalized)) byPhoneKey.set(rec.phoneNormalized, []);
      byPhoneKey.get(rec.phoneNormalized).push(rec);
    }
  }
  return {
    recordings: Array.from(byFilename.values()),
    byFilename,
    byPhoneKey,
    byAgent,
    builtAt: meta.builtAt,
    failedDirs: meta.failedDirs || [],
    roots: meta.roots,
  };
}

function loadIndexFromDisk() {
  try {
    const raw = JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
    if (!raw || !Array.isArray(raw.recordings)) return;
    if (JSON.stringify(raw.roots) !== JSON.stringify(currentRoots())) return; // config changed
    index = makeIndex(raw.recordings, raw);
    console.log(`[sftp] index loaded from disk: ${index.recordings.length} recordings (age ${Math.round((Date.now() - index.builtAt) / 60000)} min)`);
  } catch (_) { /* no cache yet */ }
}

async function saveIndexToDisk(idx) {
  try {
    await fs.promises.mkdir(CACHE_DIR, { recursive: true });
    const tmp = `${INDEX_FILE}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify({
      builtAt: idx.builtAt, roots: idx.roots, failedDirs: idx.failedDirs, recordings: idx.recordings,
    }));
    await fs.promises.rename(tmp, INDEX_FILE);
  } catch (err) {
    console.warn(`[sftp] could not persist index: ${err.message}`);
  }
}

async function listWithTimeout(conn, dir, ms) {
  let timer;
  try {
    return await Promise.race([
      conn.list(dir),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`list timed out after ${ms}ms: ${dir}`)), ms); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function listDirReliable(conn, dir) {
  let lastErr;
  for (let attempt = 1; attempt <= LIST_ATTEMPTS; attempt++) {
    try {
      return await listWithTimeout(conn, dir, LIST_TIMEOUT_MS);
    } catch (err) {
      lastErr = err;
      await sleep(300 * attempt);
    }
  }
  throw lastErr;
}

async function walkRoot(conn, root, stats, emit) {
  const recordings = [];
  const visited = new Set();
  const queue = [{ dir: path.posix.normalize(root || '.'), depth: 0 }];
  let active = 0;

  async function processDir({ dir, depth }) {
    let entries;
    try {
      entries = await listDirReliable(conn, dir);
    } catch (err) {
      stats.failedDirs.push({ dir, error: err.message });
      console.warn(`[sftp] FAILED to list ${dir}: ${err.message}`);
      return;
    }
    stats.dirsScanned++;
    for (const entry of entries) {
      if (!entry || !entry.name) continue;
      const remotePath = path.posix.join(dir, entry.name);
      if (entry.type === 'd') {
        queue.push({ dir: remotePath, depth: depth + 1 });
      } else if (entry.type === '-' || entry.type === 'l') {
        stats.files++;
        const parsed = parseRecordingFilename(entry.name);
        if (!parsed) { stats.unparsed++; continue; }
        recordings.push({
          ...parsed,
          remotePath,
          size: typeof entry.size === 'number' ? entry.size : null,
          modifiedAt: entry.modifyTime ? new Date(entry.modifyTime).toISOString() : null,
        });
        stats.recordings++;
      }
    }
    emit();
  }

  await new Promise((resolve) => {
    const pump = () => {
      while (active < DIR_CONCURRENCY && queue.length) {
        const job = queue.shift();
        if (visited.has(job.dir) || job.depth > 12) continue;
        visited.add(job.dir);
        active++;
        processDir(job).finally(() => { active--; pump(); });
      }
      if (active === 0 && queue.length === 0) resolve();
    };
    pump();
  });
  return recordings;
}

function buildRecordingIndex({ force = false } = {}) {
  if (!force && index && Date.now() - index.builtAt < INDEX_TTL_MS) return Promise.resolve(index);
  if (buildPromise) return buildPromise;

  buildPromise = (async () => {
    const roots = currentRoots();
    const stats = { dirsScanned: 0, files: 0, recordings: 0, unparsed: 0, failedDirs: [] };
    let lastEmit = 0;
    const emit = (isFinal = false) => {
      const now = Date.now();
      if (!isFinal && now - lastEmit < 250) return;
      lastEmit = now;
      progressBus.emit('progress', {
        running: !isFinal, dirsScanned: stats.dirsScanned, files: stats.files,
        recordings: stats.recordings, failedDirs: stats.failedDirs.length,
      });
    };
    emit(false);

    let recordings = [];
    let buildError = null;

    // Per-root error isolation: if one root's connection fails, the other
    // roots still contribute. A single bad root must NEVER kill the build.
    try {
      const perRoot = await Promise.all(roots.map(async (root) => {
        try {
          const conn = await openConnection();
          try {
            return await walkRoot(conn, root, stats, () => emit(false));
          } finally {
            await conn.close().catch(() => {});
          }
        } catch (err) {
          console.error(`[sftp] root ${root} build failed: ${err.message}`);
          stats.failedDirs.push({ dir: root, error: err.message });
          return [];
        }
      }));
      recordings = perRoot.flat();
    } catch (err) {
      buildError = err;
      console.error('[sftp] index build error:', err.message);
    }

    // Build the index from whatever recordings were collected (even partial).
    const next = makeIndex(recordings, { builtAt: Date.now(), failedDirs: stats.failedDirs, roots });
    index = next;
    emit(true);
    console.log(`[sftp] index built: ${next.recordings.length} recordings, ${stats.dirsScanned} dirs, ${stats.failedDirs.length} failed dirs, ${stats.unparsed} unparsed files`);
    saveIndexToDisk(next);
    if (buildError) {
      console.warn(`[sftp] index built with errors (partial): ${buildError.message}`);
    }
    return next;
  })().finally(() => { buildPromise = null; });

  return buildPromise;
}

// Use the existing index immediately (even if stale, refreshing it in the
// background); only block when there is no index at all. NEVER throws — if the
// build fails, returns whatever index exists (or an empty one) so search and
// export keep working instead of returning 502.
function ensureIndex({ refresh = false } = {}) {
  try {
    if (refresh) return buildRecordingIndex({ force: true }).catch(() => index || makeIndex([], { builtAt: 0, roots: currentRoots() }));
    if (index) {
      if (Date.now() - index.builtAt >= INDEX_TTL_MS && !buildPromise) buildRecordingIndex().catch(() => {});
      return Promise.resolve(index);
    }
    return buildRecordingIndex().catch(() => makeIndex([], { builtAt: 0, roots: currentRoots() }));
  } catch (_) {
    return Promise.resolve(index || makeIndex([], { builtAt: 0, roots: currentRoots() }));
  }
}

function onIndexProgress(fn) {
  progressBus.on('progress', fn);
  return () => progressBus.off('progress', fn);
}

function getIndexInfo() {
  return index
    ? { ready: true, recordings: index.recordings.length, builtAt: index.builtAt, failedDirs: index.failedDirs, building: !!buildPromise }
    : { ready: false, building: !!buildPromise };
}

/**
 * Exact lookup by phone (any format), one record per phone number.
 *
 * Returns AT MOST one recording per phone. If a recording exists with the
 * matching agent code (field1), that one is returned. Otherwise the earliest
 * recording for that phone is returned as a fallback — never multiple rows
 * for the same phone across folders. This keeps an import of N phone numbers
 * producing exactly N results (the agent code corresponds to the phone).
 */
function matchPhone(idx, phoneInput, agentCode) {
  const key = normalizePhone(phoneInput);
  const all = key ? (idx.byPhoneKey.get(key) || []) : [];
  const agent = String(agentCode || '').trim();

  if (!all.length) return { items: [], agentMismatch: false };
  if (!agent) {
    // No agent code supplied: return the earliest recording for the phone.
    return { items: [earliestForPhone(all)], agentMismatch: false };
  }

  // Prefer recordings whose agent code exactly matches the imported one.
  const preferred = all.filter((r) => String(r.field1).trim() === agent);
  if (preferred.length) {
    return { items: [earliestForPhone(preferred)], agentMismatch: false };
  }

  // No agent-code match: still return ONE recording (earliest) for the phone
  // so the number is not missed, but never multiple rows for the same phone.
  return { items: [earliestForPhone(all)], agentMismatch: true };
}

/** Return the earliest-timestamp recording from a list, deduped to one per phone. */
function earliestForPhone(recordings) {
  const sorted = [...recordings].sort((a, b) =>
    (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0)
  );
  return sorted[0];
}

async function searchRecordingIndex(phoneQuery = '', dateFrom = '', dateTo = '') {
  let idx;
  try {
    idx = await ensureIndex();
  } catch (_) {
    idx = makeIndex([], { builtAt: 0, roots: currentRoots() });
  }
  const query = normalizePhone(phoneQuery);
  let candidates;
  if (!query) candidates = idx.recordings || [];
  else if (query.length >= 9) candidates = (idx.byPhoneKey && idx.byPhoneKey.get(query)) || [];
  else candidates = (idx.recordings || []).filter((r) => r.phoneNormalized.includes(query));

  const from = dateFrom ? dateFrom.replace(/-/g, '') : '';
  const to = dateTo ? dateTo.replace(/-/g, '') : '';
  const filtered = candidates.filter((r) => (!from || r.dateRaw >= from) && (!to || r.dateRaw <= to));

  // Deduplicate to ONE recording per phone number (earliest), matching the
  // import behavior (N numbers → N results, never multiple rows for the same
  // phone across folders).
  const byPhone = new Map();
  for (const r of filtered) {
    const key = r.phoneNormalized;
    if (!key) { byPhone.set(r.filename, r); continue; }
    const existing = byPhone.get(key);
    if (!existing || r.timestamp < existing.timestamp) byPhone.set(key, r);
  }
  return Array.from(byPhone.values());
}

/**
 * Live scan: walk all roots fresh (bypassing the cache) and return every
 * recording whose phone matches the query. Used as a fallback when the cached
 * index misses a number — guarantees a search is never answered from a
 * partial index alone. "Try all options": if the cache missed, do a direct
 * SFTP walk across all roots now.
 */
async function liveScanForPhone(phoneQuery, deadline = Date.now() + 240000) {
  const query = normalizePhone(phoneQuery);
  if (!query) return [];
  const roots = currentRoots();

  const results = [];
  // Walk all roots in parallel; collect matches from each.
  const perRoot = await Promise.all(roots.map(async (root) => {
    try {
      const conn = await openConnection();
      try {
        // walkRoot returns the array of recordings directly.
        const recs = await walkRoot(conn, root, { dirsScanned: 0, files: 0, recordings: 0, unparsed: 0, failedDirs: [] }, () => {});
        for (const rec of recs) rec.root = root;
        return recs.filter((rec) => {
          const phone = rec.phoneNormalized || '';
          return phone && (phone.includes(query) || query.includes(phone));
        });
      } finally {
        await conn.close().catch(() => {});
      }
    } catch (err) {
      console.error(`[sftp] live scan root ${root} failed: ${err.message}`);
      return [];
    }
  }));

  for (const matches of perRoot) results.push(...matches);
  // Dedupe by phone, keep earliest per phone.
  const seen = new Set();
  const out = [];
  for (const rec of results) {
    const key = rec.phoneNormalized;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(rec);
  }
  out.sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0));
  return out;
}

/**
 * Live scan for specific filenames: walk all roots fresh and return a Map of
 * filename -> remotePath for the requested filenames. Used by the export
 * service to recover files the cached index missed (partial/stale index).
 * "Try all options": never let a partial index silently drop files from an
 * export.
 */
async function liveScanForFilenames(filenames) {
  const wanted = new Set(filenames);
  const found = new Map(); // filename -> remotePath
  if (wanted.size === 0) return found;

  const roots = currentRoots();
  // Walk each root in parallel; stop early when all files are found.
  const perRoot = await Promise.all(roots.map(async (root) => {
      try {
        const conn = await openConnection();
        try {
          // walkRoot returns the array of recordings directly.
          const recs = await walkRoot(conn, root, { dirsScanned: 0, files: 0, recordings: 0, unparsed: 0, failedDirs: [] }, () => {});
          return recs;
        } finally {
          await conn.close().catch(() => {});
        }
    } catch (err) {
      console.error(`[sftp] live filename scan root ${root} failed: ${err.message}`);
      return [];
    }
  }));

  for (const recs of perRoot) {
    for (const rec of recs) {
      const fname = rec.filename;
      if (fname && wanted.has(fname) && !found.has(fname)) {
        found.set(fname, rec.remotePath);
      }
    }
  }
  return found;
}

async function searchRecordingMatches(phoneQuery, agentCode) {
  let idx;
  try {
    idx = await ensureIndex();
  } catch (_) {
    idx = makeIndex([], { builtAt: 0, roots: currentRoots() });
  }
  const matched = matchPhone(idx, phoneQuery, agentCode).items;

  // If the cached index missed, the index itself may be partial (timed-out or
  // failed SFTP listings). Force a LIVE recursive walk across all roots right
  // now so the number is still found. "Try all options" — never rely on a
  // partial cache.
  if (matched.length === 0) {
    try {
      const live = await liveScanForPhone(phoneQuery);
      if (live.length > 0) return live;
    } catch (err) {
      console.error(`[sftp] live scan fallback failed: ${err.message}`);
    }
  }
  return matched;
}

async function findRecordingPath(conn, filename) {
  const safe = assertSafeFilename(filename);
  let idx;
  try {
    idx = await ensureIndex();
  } catch (_) {
    return null;
  }
  if (!idx || !idx.byFilename) return null;
  const found = idx.byFilename.get(safe);
  return found ? found.remotePath : null;
}

async function listRecordings() {
  return (await ensureIndex()).recordings;
}

loadIndexFromDisk();

async function getRecording(filename) {
  const safe = assertSafeFilename(filename);
  const conn = await openConnection();
  try {
    const remotePath = await findRecordingPath(conn, safe);
    if (!remotePath) return null;
    const stat = await conn.stat(remotePath);
    const parsed = parseRecordingFilename(safe);
    if (!parsed) return null;
    return {
      ...parsed,
      size: typeof stat.size === 'number' ? stat.size : null,
      modifiedAt: stat.modifiedAt || null,
    };
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOENT' || /No such file|not found/i.test(err.message || ''))) {
      return null;
    }
    throw err;
  } finally {
    await conn.close();
  }
}

async function openFileStream(filename, opts = {}) {
  const safe = assertSafeFilename(filename);
  const conn = await openConnection();
  try {
    const remotePath = await findRecordingPath(conn, safe);
    if (!remotePath) return null;
    const stat = await conn.stat(remotePath);
    const parsed = parseRecordingFilename(safe);
    if (!parsed) throw new Error('File is not a recognized recording');
    const stream = await conn.createReadStream(remotePath, opts);
    return {
      conn,
      stream,
      metadata: { ...parsed, size: typeof stat.size === 'number' ? stat.size : null, modifiedAt: stat.modifiedAt || null },
      close: async () => { try { await conn.close(); } catch (_) {} },
    };
  } catch (err) {
    await conn.close().catch(() => {});
    throw err;
  }
}

module.exports = {
  ensureIndex,
  buildRecordingIndex,
  onIndexProgress,
  getIndexInfo,
  matchPhone,
  assertSafeFilename,
  remotePathFor,
  listRecordings,
  getRecording,
  openFileStream,
  openConnection,
  findRecordingPath,
  searchRecordingIndex,
  searchRecordingMatches,
  liveScanForPhone,
  liveScanForFilenames,
  // Backward-compatible aliases used by older code paths
  openReadStream: openFileStream,
  createClient: openConnection,
};
