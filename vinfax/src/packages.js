// Admin-editable credit packages (stored in the database, not hard-coded).
const db = require('./db');
const config = require('./config');

const slug = (s) =>
  String(s || 'pkg').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'pkg';

function all() {
  return db.data.packages.slice().sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
}
// What customers see: only active packages, and only if the packages page is on.
function listPublic() {
  if (!db.data.settings.packagesEnabled) return [];
  return all().filter((p) => p.active !== false);
}
const find = (id) => db.data.packages.find((p) => p.id === id) || null;

function clean(body, existing) {
  const name = String(body.name ?? existing?.name ?? '').trim().slice(0, 60);
  if (!name) throw new Error('Give the package a name.');
  const priceCents = Math.round(Number(body.priceCents ?? existing?.priceCents));
  if (!Number.isFinite(priceCents) || priceCents < 0 || priceCents > 10_000_00) throw new Error('Enter a valid price.');
  const credits = Math.trunc(Number(body.credits ?? existing?.credits));
  if (!Number.isFinite(credits) || credits < 1 || credits > 100000) throw new Error('Enter how many credits (reports) the package gives.');
  return {
    name,
    priceCents,
    credits,
    tagline: String(body.tagline ?? existing?.tagline ?? '').trim().slice(0, 120),
    popular: body.popular !== undefined ? !!body.popular : !!existing?.popular,
    active: body.active !== undefined ? !!body.active : existing?.active !== false,
  };
}

function create(body) {
  const data = clean(body);
  let id = slug(data.name);
  for (let n = 2; find(id); n++) id = `${slug(data.name)}-${n}`;
  const sort = all().length ? Math.max(...all().map((p) => p.sort ?? 0)) + 1 : 0;
  const pkg = { id, ...data, sort, createdAt: db.now ? db.now() : new Date().toISOString() };
  db.data.packages.push(pkg);
  db.save();
  return pkg;
}

function update(id, body) {
  const pkg = find(id);
  if (!pkg) throw new Error('Package not found.');
  Object.assign(pkg, clean(body, pkg));
  db.save();
  return pkg;
}

function remove(id) {
  const before = db.data.packages.length;
  db.data.packages = db.data.packages.filter((p) => p.id !== id);
  if (db.data.packages.length === before) throw new Error('Package not found.');
  db.save();
}

function reorder(ids) {
  ids.forEach((id, i) => {
    const p = find(id);
    if (p) p.sort = i;
  });
  db.save();
}

function setEnabled(on) {
  db.data.settings.packagesEnabled = !!on;
  db.save();
  return db.data.settings.packagesEnabled;
}
const enabled = () => !!db.data.settings.packagesEnabled;

module.exports = { all, listPublic, find, create, update, remove, reorder, setEnabled, enabled };
