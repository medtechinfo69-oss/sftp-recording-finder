// TEMPORARY diagnostic endpoint - remove before production deployment.
const express = require('express');
const config = require('../src/config');
const { openConnection } = require('../src/sftpService');
const { parseRecordingFilename, normalizePhoneQuery } = require('../src/recordingParser');

const router = express.Router();

router.get('/test-sftp', async (req, res) => {
  try {
    const root = String(req.query.root || '').trim();
    const dir = String(req.query.dir || '').trim();
    const phone = String(req.query.phone || '').trim();

    const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
      ? config.sftp.remoteDirs
      : [config.sftp.remoteDir];

    const targetRoot = root || roots[0];
    const targetDir = dir || targetRoot;

    const conn = await openConnection();
    try {
      const entries = await conn.list(targetDir);
      const dirs = [];
      const files = [];
      let skipped = 0;
      for (const entry of entries) {
        if (!entry || !entry.name) continue;
        if (entry.type === 'd') {
          dirs.push(entry.name);
        } else if (entry.type === '-') {
          const parsed = parseRecordingFilename(entry.name);
          if (parsed) {
            files.push({ name: entry.name, parsed: true });
          } else {
            skipped++;
            files.push({ name: entry.name, parsed: false });
          }
        }
      }
      let phoneMatches = [];
      if (phone) {
        const norm = normalizePhoneQuery(phone);
        for (const f of files) {
          // Try to find the phone substring in the filename itself.
          if (f.name.replace(/\D/g, '').includes(norm.replace(/\D/g, '')) || f.name.includes(phone)) {
            phoneMatches.push(f.name);
          }
        }
      }
      res.json({
        ok: true,
        root: targetRoot,
        dir: targetDir,
        totalEntries: entries.length,
        dirCount: dirs.length,
        fileCount: files.length,
        skippedCount: skipped,
        sampleDirs: dirs.slice(0, 20),
        sampleFiles: files.slice(0, 30),
        skippedSamples: files.filter((f) => !f.parsed).slice(0, 30),
        phone,
        phoneMatches,
      });
    } finally {
      await conn.close().catch(() => {});
    }
  } catch (err) {
    res.json({ ok: false, error: String((err && err.message) || err) });
  }
});

module.exports = router;
