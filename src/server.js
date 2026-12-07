const path = require('path');
const express = require('express');
const helmet = require('helmet');
const config = require('./config');
const authRoutes = require('./routes/auth');
const recordingsRoutes = require('./routes/recordings');

const app = express();

// If running behind a reverse proxy (nginx, cloud load balancer), set TRUST_PROXY=1
if (process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}

app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      "default-src": ["'self'"],
      "script-src": ["'self'"],
      "style-src": ["'self'", "'unsafe-inline'"],
      "img-src": ["'self'", "data:", "blob:"],
      "media-src": ["'self'", "blob:"],
      "connect-src": ["'self'"],
      "font-src": ["'self'", "data:"],
      "object-src": ["'none'"],
      "base-uri": ["'self'"],
      "frame-ancestors": ["'self'"],
    },
  },
}));

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: false, limit: '5mb' }));

// Simple in-memory rate limiter for the login endpoint (brute-force protection).
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

function rateLimitLogin(req, res, next) {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || now - entry.start > LOGIN_WINDOW_MS) {
    loginAttempts.set(key, { start: now, count: 1 });
    return next();
  }
  entry.count += 1;
  if (entry.count > LOGIN_MAX_ATTEMPTS) {
    const retryIn = Math.ceil((entry.start + LOGIN_WINDOW_MS - now) / 1000);
    return res.status(429).json({ error: 'Too many login attempts. Try again later.' });
  }
  return next();
}

// API routes (login is rate limited first to slow down brute-force attempts)
app.use('/api/login', rateLimitLogin);
app.use('/api', authRoutes);
app.use('/api', recordingsRoutes);
app.use('/api', require('../api/test-sftp'));

// Static frontend
const publicDir = path.resolve(__dirname, '..', 'public');
app.use(express.static(publicDir));

// SPA-ish fallback: serve index.html for non-API routes
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  return res.sendFile(path.join(publicDir, 'index.html'));
});

// Central error handler
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[server] unhandled error:', err.message);
  if (res.headersSent) return;
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'The request is too large. Retry with fewer selected files.' });
  }
  res.status(502).json({ error: 'The server could not complete the request. Check the SFTP connection and retry.' });
});

function start() {
  app.listen(config.port, () => {
    console.log(`SFTP Recording Finder listening on http://localhost:${config.port}`);
    console.log(`Storage: SFTP ${config.sftp.host}:${config.sftp.port}, remote dir: ${config.sftp.remoteDir}`);

    const { listRecordings } = require('./sftpService');
    listRecordings()
      .then((recordings) => console.log(`[cache] Indexed ${recordings.length} recordings across ${config.sftp.remoteDirs.length} SFTP roots`))
      .catch((err) => console.warn(`[cache] Initial SFTP index failed: ${err.message}`));
  });
}

// Export the app for Vercel serverless functions; only listen when run directly.
module.exports = app;

if (require.main === module) {
  start();
}
