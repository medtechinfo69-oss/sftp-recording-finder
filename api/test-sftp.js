// Temporary diagnostic: tests SFTP connectivity from Vercel's network.
const fs = require('fs');
const SftpClient = require('ssh2-sftp-client');
const config = require('../src/config');

module.exports = async (req, res) => {
  const started = Date.now();
  const client = new SftpClient();
  try {
    const key = config.sftp.privateKeyContent
      ? config.sftp.privateKeyContent
      : fs.readFileSync(config.sftp.privateKeyPath);
    await client.connect({
      host: config.sftp.host,
      port: config.sftp.port,
      username: config.sftp.username,
      privateKey: key,
      readyTimeout: 15000,
    });
    const entries = await client.list(config.sftp.remoteDir || '.');
    await client.end();
    return res.json({ ok: true, ms: Date.now() - started, entries: entries.length, sample: entries.slice(0, 3).map((e) => e.name) });
  } catch (err) {
    try { await client.end(); } catch (_) {}
    return res.status(502).json({ ok: false, ms: Date.now() - started, error: err.message });
  }
};
