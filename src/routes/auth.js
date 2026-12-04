const express = require('express');
const config = require('../config');
const { validateCredentials } = require('../auth');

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

  req.session.user = config.adminUser;
  return res.json({ ok: true, user: { username: config.adminUser } });
});

router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('connect.sid');
    res.json({ ok: true });
  });
});

router.get('/me', (req, res) => {
  if (req.session && req.session.user === config.adminUser) {
    return res.json({ authenticated: true, user: { username: config.adminUser } });
  }
  return res.json({ authenticated: false });
});

module.exports = router;
