// Temporary diagnostic: runs the app's full recording index build from Vercel.
const { listRecordings } = require('../src/sftpService');

module.exports = async (req, res) => {
  const started = Date.now();
  const timeoutMs = parseInt(req.query.timeout || '120', 10) * 1000;
  try {
    const recordings = await Promise.race([
      listRecordings(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`index build timed out after ${timeoutMs / 1000}s`)), timeoutMs)),
    ]);
    return res.json({ ok: true, ms: Date.now() - started, count: recordings.length, sample: recordings.slice(0, 3).map((r) => r.filename) });
  } catch (err) {
    return res.status(502).json({ ok: false, ms: Date.now() - started, error: err.message });
  }
};
