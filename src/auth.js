const config = require('./config');
const { getSessionUser } = require('./session');

function requireAuth(req, res, next) {
  const user = getSessionUser(req);
  if (user) {
    req.sessionUser = user;
    return next();
  }
  return res.status(401).json({ error: 'Authentication required' });
}

function safeUserCompare(a, b) {
  // Constant-time-ish comparison for short strings; adequate for simple admin login.
  const aa = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
  return diff === 0;
}

function validateCredentials(username, password) {
  return (
    safeUserCompare(username, config.adminUser) &&
    safeUserCompare(password, config.adminPassword)
  );
}

module.exports = { requireAuth, validateCredentials };
