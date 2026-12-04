const path = require('path');
const express = require('express');
const session = require('express-session');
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
app.use(express.urlencoded({ extended: false }));

app.use(session({
  name: 'srf.sid',
  secret: config.sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.SECURE_COOKIES === 'true',
    maxAge: 1000 * 60 * 60 * 8, // 8 hours
  },
}));

// API routes
app.use('/api', authRoutes);
app.use('/api', recordingsRoutes);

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

app.listen(config.port, () => {
  console.log(`SFTP Recording Finder listening on http://localhost:${config.port}`);
  console.log(`Storage: ${config.sftp.protocol.toUpperCase()} ${config.sftp.host}:${config.sftp.port}, remote dir: ${config.sftp.remoteDir}`);

  const { listRecordings } = require('./sftpService');
  listRecordings()
    .then((recordings) => console.log(`[cache] Indexed ${recordings.length} recordings across ${config.sftp.remoteDirs.length} SFTP roots`))
    .catch((err) => console.warn(`[cache] Initial SFTP index failed: ${err.message}`));
});
