// Temporary diagnostic: targeted listing of deep directories to capture raw filenames.
// Always returns HTTP 200 so fetch tools can read the body.
const { openConnection } = require('../src/sftpService');
const { parseRecordingFilename } = require('../src/recordingParser');

// Target a few directories likely to contain recording files (from earlier probes).
const TARGET_DIRS = [
  'MANUAL/2026/10/05/1022',
  'MANUAL/2026/10/05/1035',
  'MANUAL/2026/10/16/1021',
  'MANUAL/2026/10/27/1008',
  'MANUAL/2026/11/16/1042',
  'MANUAL/2026/11/27/1021',
  'MANUAL/2026/11/20/1021',
  'MANUAL/2026/08/27/1019',
  'MANUAL/2026/08/27/1033',
  'MANUAL/2026/08/27/1032',
  'FQ_MUTUELLE_MANDATAIRE/2026',
  'ANCIENNE_BASE/2026',
  'FQ_MUTUELLE/2026',
  'FQ_MUTUELLE_SANTE_123/2026',
  'LEADS_FROIDS_EXPERTS_CGN__ALLEMAGNE/2026',
  'optin/2026',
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
