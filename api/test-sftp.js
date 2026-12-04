// TEMPORARY diagnostic endpoint - remove before production deployment.
const express = require('express');
const { listRecordings, searchRecordingMatches, getSkippedFileNames } = require('../src/sftpService');
const { normalizePhoneQuery } = require('../src/recordingParser');

const router = express.Router();

router.get('/test-sftp', async (req, res) => {
  try {
    const phoneRaw = String(req.query.phone || '').trim();
    const agent = String(req.query.agent || '').trim();
    const start = Date.now();

    const index = await listRecordings();
    const elapsed = Date.now() - start;

    // Per-root counts.
    const byRoot = {};
    for (const r of index) {
      const key = r.root || 'unknown';
      byRoot[key] = (byRoot[key] || 0) + 1;
    }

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
        sampleMatches: matched.slice(0, 5).map((m) => ({
          filename: m.filename,
          root: m.root,
          field1: m.field1,
          phone: m.phone,
        })),
      };
    }

    // Expose skipped (unparseable) filenames so we can see the real format.
    res.json({
      ok: true,
      ms: elapsed,
      count: index.length,
      byRoot,
      sample,
      matchInfo,
      skippedCount: getSkippedFileNames().length,
      skippedSamples: getSkippedFileNames().slice(0, 30),
    });
  } catch (err) {
    res.json({ ok: false, error: String((err && err.message) || err) });
  }
});

module.exports = router;
