const express = require('express');
const config = require('../config');
const { validateCredentials } = require('../auth');
const { createSessionToken, COOKIE_NAME, sessionCookieOptions } = require('../session');

const router = express.Router();

router.post('/login', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  if (!validateCredentials(username, password)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const token = createSessionToken(config.adminUser);
  res.cookie(COOKIE_NAME, token, sessionCookieOptions());
  return res.json({ ok: true, user: { username: config.adminUser } });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { path: '/' });
  return res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const { getSessionUser } = require('../session');
  const user = getSessionUser(req);
  if (user) {
    return res.json({ authenticated: true, user: { username: user } });
  }
  return res.json({ authenticated: false });
});

module.exports = router;
