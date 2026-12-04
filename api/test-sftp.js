// Temporary diagnostic: targeted listing of deep directories to capture raw filenames.
// Always returns HTTP 200 so fetch tools can read the body.
const { openConnection } = require('../src/sftpService');
const { parseRecordingFilename } = require('../src/recordingParser');

// Target a few directories likely to contain recording files (from earlier probes).
const TARGET_DIRS = [
  'MANUAL/2026/10/05',
  'MANUAL/2026/10/16',
  'MANUAL/2026/10/27',
  'MANUAL/2026/11/16',
  'MANUAL/2026/11/27',
  'MANUAL/2026/11/20',
  'MANUAL/2026/08/27',
  'FQ_MUTUELLE_MANDATAIRE',
  'ANCIENNE_BASE',
  'FQ_MUTUELLE',
  'FQ_MUTUELLE_SANTE_123',
  'LEADS_FROIDS_EXPERTS_CGN__ALLEMAGNE',
  'optin',
];

module.exports = async (req, res) => {
  const started = Date.now();
  const out = { ok: true, ms: 0, dirs: [] };

  try {
    const conn = await openConnection();
    try {
      for (const dir of TARGET_DIRS) {
        const t0 = Date.now();
        let entries = [];
        try {
          const timer = new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000));
          entries = await Promise.race([conn.list(dir), timer]);
        } catch (e) {
          out.dirs.push({ dir, error: e.message, ms: Date.now() - t0 });
          continue;
        }
        const files = [];
        const subdirs = [];
        for (const entry of entries) {
          if (!entry || !entry.name) continue;
          if (entry.type === 'd') subdirs.push(entry.name);
          else if (entry.type === '-') files.push(entry.name);
        }
        const parsed = files.map((f) => ({ name: f, parsed: parseRecordingFilename(f) !== null }));
        out.dirs.push({ dir, ms: Date.now() - t0, files: parsed, subdirs: subdirs.slice(0, 10) });
      }
    } finally {
      await conn.close().catch(() => {});
    }
  } catch (err) {
    out.ok = false;
    out.error = err.message;
  }
  out.ms = Date.now() - started;
  return res.status(200).json(out);
};
