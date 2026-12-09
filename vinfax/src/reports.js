const config = require('./config');
const db = require('./db');
const nhtsa = require('./providers/nhtsa');
const registry = require('./providers/registry');
const mock = require('./providers/mock');

// The active report provider is chosen by REPORT_PROVIDER via the registry.
const provider = () => registry.active();

const nonEmpty = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== '' && v != null));

async function vehicleInfo(vin) {
  const v = await nhtsa.decode(vin);
  if (v) return v;
  if (config.demo) return { ...mock.vehicle(vin), demo: true };
  return null;
}

// Is a history report available for this VIN? (free check)
async function historyStatus(vin) {
  const mode = config.features.history;
  if (mode === 'off') return { status: 'disabled' };
  if (mode === 'manual') return { status: 'available', manual: true };
  if (mode === 'demo') return { status: 'available', demo: true };
  try {
    const q = await provider().query(vin);
    return { status: q.available ? 'available' : 'unavailable', attributes: q.attributes };
  } catch (e) {
    console.error('[history] query failed:', e.message);
    return { status: 'unavailable', error: 'lookup_failed' };
  }
}

function summarize(rep) {
  const readings = rep.titles
    .filter((t) => t.odometer)
    .map((t) => ({ date: t.date, reading: t.odometer, unit: t.unit }))
    .sort((a, b) => a.date.localeCompare(b.date));
  let rollback = false;
  for (let i = 1; i < readings.length; i++) if (readings[i].reading < readings[i - 1].reading) rollback = true;
  const last = readings.at(-1) || null;
  const badBrands = rep.brands.filter((b) => !b.info).length;
  const problems = badBrands + rep.accidents.length + rep.salvage.length + rep.thefts.length + (rollback ? 1 : 0);
  return {
    titleRecords: rep.titles.length,
    brands: badBrands,
    recalls: Array.isArray(rep.recalls) ? rep.recalls.length : null,
    accidents: rep.accidents.length,
    salvage: rep.salvage.length,
    thefts: rep.thefts.length,
    liens: rep.liens.length,
    sales: rep.sales.length,
    lastOdometer: last,
    odometerReadings: readings,
    odometerRollback: rollback,
    problemsFound: problems,
  };
}

async function generate(vin) {
  let rep;
  if (config.features.history === 'live') rep = await provider().pull(vin);
  else if (config.features.history === 'demo') rep = mock.report(vin);
  else throw new Error('History reports are not set up yet');

  const decoded = await nhtsa.decode(vin);
  // NHTSA's decode is the most detailed and nicely formatted, so it wins; the provider fills any gaps.
  if (decoded) rep.vehicle = { ...nonEmpty(rep.vehicle), ...nonEmpty(decoded) };
  // Free open-recall list from NHTSA (null = couldn't check right now)
  const v = rep.vehicle || {};
  rep.recalls = await nhtsa.recalls(v.make, v.model, v.year);
  if (rep.recalls === null && rep.demo) rep.recalls = mock.recalls(vin);
  rep.vin = vin;
  rep.generatedAt = new Date().toISOString();
  rep.summary = summarize(rep);
  return rep;
}

function save(vin, data, { userId = null, orderId = null, email = null } = {}) {
  const r = {
    id: db.id('rpt'),
    token: db.token(),
    vin,
    userId,
    orderId,
    email,
    createdAt: new Date().toISOString(),
    data,
  };
  db.data.reports.push(r);
  db.save();
  return r;
}

function findRecentForUser(userId, vin, days = 30) {
  const since = Date.now() - days * 86400_000;
  return (
    db.data.reports
      .filter((r) => r.userId === userId && r.vin === vin && Date.parse(r.createdAt) > since)
      .at(-1) || null
  );
}

function canView(report, user, token) {
  if (user && (user.isAdmin || report.userId === user.id)) return true;
  return !!token && token === report.token;
}

const link = (r) => `${config.baseUrl}/report.html?id=${r.id}&t=${r.token}`;
const fileLink = (r) => `${config.baseUrl}/api/reports/${r.id}/file?t=${r.token}`;

// A report that is a PDF you uploaded (manual fulfillment), not provider data.
function savePdf(vin, { userId = null, orderId = null, email = null, bytes = 0 } = {}) {
  const r = { id: db.id('rpt'), token: db.token(), vin, userId, orderId, email, bytes, kind: 'pdf', createdAt: new Date().toISOString() };
  db.data.reports.push(r);
  db.save();
  return r;
}
function linkExpired(r) {
  return config.reportLinkDays > 0 && Date.now() - Date.parse(r.createdAt) > config.reportLinkDays * 86400_000;
}

module.exports = { vehicleInfo, historyStatus, generate, save, savePdf, findRecentForUser, canView, link, fileLink, linkExpired };
