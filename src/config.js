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

const config = {
  port: parseInt(optional('PORT', '3000'), 10),
  sessionSecret: required('SESSION_SECRET'),
  adminUser: required('ADMIN_USER'),
  adminPassword: required('ADMIN_PASSWORD'),
  sftp: {
    protocol: 'sftp',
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
  },
  downloadLogPath: path.resolve(process.cwd(), optional('DOWNLOAD_LOG_PATH', './logs/downloads.log')),
};

if (!config.sftp.password && !config.sftp.privateKeyPath) {
  throw new Error('Either SFTP_PASSWORD or SFTP_KEY_PATH must be set for SFTP');
}

module.exports = config;
