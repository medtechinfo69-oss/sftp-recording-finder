const fs = require('fs');
const path = require('path');
const SftpClient = require('ssh2-sftp-client');
const config = require('./config');
const { parseRecordingFilename } = require('./recordingParser');

let recordingIndexCache = null;
let recordingIndexExpiresAt = 0;
let recordingIndexPromise = null;
let recordingSearchIndex = null;
let skippedFileNames = [];
const RECORDING_INDEX_TTL_MS = 60 * 60 * 1000;
// Live-scan result cache + concurrency limiter so many concurrent search misses
// don't each open a full set of SFTP connections (a connection storm that would
// time out). Results are keyed by phone and reused for a short TTL.
const LIVE_SCAN_TTL_MS = 10 * 60 * 1000;
const liveScanCache = new Map();
let liveScanActive = 0;
const LIVE_SCAN_MAX_CONCURRENCY = 2;
const liveScanWaiters = [];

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

function formatConnectionError(err) {
  const msg = err && err.message ? err.message : String(err);
  const e = new Error(`SFTP connection failed: ${msg}. Check SFTP_HOST/SFTP_PORT (SSH, usually port 22), credentials, and network/firewall access.`);
  e.cause = err;
  return e;
}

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
  const client = new SftpClient();
  const options = {
    host: config.sftp.host,
    port: config.sftp.port,
    username: config.sftp.username,
    readyTimeout: 20000,
    retries: 1,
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
  } catch (err) {
    try { await client.end(); } catch (_) {}
    throw formatConnectionError(err);
  }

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
}

async function openConnection() {
  return createSftpConnection();
}

async function listWithTimeout(conn, dir, ms = 15000) {
  let timer;
  try {
    return await Promise.race([
      conn.list(dir),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`list timed out after ${ms}ms: ${dir}`)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function listDirWithRetry(conn, dir, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await listWithTimeout(conn, dir);
    } catch (err) {
      lastErr = err;
      // Brief pause before retry.
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw lastErr;
}

async function listFilesRecursively(conn, dir, recordings, visited = new Set(), depth = 0, deadline = 0) {
  if (depth > 8) return 0;
  // Stop walking if the build deadline has passed.
  if (deadline && Date.now() > deadline) return 0;
  const normalizedDir = path.posix.normalize(dir || '.');
  if (visited.has(normalizedDir)) return 0;
  visited.add(normalizedDir);

  let entries;
  try {
    entries = await listDirWithRetry(conn, normalizedDir);
  } catch (err) {
    // A single unreadable/stalled directory must not break the whole index build.
    console.warn(`[sftp] skipping unreadable directory ${normalizedDir}: ${err.message}`);
    return 0;
  }
  let skippedFiles = 0;
  const directories = [];
  for (const entry of entries) {
    if (!entry || !entry.name) continue;
    const remotePath = path.posix.join(normalizedDir, entry.name);
    if (entry.type === 'd') {
      directories.push(remotePath);
    } else if (entry.type === '-') {
      const parsed = parseRecordingFilename(entry.name);
      if (!parsed) {
        skippedFiles++;
        // Collect sample skipped filenames for diagnostics (first 50 per root).
        if (skippedFileNames.length < 200) skippedFileNames.push({ dir: normalizedDir, name: entry.name });
        continue;
      }
      recordings.push({
        ...parsed,
        remotePath,
        size: typeof entry.size === 'number' ? entry.size : null,
        modifiedAt: entry.modifyTime ? new Date(entry.modifyTime).toISOString() : null,
      });
    }
  }

  for (let i = 0; i < directories.length; i += 4) {
    await Promise.all(directories.slice(i, i + 4).map((directory) =>
      listFilesRecursively(conn, directory, recordings, visited, depth + 1, deadline).then((n) => { skippedFiles += n; })
    ));
  }
  return skippedFiles;
}

// Hard deadline for the index build (ms). If exceeded, return whatever was
// collected so far rather than throwing — a partial index is still useful.
const RECORDING_INDEX_BUILD_TIMEOUT_MS = 120000;

async function buildRecordingIndex() {
  if (recordingIndexCache && Date.now() < recordingIndexExpiresAt) return recordingIndexCache;
  if (recordingIndexPromise) return recordingIndexPromise;

  recordingIndexPromise = (async () => {
    const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
      ? config.sftp.remoteDirs
      : [config.sftp.remoteDir];
    skippedFileNames = [];
    const buildStart = Date.now();
    const deadline = buildStart + RECORDING_INDEX_BUILD_TIMEOUT_MS;

    let recordings = [];
    let totalSkipped = 0;
    let buildError = null;

    try {
      // Open one SFTP connection per root and walk all roots in parallel.
      // Each connection keeps its own 4-way in-root parallelism, which the SFTP
      // client's single channel can handle safely.
      // If one root fails, the others still contribute — a single bad root must
      // not break the entire index build.
      const perRoot = await Promise.all(roots.map(async (root) => {
        try {
          const conn = await openConnection();
          try {
            const recs = [];
            const skipped = await listFilesRecursively(conn, root, recs, new Set(), 0, deadline);
            for (const rec of recs) rec.root = root;
            return { root, recordings: recs, skipped, error: null };
          } finally {
            await conn.close().catch(() => {});
          }
        } catch (err) {
          console.error(`[sftp] root ${root} build failed: ${err.message}`);
          return { root, recordings: [], skipped: 0, error: err.message };
        }
      }));

      recordings = perRoot.flatMap((r) => r.recordings);
      for (const r of perRoot) totalSkipped += r.skipped;
      for (const r of perRoot) {
        console.log(`[sftp] root ${r.root}: ${r.recordings.length} recordings, ${r.skipped} skipped`);
      }
      console.log(`[sftp] index build: ${recordings.length} recordings indexed across ${perRoot.length} roots, ${totalSkipped} files skipped (unparseable)`);
    } catch (err) {
      buildError = err;
      console.error('[sftp] index build error:', err.message);
      // Continue with whatever recordings were collected so far.
    }

    // Build the search index from whatever recordings we have.
    const unique = new Map();
    const byFilename = new Map();
    const byPhoneGram = new Map();
    const byAgent = new Map();

    for (const recording of recordings) {
      if (unique.has(recording.filename)) continue;
      unique.set(recording.filename, recording);
      byFilename.set(recording.filename, recording);

      const agent = String(recording.field1 || '').trim();
      if (agent) {
        if (!byAgent.has(agent)) byAgent.set(agent, []);
        byAgent.get(agent).push(recording);
      }

      const phone = recording.phoneNormalized || '';
      if (phone) {
        const grams = new Set();
        const gramSize = phone.length >= 3 ? 3 : phone.length;
        for (let i = 0; i <= phone.length - gramSize; i++) grams.add(phone.slice(i, i + gramSize));
        for (const gram of grams) {
          if (!byPhoneGram.has(gram)) byPhoneGram.set(gram, []);
          byPhoneGram.get(gram).push(recording);
        }
      }
    }

    recordingIndexCache = Array.from(unique.values());
    recordingSearchIndex = { byFilename, byPhoneGram, byAgent };
    recordingIndexExpiresAt = Date.now() + RECORDING_INDEX_TTL_MS;
    if (buildError) {
      console.warn(`[sftp] index built with errors (partial): ${recordings.length} recordings, ${buildError.message}`);
    }
    return recordingIndexCache;
  })();

  try {
    return await recordingIndexPromise;
  } finally {
    recordingIndexPromise = null;
  }
}

/**
 * Bidirectional phone match: returns true if the recording's phone contains
 * the query OR the query contains the recording's phone. This handles cases
 * where one side has a country code the other lacks (e.g. filename has
 * "767456486" but the XLSX has "+49767456486", or vice versa).
 */
function phoneMatches(recordingPhone, query) {
  if (!recordingPhone || !query) return false;
  return recordingPhone.includes(query) || query.includes(recordingPhone);
}

async function searchRecordingIndex(phoneQuery = '', dateFrom = '', dateTo = '') {
  await buildRecordingIndex();
  const query = String(phoneQuery || '').trim();
  const cache = recordingIndexCache || [];
  const searchIndex = recordingSearchIndex || { byPhoneGram: new Map(), byAgent: new Map(), byFilename: new Map() };
  let candidates;

  if (!query) {
    candidates = cache;
  } else {
    const gramSize = query.length >= 3 ? 3 : query.length;
    const gram = query.slice(0, gramSize);
    candidates = searchIndex.byPhoneGram.get(gram) || [];
    // If the gram index misses (e.g. country-code mismatch), scan all recordings.
    if (candidates.length === 0) candidates = cache;
  }

  const from = dateFrom ? dateFrom.replace(/-/g, '') : '';
  const to = dateTo ? dateTo.replace(/-/g, '') : '';
  return candidates.filter((recording) => {
    if (query && !phoneMatches(recording.phoneNormalized, query)) return false;
    if (from && recording.dateRaw < from) return false;
    if (to && recording.dateRaw > to) return false;
    return true;
  });
}

async function searchRecordingMatches(phoneQuery, agentCode) {
  await buildRecordingIndex();
  const agent = String(agentCode || '').trim();
  const query = String(phoneQuery || '').trim();
  const cache = recordingIndexCache || [];
  const searchIndex = recordingSearchIndex || { byPhoneGram: new Map(), byAgent: new Map(), byFilename: new Map() };
  if (!query) {
    return agent ? (searchIndex.byAgent.get(agent) || []) : cache;
  }

  // First: match phone + agent code together. Show only records with the SAME
  // agent code so the download matches the expected agent.
  const agentCandidates = agent ? (searchIndex.byAgent.get(agent) || []) : [];
  const agentMatches = agentCandidates.filter((recording) => phoneMatches(recording.phoneNormalized, query));
  if (agentMatches.length > 0) return agentMatches;

  // Fallback: the agent code in the XLSX may not match the agent code embedded
  // in the filename. Force a phone-only search across ALL recordings (all roots)
  // so a number is never missed just because the agent code differs.
  // Bidirectional matching handles country-code mismatches between XLSX and filename.
  // Return ONE record per phone number (earliest timestamp) to avoid showing
  // multiple duplicate rows for the same phone across folders.
  const seenPhones = new Set();
  const matched = [];
  for (const recording of cache) {
    if (!phoneMatches(recording.phoneNormalized, query)) continue;
    const key = recording.phoneNormalized;
    if (seenPhones.has(key)) continue;
    seenPhones.add(key);
    matched.push(recording);
  }

  // If the cached index missed, the index itself may be partial (timed-out SFTP
  // listings). Force a LIVE recursive walk across all roots right now so the
  // number is still found. "Search more and more" — never rely on a partial cache.
  if (matched.length === 0) {
    try {
      const live = await liveScanForPhone(query);
      if (live.length > 0) return live;
    } catch (err) {
      console.error(`[sftp] live scan fallback failed: ${err.message}`);
    }
  }

  // Sort by timestamp ascending so the earliest recording for a phone is shown.
  matched.sort((a, b) => (a.timestamp < b.timestamp ? -1 : a.timestamp > b.timestamp ? 1 : 0));
  return matched;
}

/**
 * Live scan: walk all roots fresh (bypassing the cache) and return every
 * recording whose phone matches the query. Used as a fallback when the
 * cached index misses a number — guarantees a search is never answered from
 * a partial index alone. "Force to find it in all folders, search more and
 * more": if the cache missed, do a direct SFTP walk now.
 *
 * Results are cached per phone (10 min TTL) and concurrency is capped so a
 * batch of misses doesn't open a connection storm.
 */
function liveScanSlot() {
  return new Promise((resolve) => {
    liveScanWaiters.push(resolve);
  });
}

async function acquireLiveScanSlot() {
  if (liveScanActive < LIVE_SCAN_MAX_CONCURRENCY) {
    liveScanActive++;
    return;
  }
  await liveScanSlot();
  liveScanActive++;
}

function releaseLiveScanSlot() {
  liveScanActive--;
  const next = liveScanWaiters.shift();
  if (next && liveScanActive < LIVE_SCAN_MAX_CONCURRENCY) {
    liveScanActive++;
    next();
  }
}

async function liveScanForPhone(phoneQuery, deadline = Date.now() + 240000) {
  const query = String(phoneQuery || '').trim();
  if (!query) return [];
  const cacheKey = query;
  const cached = liveScanCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.results;

  await acquireLiveScanSlot();
  try {
    const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
      ? config.sftp.remoteDirs
      : [config.sftp.remoteDir];

    const results = [];
    // Walk all roots in parallel; collect matches from each.
    const perRoot = await Promise.all(roots.map(async (root) => {
      try {
        const conn = await openConnection();
        try {
          const recs = [];
          await listFilesRecursively(conn, root, recs, new Set(), 0, deadline);
          for (const rec of recs) rec.root = root;
          return recs.filter((rec) => phoneMatches(rec.phoneNormalized, query));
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

    // Cache even empty results briefly so a burst of the same miss doesn't re-scan.
    liveScanCache.set(cacheKey, { results: out, expiresAt: Date.now() + LIVE_SCAN_TTL_MS });
    return out;
  } finally {
    releaseLiveScanSlot();
  }
}

async function liveScanForFilename(filename, deadline = Date.now() + 240000) {
  const safe = assertSafeFilename(filename);
  const cacheKey = `file:${safe}`;
  const cached = liveScanCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) return cached.results;

  await acquireLiveScanSlot();
  try {
    const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
      ? config.sftp.remoteDirs
      : [config.sftp.remoteDir];

    // Walk all roots in parallel and look for the exact filename.
    const perRoot = await Promise.all(roots.map(async (root) => {
      try {
        const conn = await openConnection();
        try {
          const recs = [];
          await listFilesRecursively(conn, root, recs, new Set(), 0, deadline);
          const found = recs.find((rec) => rec.filename === safe);
          return found ? found.remotePath : null;
        } finally {
          await conn.close().catch(() => {});
        }
      } catch (err) {
        console.error(`[sftp] live filename scan root ${root} failed: ${err.message}`);
        return null;
      }
    }));
    const result = perRoot.find((p) => p) || null;
    liveScanCache.set(cacheKey, { results: result, expiresAt: Date.now() + LIVE_SCAN_TTL_MS });
    return result;
  } finally {
    releaseLiveScanSlot();
  }
}

async function findRecordingPath(conn, filename) {
  const safe = assertSafeFilename(filename);
  await buildRecordingIndex();
  const found = recordingSearchIndex.byFilename.get(safe);
  if (found && found.remotePath) return found.remotePath;
  // Cache miss (e.g. partial index): resolve via a live filename scan so a
  // recording found only by the live phone scan is still downloadable.
  return liveScanForFilename(safe);
}

async function listRecordings() {
  return buildRecordingIndex();
}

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
  assertSafeFilename,
  remotePathFor,
  listRecordings,
  getRecording,
  openFileStream,
  openConnection,
  findRecordingPath,
  searchRecordingIndex,
  searchRecordingMatches,
  getSkippedFileNames: () => skippedFileNames,
  // Backward-compatible aliases used by older code paths
  openReadStream: openFileStream,
  createClient: openConnection,
};
