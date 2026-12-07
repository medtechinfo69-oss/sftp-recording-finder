// TEMPORARY diagnostic endpoint - remove before production deployment.
const express = require('express');
const { requireAuth } = require('../src/auth');
const config = require('../src/config');
const { openConnection, listRecordings, getSkippedFileNames } = require('../src/sftpService');

const router = express.Router();

router.get('/test-sftp', requireAuth, async (req, res) => {
  try {
    const roots = config.sftp.remoteDirs && config.sftp.remoteDirs.length
      ? config.sftp.remoteDirs
      : [config.sftp.remoteDir];

    // Test SFTP connectivity + list top-level of each root (fast, no recursive walk).
    const rootResults = [];
    for (const root of roots) {
      const r = { root, ok: false, dirs: [], files: 0, error: null };
      try {
        const conn = await openConnection();
        try {
          const entries = await conn.list(root);
          r.ok = true;
          for (const e of entries) {
            if (e.type === 'd') r.dirs.push(e.name);
            else if (e.type === '-') r.files++;
          }
        } finally {
          await conn.close().catch(() => {});
        }
      } catch (err) {
        r.error = err.message;
      }
      rootResults.push(r);
    }

    // Report index status (from cache only, no rebuild).
    const indexInfo = {
      hasCache: !!require('../src/sftpService').listRecordings,
      skippedCount: getSkippedFileNames().length,
    };

    res.json({
      ok: true,
      roots: rootResults,
      indexInfo,
    });
  } catch (err) {
    res.json({ ok: false, error: String((err && err.message) || err) });
  }
});

module.exports = router;
