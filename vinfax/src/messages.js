// Support messaging: conversation threads between customers and you (admin),
// plus the "quick replies" (canned responses) customers can read instantly.
const db = require('./db');

const now = () => new Date().toISOString();

// ---- Quick replies (canned responses) ----
const sortCanned = (a, b) => (a.sort ?? 0) - (b.sort ?? 0);
const allCanned = () => db.data.cannedResponses.slice().sort(sortCanned);
const publicCanned = () => allCanned().map((c) => ({ id: c.id, title: c.title, body: c.body }));

function cleanCanned(b, ex) {
  const title = String(b.title ?? ex?.title ?? '').trim().slice(0, 140);
  if (!title) throw new Error('Give the quick reply a title (the question it answers).');
  const body = String(b.body ?? ex?.body ?? '').trim().slice(0, 4000);
  if (!body) throw new Error('Write the answer for this quick reply.');
  return { title, body };
}
function createCanned(b) {
  const d = cleanCanned(b);
  const sort = db.data.cannedResponses.length ? Math.max(...db.data.cannedResponses.map((c) => c.sort ?? 0)) + 1 : 0;
  const c = { id: db.id('faq'), ...d, sort };
  db.data.cannedResponses.push(c);
  db.save();
  return c;
}
function updateCanned(id, b) {
  const c = db.data.cannedResponses.find((x) => x.id === id);
  if (!c) throw new Error('Quick reply not found.');
  Object.assign(c, cleanCanned(b, c));
  db.save();
  return c;
}
function removeCanned(id) {
  db.data.cannedResponses = db.data.cannedResponses.filter((c) => c.id !== id);
  db.save();
}

// ---- Threads ----
const find = (id) => db.data.messages.find((m) => m.id === id) || null;

function publicThread(t) {
  if (!t) return null;
  return {
    id: t.id,
    token: t.token,
    subject: t.subject,
    status: t.status,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    messages: (t.messages || []).map((m) => ({ from: m.from, text: m.text, at: m.at })),
  };
}

function createThread({ name, email, userId = null, subject, text }) {
  const t = {
    id: db.id('msg'),
    token: db.token(),
    name: String(name || '').slice(0, 100),
    email: String(email || '').toLowerCase(),
    userId,
    subject: String(subject || 'Support request').slice(0, 140),
    status: 'open',
    unreadForAdmin: true,
    lastFrom: 'customer',
    createdAt: now(),
    updatedAt: now(),
    messages: [{ from: 'customer', text: String(text || '').slice(0, 4000), at: now() }],
  };
  db.data.messages.push(t);
  db.save();
  return t;
}

function addReply(t, from, text) {
  t.messages.push({ from, text: String(text || '').slice(0, 4000), at: now() });
  t.updatedAt = now();
  t.lastFrom = from;
  if (from === 'customer') {
    t.unreadForAdmin = true;
    if (t.status !== 'open') t.status = 'open';
  } else {
    t.unreadForAdmin = false;
    t.status = 'answered';
  }
  db.save();
  return t;
}

function threadsForUser(userId, email) {
  return db.data.messages
    .filter((t) => (userId && t.userId === userId) || (email && t.email === String(email).toLowerCase()))
    .slice()
    .reverse();
}

module.exports = {
  allCanned,
  publicCanned,
  createCanned,
  updateCanned,
  removeCanned,
  find,
  publicThread,
  createThread,
  addReply,
  threadsForUser,
};
