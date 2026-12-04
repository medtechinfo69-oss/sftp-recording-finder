// Temporary diagnostic: walks the SFTP tree counting dirs/files with progress,
// bounded by a race so it always returns within the fetch tool's window.
// phase=probe  -> top-level listing per root (fast)
// phase=count  -> recursive count with progress, race at ?timeout= (default 14)
const { openConnection } = require('../src/sftpService');
const config = require('../src/config');
const path = require('path');

module.exports = async (req, res) => {
  const started = Date.now();
  const phase = req.query.phase || 'probe';
  const timeoutMs = parseInt(req.query.timeout || '14', 10) * 1000;
  const out = { ok: true, phase, ms: 0 };

  const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
    ? config.sftp.remoteDirs
    : [config.sftp.remoteDir];

  try {
    const conn = await openConnection();
    out.roots = [];
    if (phase === 'probe') {
      try {
        for (const root of roots) {
          const t0 = Date.now();
          const entries = await conn.list(root);
          let dirs = 0, files = 0;
          for (const e of entries) {
            if (!e || !e.name) continue;
            if (e.type === 'd') dirs++;
            else if (e.type === '-') files++;
          }
          out.roots.push({ root, ms: Date.now() - t0, dirs, files });
        }
      } finally {
        await conn.close().catch(() => {});
      }
    } else {
      // Recursive count, mirroring listFilesRecursively, with progress counters
      const stats = { dirs: 0, files: 0, listErrors: 0, errorDirs: [] };
      const visited = new Set();
      const deadline = Date.now() + timeoutMs;
      let timedOut = false;

      const walk = async (dir, depth) => {
        if (timedOut) return;
        if (depth > 8) return;
        const normalizedDir = path.posix.normalize(dir || '.');
        if (visited.has(normalizedDir)) return;
        visited.add(normalizedDir);
        stats.dirs++;
        if (Date.now() > deadline) { timedOut = true; return; }
        let entries = [];
        try {
          entries = await conn.list(normalizedDir);
        } catch (e) {
          stats.listErrors++;
          if (stats.errorDirs.length < 10) stats.errorDirs.push({ dir: normalizedDir, error: e.message });
          return;
        }
        const subdirs = [];
        for (const entry of entries) {
          if (!entry || !entry.name) continue;
          const remotePath = path.posix.join(normalizedDir, entry.name);
          if (entry.type === 'd') subdirs.push(remotePath);
          else if (entry.type === '-') stats.files++;
        }
        for (let i = 0; i < subdirs.length && !timedOut; i += 4) {
          await Promise.all(subdirs.slice(i, i + 4).map((d) => walk(d, depth + 1)));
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
      out.stats = stats;
      out.timedOut = out.timedOut || timedOut;
      await conn.close().catch(() => {});
    }
  } catch (err) {
    out.ok = false;
    out.error = err.message;
  }
  out.ms = Date.now() - started;
  return res.status(200).json(out);
};
