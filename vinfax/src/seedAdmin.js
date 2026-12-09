// Creates an admin login on first run from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD.
// It does NOT go through the normal sign-up rules, so you can use a simple
// password while testing. Change it before going live.
const db = require('./db');
const auth = require('./auth');
const config = require('./config');

module.exports = function seedAdmin() {
  const { email, password } = config.seedAdmin;
  if (!email || !password) return;
  if (db.data.users.some((u) => u.email === email)) return; // already exists — never overwrite

  db.data.users.push({
    id: db.id('usr'),
    email,
    name: 'Admin',
    phone: '',
    passwordHash: auth.hashPassword(password),
    credits: 0,
    isAdmin: true,
    introUsed: false,
    emailVerified: true,
    createdAt: new Date().toISOString(),
  });
  db.save();

  const weak = password.length < 7 || !/[A-Z]/.test(password) || !/[0-9]/.test(password) || !/[^A-Za-z0-9]/.test(password);
  console.log(`  Admin login ready: ${email}`);
  if (weak && config.isProduction) console.log(`  WARNING: that admin password is weak — change it before taking real orders.`);
};
