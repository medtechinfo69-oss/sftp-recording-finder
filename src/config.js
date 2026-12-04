const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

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

const port = parseInt(optional('SFTP_PORT', '22'), 10);
let protocol = optional('SFTP_PROTOCOL', '').toLowerCase().trim();
if (!protocol) {
  // Backward-compatible default: port 21 is almost certainly FTP/FTPS, not SFTP (SSH).
  protocol = port === 21 ? 'ftp' : 'sftp';
  if (port === 21) {
    console.warn('[config] SFTP_PORT=21 detected; defaulting to SFTP_PROTOCOL=ftp. Set SFTP_PROTOCOL=sftp explicitly if you really use SFTP over SSH on port 21.');
  }
}
if (!['sftp', 'ftp'].includes(protocol)) {
  throw new Error(`Invalid SFTP_PROTOCOL "${protocol}". Supported values: sftp, ftp`);
}

const config = {
  port: parseInt(optional('PORT', '3000'), 10),
  sessionSecret: required('SESSION_SECRET'),
  adminUser: required('ADMIN_USER'),
  adminPassword: required('ADMIN_PASSWORD'),
  sftp: {
    protocol,
    host: required('SFTP_HOST'),
    port,
    username: required('SFTP_USER'),
    password: optional('SFTP_PASSWORD', ''),
    privateKeyPath: optional('SFTP_KEY_PATH', ''),
    passphrase: optional('SFTP_KEY_PASSPHRASE', ''),
    remoteDir: optional('SFTP_REMOTE_DIR', '.'),
    remoteDirs: optional('SFTP_REMOTE_DIRS', optional('SFTP_REMOTE_DIR', '.'))
      .split(',')
      .map((dir) => dir.trim())
      .filter(Boolean),
    secure: optional('SFTP_SECURE', protocol === 'ftp' ? 'false' : 'false').toLowerCase() === 'true',
  },
  downloadLogPath: path.resolve(process.cwd(), optional('DOWNLOAD_LOG_PATH', './logs/downloads.log')),
};

if (config.sftp.protocol === 'sftp' && !config.sftp.password && !config.sftp.privateKeyPath) {
  throw new Error('Either SFTP_PASSWORD or SFTP_KEY_PATH must be set for SFTP');
}
if (config.sftp.protocol === 'ftp' && !config.sftp.password) {
  throw new Error('SFTP_PASSWORD must be set for FTP connections');
}

module.exports = config;
