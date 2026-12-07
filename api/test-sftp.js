// TEMPORARY diagnostic endpoint - remove before production deployment.
const express = require('express');
const { requireAuth } = require('../src/auth');
const { listRecordings, searchRecordingMatches } = require('../src/sftpService');
const { normalizePhoneQuery } = require('../src/recordingParser');

const router = express.Router();

router.get('/test-sftp', requireAuth, async (req, res) => {
  try {
    const timeout = parseInt(req.query.timeout || '0', 10) || 0;
    const phoneRaw = String(req.query.phone || '').trim();
    const agent = String(req.query.agent || '').trim();
    const start = Date.now();

    const index = await listRecordings();
    const elapsed = Date.now() - start;

    let sample = [];
    try {
      sample = index.slice(0, 5).map((r) => r.filename);
    } catch (_) {}

    let matchInfo = null;
    if (phoneRaw) {
      const norm = normalizePhoneQuery(phoneRaw);
      const matched = await searchRecordingMatches(norm, agent);
      matchInfo = {
        phoneRaw,
        phoneNorm: norm,
        agent,
        matchedCount: matched.length,
        sampleMatches: matched.slice(0, 3).map((m) => m.filename),
      };
    }

    res.json({
      ok: true,
      ms: elapsed,
      count: index.length,
      sample,
      matchInfo,
    });
  } catch (err) {
    res.json({ ok: false, error: String((err && err.message) || err) });
  }
});

module.exports = router;
