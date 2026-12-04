// Temporary diagnostic: runs the app's real listRecordings() index build from Vercel.
// Always returns HTTP 200 so fetch tools can read the body.
const { listRecordings } = require('../src/sftpService');

module.exports = async (req, res) => {
  const started = Date.now();
  const timeoutMs = parseInt(req.query.timeout || '60', 10) * 1000;
  const out = { ok: true, ms: 0 };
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
  out.ms = Date.now() - started;
  return res.status(200).json(out);
};
