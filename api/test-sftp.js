// Temporary diagnostic: probes SFTP roots and optionally runs the full index build.
// Always returns HTTP 200 so fetch tools can read the body.
// phase=probe  -> per-root top-level listing timing/counts only (fast)
// phase=build  -> also run listRecordings() with a ?timeout= race
const { listRecordings, openConnection } = require('../src/sftpService');
const config = require('../src/config');

module.exports = async (req, res) => {
  const started = Date.now();
  const phase = req.query.phase || 'probe';
  const timeoutMs = parseInt(req.query.timeout || '60', 10) * 1000;
  const out = { ok: true, phase, ms: 0 };
  try {
    const conn = await openConnection();
    const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
      ? config.sftp.remoteDirs
      : [config.sftp.remoteDir];
    out.roots = [];
    try {
      for (const root of roots) {
        const t0 = Date.now();
        let entries = [];
        let dirs = 0;
        let files = 0;
        try {
          entries = await conn.list(root);
          for (const e of entries) {
            if (!e || !e.name) continue;
            if (e.type === 'd') dirs++;
            else if (e.type === '-') files++;
          }
        } catch (e) {
          out.roots.push({ root, error: e.message });
          continue;
        }
        out.roots.push({ root, ms: Date.now() - t0, dirs, files });
      }
    } finally {
      await conn.close().catch(() => {});
    }

    if (phase === 'build') {
      try {
        const recordings = await Promise.race([
          listRecordings(),
          new Promise((_, reject) => setTimeout(() => reject(new Error(`index build timed out after ${timeoutMs / 1000}s`)), timeoutMs)),
        ]);
        out.ok = true;
        out.count = recordings.length;
        out.sample = recordings.slice(0, 3).map((r) => r.filename);
      } catch (err) {
        out.ok = false;
        out.error = err.message;
      }
    }
  } catch (err) {
    out.ok = false;
    out.error = err.message;
  }
  out.ms = Date.now() - started;
  return res.status(200).json(out);
};
