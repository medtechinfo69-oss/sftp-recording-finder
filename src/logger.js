const fs = require('fs');
const path = require('path');
const config = require('./config');

function ensureLogDir() {
  const dir = path.dirname(config.downloadLogPath);
  fs.mkdirSync(dir, { recursive: true });
}

function logDownload({ user, ip, files, status, details }) {
  ensureLogDir();
  const entry = {
    timestamp: new Date().toISOString(),
    user: user || 'unknown',
    ip: ip || 'unknown',
    status: status || 'ok',
    files: Array.isArray(files) ? files : [files].filter(Boolean),
    details: details || '',
  };
  const line = JSON.stringify(entry) + '\n';
  fs.appendFile(config.downloadLogPath, line, (err) => {
    if (err) {
      // Never block downloads on logging failure; surface to server stderr.
      console.error('[download-log] Failed to write log:', err.message);
    }
  });
}

module.exports = { logDownload };
