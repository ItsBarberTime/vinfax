const crypto = require('crypto');
const db = require('./db');
const config = require('./config');

const COOKIE = 'sid';
const MAX_AGE = 30 * 24 * 3600 * 1000; // 30 days

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(pw, stored) {
  const [, s, h] = String(stored).split('$');
  if (!s || !h) return false;
  const hash = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 64);
  const expected = Buffer.from(h, 'hex');
  return expected.length === hash.length && crypto.timingSafeEqual(expected, hash);
}

function parseCookies(header) {
  const out = {};
  (header || '').split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) {
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        /* ignore bad cookie */
      }
    }
  });
  return out;
}

function createSession(res, userId) {
  const t = db.token();
  const now = Date.now();
  db.data.sessions = db.data.sessions.filter((s) => s.expires > now);
  db.data.sessions.push({ tokenHash: sha(t), userId, expires: now + MAX_AGE });
  db.save();
  res.cookie(COOKIE, t, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.baseUrl.startsWith('https'),
    maxAge: MAX_AGE,
    path: '/',
  });
}

function destroySession(req, res) {
  const t = parseCookies(req.headers.cookie)[COOKIE];
  if (t) {
    const h = sha(t);
    db.data.sessions = db.data.sessions.filter((s) => s.tokenHash !== h);
    db.save();
  }
  res.clearCookie(COOKIE, { path: '/' });
}

function attachUser(req, _res, next) {
  req.user = null;
  const t = parseCookies(req.headers.cookie)[COOKIE];
  if (t) {
    const h = sha(t);
    const s = db.data.sessions.find((x) => x.tokenHash === h && x.expires > Date.now());
    if (s) req.user = db.data.users.find((u) => u.id === s.userId) || null;
  }
  next();
}

function requireUser(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in first.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user || !req.user.isAdmin) return res.status(403).json({ error: 'Admins only.' });
  next();
}

function introEligible(user) {
  if (!user || config.pricing.introCents <= 0) return false;
  if (user.introUsed) return false;
  return !db.data.orders.some((o) => o.userId === user.id && o.status === 'fulfilled');
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name || '',
    credits: u.credits,
    isAdmin: !!u.isAdmin,
    introEligible: introEligible(u),
    createdAt: u.createdAt,
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  attachUser,
  requireUser,
  requireAdmin,
  introEligible,
  publicUser,
};
