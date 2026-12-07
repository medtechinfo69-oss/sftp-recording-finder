const path = require('path');
const dotenv = require('dotenv');

// dotenv never overrides already-set variables, so the first file listed wins.
dotenv.config({
  path: ['.env.development.local', '.env.local', '.env'].map((file) => path.resolve(process.cwd(), file)),
  quiet: true,
});

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name, fallback = '') {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value;
}

<<<<<<< HEAD
const port = parseInt(optional('SFTP_PORT', '22'), 10);
=======
// SFTP only (SSH file transfer, default port 22). Plain FTP/FTPS support has been removed.
const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
>>>>>>> c12dfc1595719f9f098cf8b5b3c5848dad26879f

const config = {
  port: parseInt(optional('PORT', '3000'), 10),
  isProduction,
  sessionSecret: required('SESSION_SECRET'),
  adminUser: required('ADMIN_USER'),
  adminPassword: required('ADMIN_PASSWORD'),
  sftp: {
    protocol: 'sftp',
    host: required('SFTP_HOST'),
    port: parseInt(optional('SFTP_PORT', '22'), 10),
    username: required('SFTP_USER'),
    password: optional('SFTP_PASSWORD', ''),
    // Private key as a file path (local runs) or raw PEM content (e.g. a Vercel secret).
    privateKeyPath: optional('SFTP_KEY_PATH', ''),
    privateKeyContent: optional('SFTP_KEY_CONTENT', ''),
    passphrase: optional('SFTP_KEY_PASSPHRASE', ''),
    remoteDir: optional('SFTP_REMOTE_DIR', '.'),
    remoteDirs: optional('SFTP_REMOTE_DIRS', optional('SFTP_REMOTE_DIR', '.'))
      .split(',')
      .map((dir) => dir.trim())
      .filter(Boolean),
  },
  downloadLogPath: path.resolve(process.cwd(), optional('DOWNLOAD_LOG_PATH', './logs/downloads.log')),
};

<<<<<<< HEAD
if (!config.sftp.password && !config.sftp.privateKeyPath) {
  throw new Error('Either SFTP_PASSWORD or SFTP_KEY_PATH must be set for SFTP');
=======
if (!config.sftp.password && !config.sftp.privateKeyPath && !config.sftp.privateKeyContent) {
  throw new Error('Either SFTP_PASSWORD, SFTP_KEY_PATH or SFTP_KEY_CONTENT must be set');
>>>>>>> c12dfc1595719f9f098cf8b5b3c5848dad26879f
}

module.exports = config;
