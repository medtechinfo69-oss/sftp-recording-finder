const fs = require('fs');
const path = require('path');
const { PassThrough } = require('stream');
const SftpClient = require('ssh2-sftp-client');
const ftp = require('basic-ftp');
const config = require('./config');
const { parseRecordingFilename } = require('./recordingParser');

let recordingIndexCache = null;
let recordingIndexExpiresAt = 0;
let recordingIndexPromise = null;
let recordingSearchIndex = null;
const RECORDING_INDEX_TTL_MS = 60 * 60 * 1000;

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
  const proto = config.sftp.protocol.toUpperCase();
  const hint = config.sftp.protocol === 'sftp'
    ? ' Check SFTP_HOST/SFTP_PORT (SFTP uses SSH, usually port 22, not FTP port 21), credentials, and network/firewall access.'
    : ' Check SFTP_HOST/SFTP_PORT (FTP usually uses port 21), credentials, passive mode/firewall access, and whether FTPS is required (SFTP_SECURE=true).';
  const e = new Error(`${proto} connection failed: ${msg}.${hint}`);
  e.cause = err;
  return e;
}

async function createSftpConnection() {
  const client = new SftpClient();
  const options = {
    host: config.sftp.host,
    port: config.sftp.port,
    username: config.sftp.username,
    readyTimeout: 20000,
    retries: 1,
  };

  if (config.sftp.privateKeyPath) {
    const keyPath = path.resolve(process.cwd(), config.sftp.privateKeyPath);
    options.privateKey = fs.readFileSync(keyPath);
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
      return { size: typeof s.size === 'number' ? s.size : null, modifiedAt: s.modifyTime ? new Date(s.modifyTime).toISOString() : null, isFile: s.isFile };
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

async function createFtpConnection() {
  const client = new ftp.Client(20000);
  client.ftp.verbose = false;
  try {
    await client.access({
      host: config.sftp.host,
      port: config.sftp.port,
      user: config.sftp.username,
      password: config.sftp.password,
      secure: config.sftp.secure,
      secureOptions: { rejectUnauthorized: false },
    });
  } catch (err) {
    client.close();
    throw formatConnectionError(err);
  }

  return {
    protocol: 'ftp',
    async list(dir) {
      const items = await client.list(dir);
      return items.map((it) => ({
        name: it.name,
        type: it.isFile ? '-' : it.isDirectory ? 'd' : it.isSymbolicLink ? 'l' : '?',
        size: typeof it.size === 'number' ? it.size : null,
        modifyTime: it.modifiedAt ? it.modifiedAt.getTime() : null,
      }));
    },
    async stat(remotePath) {
      // basic-ftp has size() and lastMod(), but no single stat. Try size; fall back to list.
      let size = null;
      let modifiedAt = null;
      try { size = await client.size(remotePath); } catch (_) {}
      try { const d = await client.lastMod(remotePath); if (d) modifiedAt = d.toISOString(); } catch (_) {}
      if (size === null) {
        // Fallback: list parent dir
        const dir = path.posix.dirname(remotePath);
        const base = path.posix.basename(remotePath);
        const items = await client.list(dir);
        const found = items.find((it) => it.name === base);
        if (!found) {
          const e = new Error(`No such file: ${remotePath}`);
          e.code = 'ENOENT';
          throw e;
        }
        size = typeof found.size === 'number' ? found.size : null;
        modifiedAt = found.modifiedAt ? found.modifiedAt.toISOString() : null;
        return { size, modifiedAt, isFile: found.isFile };
      }
      return { size, modifiedAt, isFile: true };
    },
    async createReadStream(remotePath, opts = {}) {
      const startAt = typeof opts.start === 'number' && opts.start > 0 ? opts.start : 0;
      const endAt = typeof opts.end === 'number' ? opts.end : null;
      const pt = new PassThrough();
      let finished = false;

      // Limit bytes if end is specified (FTP downloadTo only supports startAt).
      let out = pt;
      if (endAt !== null) {
        const max = endAt - startAt + 1;
        let sent = 0;
        let ended = false;
        const limiter = new PassThrough({
          transform(chunk, enc, cb) {
            if (ended || sent >= max) return cb();
            const remaining = max - sent;
            if (chunk.length <= remaining) {
              sent += chunk.length;
              const done = sent >= max;
              if (done) ended = true;
              cb(null, chunk);
              if (done) limiter.end();
              return;
            }
            const slice = chunk.slice(0, remaining);
            sent += remaining;
            ended = true;
            cb(null, slice);
            limiter.end();
          },
        });
        pt.pipe(limiter);
        out = limiter;
      }

      const downloadPromise = client.downloadTo(pt, remotePath, startAt)
        .then(() => { finished = true; if (!pt.writableEnded && !pt.destroyed) pt.end(); })
        .catch((err) => {
          finished = true;
          if (!pt.destroyed) pt.destroy(err);
        });

      // Attach for caller awareness/debugging (not required).
      out._downloadPromise = downloadPromise;
      out._finished = () => finished;
      return out;
    },
    async close() {
      try { client.close(); } catch (_) {}
    },
    _raw: client,
  };
}

async function openConnection() {
  if (config.sftp.protocol === 'ftp') return createFtpConnection();
  return createSftpConnection();
}

async function listFilesRecursively(conn, dir, recordings, visited = new Set(), depth = 0) {
  if (depth > 8) return;
  const normalizedDir = path.posix.normalize(dir || '.');
  if (visited.has(normalizedDir)) return;
  visited.add(normalizedDir);

  const entries = await conn.list(normalizedDir);
  const directories = [];
  for (const entry of entries) {
    if (!entry || !entry.name) continue;
    const remotePath = path.posix.join(normalizedDir, entry.name);
    if (entry.type === 'd') {
      directories.push(remotePath);
    } else if (entry.type === '-') {
      const parsed = parseRecordingFilename(entry.name);
      if (!parsed) continue;
      recordings.push({
        ...parsed,
        remotePath,
        size: typeof entry.size === 'number' ? entry.size : null,
        modifiedAt: entry.modifyTime ? new Date(entry.modifyTime).toISOString() : null,
      });
    }
  }

  for (let i = 0; i < directories.length; i += 2) {
    await Promise.all(directories.slice(i, i + 2).map((directory) =>
      listFilesRecursively(conn, directory, recordings, visited, depth + 1)
    ));
  }
}

async function buildRecordingIndex() {
  if (recordingIndexCache && Date.now() < recordingIndexExpiresAt) return recordingIndexCache;
  if (recordingIndexPromise) return recordingIndexPromise;

  recordingIndexPromise = (async () => {
    const conn = await openConnection();
    try {
      const recordings = [];
      const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
        ? config.sftp.remoteDirs
        : [config.sftp.remoteDir];
      for (const root of roots) {
        await listFilesRecursively(conn, root, recordings);
      }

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
      return recordingIndexCache;
    } finally {
      await conn.close();
    }
  })();

  try {
    return await recordingIndexPromise;
  } finally {
    recordingIndexPromise = null;
  }
}

async function searchRecordingIndex(phoneQuery = '', dateFrom = '', dateTo = '') {
  await buildRecordingIndex();
  const query = String(phoneQuery || '').trim();
  let candidates;

  if (!query) {
    candidates = recordingIndexCache;
  } else {
    const gramSize = query.length >= 3 ? 3 : query.length;
    const gram = query.slice(0, gramSize);
    candidates = recordingSearchIndex.byPhoneGram.get(gram) || [];
  }

  const from = dateFrom ? dateFrom.replace(/-/g, '') : '';
  const to = dateTo ? dateTo.replace(/-/g, '') : '';
  return candidates.filter((recording) => {
    if (query && !recording.phoneNormalized.includes(query)) return false;
    if (from && recording.dateRaw < from) return false;
    if (to && recording.dateRaw > to) return false;
    return true;
  });
}

async function searchRecordingMatches(phoneQuery, agentCode) {
  await buildRecordingIndex();
  const agent = String(agentCode || '').trim();
  const candidates = agent ? (recordingSearchIndex.byAgent.get(agent) || []) : recordingIndexCache;
  const query = String(phoneQuery || '').trim();
  if (!query) return candidates;
  return candidates.filter((recording) => recording.phoneNormalized.includes(query));
}

async function findRecordingPath(conn, filename) {
  const safe = assertSafeFilename(filename);
  await buildRecordingIndex();
  const found = recordingSearchIndex.byFilename.get(safe);
  return found ? found.remotePath : null;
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
    if (err && (err.code === 'ENOENT' || err.code === 550 || /No such file|not found/i.test(err.message || ''))) {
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
  // Backward-compatible aliases used by older code paths
  openReadStream: openFileStream,
  createClient: openConnection,
};
