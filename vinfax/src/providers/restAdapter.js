// =============================================================================
//  restAdapter — turns a config block into a standard provider.
// -----------------------------------------------------------------------------
//  Every provider in this system implements the SAME interface:
//      configured()        -> boolean   (do we have enough config to run?)
//      query(vin)          -> { available, attributes, error }
//      pull(vin)           -> normalized report object
//
//  This factory builds that interface for any JSON HTTP API from a settings
//  block ( { name, reportUrl, checkUrl, method, key, keyHeader, mapFile } ) plus
//  a field map (JSON file). Nothing about any specific provider is hard-coded:
//  URLs, auth and field paths all come from config you fill in from that
//  provider's official documentation.
// =============================================================================
const fs = require('fs');

const maps = new Map();
function loadMap(file) {
  if (maps.has(file)) return maps.get(file);
  let m = {};
  try {
    m = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    m = {}; // no map yet -> pull() returns the raw response so nothing is lost
  }
  maps.set(file, m);
  return m;
}

const get = (obj, p) => (p ? String(p).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj) : undefined);
const arr = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);

function make(settings) {
  const s = settings;
  const configured = () => !!(s && s.reportUrl);

  function init() {
    const headers = { Accept: 'application/json' };
    if (s.key) headers[s.keyHeader] = s.keyHeader.toLowerCase() === 'authorization' ? `Bearer ${s.key}` : s.key;
    return { method: s.method || 'GET', headers };
  }
  const url = (tpl, vin) => tpl.replace('{vin}', encodeURIComponent(vin));

  function mapVehicle(j, m) {
    const mv = m.vehicle || {};
    const out = {};
    for (const k of ['year', 'make', 'model', 'trim', 'body', 'engine', 'madeIn']) if (mv[k]) out[k] = get(j, mv[k]) || '';
    return out;
  }
  function section(j, spec) {
    if (!spec || !spec.path) return [];
    return arr(get(j, spec.path)).map((row) => {
      const o = {};
      for (const [k, p] of Object.entries(spec)) if (k !== 'path') o[k] = get(row, p);
      return o;
    });
  }
  function normalize(j, m, vin) {
    const noMap = !m.titles && !m.vehicle;
    return {
      vin,
      provider: s.name,
      providerReportId: get(j, m.reportId) || null,
      demo: false,
      rawOnly: noMap || undefined,
      raw: noMap ? j : undefined,
      vehicle: mapVehicle(j, m),
      titles: section(j, m.titles).map((t) => ({
        date: t.date || '',
        state: t.state || '',
        odometer: t.odometer != null && t.odometer !== '' ? Number(t.odometer) : null,
        unit: t.unit === 'K' || t.unit === 'km' ? 'km' : 'mi',
        current: String(t.current) === 'true',
      })),
      brands: section(j, m.brands).map((b) => ({ date: b.date || '', type: b.type || 'Title brand', source: b.source || '', info: false })),
      accidents: section(j, m.accidents).map((a) => ({ date: a.date || '', type: a.type || 'Accident', details: a.details || '' })),
      salvage: section(j, m.salvage).map((x) => ({ date: x.date || '', type: x.type || 'Salvage', details: x.details || '' })),
      thefts: section(j, m.thefts).map((x) => ({ date: x.date || '', status: x.status || '' })),
      liens: section(j, m.liens).map((x) => ({ date: x.date || '', type: x.type || 'Lien' })),
      sales: section(j, m.sales).map((x) => ({ date: x.date || '', type: x.type || 'Sale' })),
    };
  }

  async function query(vin) {
    if (!configured()) throw new Error(`${s.name} provider is not configured`);
    const res = await fetch(url(s.checkUrl || s.reportUrl, vin), { ...init(), signal: AbortSignal.timeout(15000) });
    if (!res.ok) return { available: false, attributes: {}, error: `HTTP ${res.status}` };
    const j = await res.json().catch(() => ({}));
    const m = loadMap(s.mapFile);
    return { available: m.availablePath ? !!get(j, m.availablePath) : true, attributes: mapVehicle(j, m), error: '' };
  }

  async function pull(vin) {
    if (!configured()) throw new Error(`${s.name} provider is not configured`);
    const res = await fetch(url(s.reportUrl, vin), { ...init(), signal: AbortSignal.timeout(45000) });
    if (!res.ok) throw new Error(`${s.name} request failed (HTTP ${res.status})`);
    const j = await res.json().catch(() => ({}));
    const m = loadMap(s.mapFile);
    if (m.successPath && !get(j, m.successPath)) throw new Error(get(j, m.errorPath || 'error') || 'Report not available');
    return normalize(j, m, vin);
  }

  return { configured, query, pull };
}

module.exports = { make };
