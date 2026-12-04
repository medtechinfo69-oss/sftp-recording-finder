// Temporary diagnostic: walks the SFTP tree and reports raw filenames + parse results.
// Always returns HTTP 200 so fetch tools can read the body.
const { openConnection } = require('../src/sftpService');
const { parseRecordingFilename } = require('../src/recordingParser');
const config = require('../src/config');
const path = require('path');

module.exports = async (req, res) => {
  const started = Date.now();
  const timeoutMs = parseInt(req.query.timeout || '14', 10) * 1000;
  const out = { ok: true, ms: 0 };

  const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
    ? config.sftp.remoteDirs
    : [config.sftp.remoteDir];

  try {
    const conn = await openConnection();
    const sampleFiles = [];
    const sampleDirs = [];
    const parsedCount = { ok: 0, fail: 0 };
    const visited = new Set();
    let timedOut = false;

    const walk = async (dir, depth) => {
      if (timedOut) return;
      if (depth > 8) return;
      const normalizedDir = path.posix.normalize(dir || '.');
      if (visited.has(normalizedDir)) return;
      visited.add(normalizedDir);
      if (Date.now() - started > timeoutMs) { timedOut = true; return; }
      let entries = [];
      try {
        const timer = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000));
        entries = await Promise.race([conn.list(normalizedDir), timer]);
      } catch (e) {
        return;
      }
      const subdirs = [];
      for (const entry of entries) {
        if (!entry || !entry.name) continue;
        const remotePath = path.posix.join(normalizedDir, entry.name);
        if (entry.type === 'd') subdirs.push(remotePath);
        else if (entry.type === '-') {
          if (sampleFiles.length < 20) sampleFiles.push({ dir: normalizedDir, name: entry.name });
          const parsed = parseRecordingFilename(entry.name);
          if (parsed) parsedCount.ok++;
          else parsedCount.fail++;
        }
      }
      if (subdirs.length && sampleDirs.length < 10) {
        for (const d of subdirs.slice(0, 3)) sampleDirs.push(d);
      }
      for (let i = 0; i < subdirs.length && !timedOut; i += 16) {
        await Promise.all(subdirs.slice(i, i + 16).map((d) => walk(d, depth + 1)));
      }
    };

    try {
      await Promise.race([
        (async () => {
          for (const root of roots) await walk(root, 0);
        })(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('walk timed out')), timeoutMs)),
      ]);
    } catch (e) {
      out.timedOut = true;
    }
    out.timedOut = out.timedOut || timedOut;
    out.sampleFiles = sampleFiles;
    out.sampleDirs = sampleDirs;
    out.parsed = parsedCount;
    out.visitedDirs = visited.size;
    await conn.close().catch(() => {});
  } catch (err) {
    out.ok = false;
    out.error = err.message;
  }
  out.ms = Date.now() - started;
  return res.status(200).json(out);
};
