// VinAudit vehicle history API (NMVTIS-approved data provider).
// Docs: https://data.vinaudit.com/docs/api/vin/vehicle-history
const crypto = require('crypto');
const config = require('../config');

const BASE = 'https://api.vinaudit.com/v2';
const queryCache = new Map();

// Official NMVTIS brand codes (https://www.vinaudit.com/api-brand-codes)
const BRANDS = {
  '01': 'Flood damage', '02': 'Fire damage', '03': 'Hail damage', '04': 'Salt water damage', '05': 'Vandalism',
  '06': 'Kit', '07': 'Dismantled', '08': 'Junk', '09': 'Rebuilt', '10': 'Reconstructed',
  '11': 'Salvage: damage or not specified', '12': 'Test vehicle', '13': 'Refurbished', '14': 'Collision',
  '16': 'Salvage retention', '17': 'Prior taxi', '18': 'Prior police', '19': 'Original taxi', '20': 'Original police',
  '21': 'Remanufactured', '22': 'Gray market', '23': 'Warranty return', '24': 'Antique', '25': 'Classic',
  '26': 'Agricultural vehicle', '27': 'Logging vehicle', '28': 'Street rod', '29': 'Vehicle contains reissued VIN',
  '30': 'Replica', '31': 'Totaled', '32': 'Owner retained', '33': 'Bond posted', '34': 'Memorandum copy',
  '35': 'Parts only', '36': 'Recovered theft', '37': 'Undisclosed lien', '38': 'Prior owner retained',
  '39': 'Vehicle non-conformity uncorrected', '40': 'Vehicle non-conformity corrected',
  '41': 'Vehicle safety defect uncorrected', '42': 'Vehicle safety defect corrected', '43': 'VIN replaced',
  '45': 'Gray market: non-compliant', '46': 'Gray market: compliant', '47': 'Manufacturer buy back (lemon)',
  '48': 'Former rental', '49': 'Salvage: stolen', '50': 'Salvage: reasons other than damage or stolen',
  '51': 'Disclosed damage', '52': 'Prior non-repairable / repaired', '53': 'Crushed', '55': 'Hazardous',
  '56': 'Export only vehicle', '68': 'Odometer: actual', '69': 'Odometer: not actual',
  '70': 'Odometer: tampering verified', '71': 'Odometer: exempt from disclosure', '72': 'Odometer: exceeds mechanical limits',
  '73': 'Odometer: may be altered', '74': 'Odometer: replaced', '75': 'Odometer: reading at time of renewal',
  '76': 'Odometer: discrepancy', '77': 'Title record discrepancy', '78': 'Odometer: exceeds mechanical limits rectified',
};
// Brands that are informational, not a warning sign
const INFO_BRANDS = new Set(['24', '25', '26', '27', '28', '68', '71', '75']);

function params(extra) {
  const p = new URLSearchParams({
    key: config.vinaudit.key,
    user: config.vinaudit.user,
    pass: config.vinaudit.pass,
    format: 'json',
    ...extra,
  });
  if (config.vinaudit.mode === 'test') p.set('mode', 'test');
  return p;
}

async function getJson(url, ms) {
  const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`VinAudit returned an unexpected response (HTTP ${res.status})`);
  }
}

// Free call: does history data exist for this VIN?
async function query(vin) {
  const hit = queryCache.get(vin);
  if (hit && hit.at > Date.now() - 10 * 60_000) return hit.value;
  const j = await getJson(`${BASE}/query?${params({ vin })}`, 15000);
  if (/unauthorized/i.test(j.error || '')) throw new Error('VinAudit rejected your API key/user/pass');
  const value = { available: !!j.success, attributes: j.attributes || {}, error: j.error || '' };
  queryCache.set(vin, { at: Date.now(), value });
  if (queryCache.size > 5000) queryCache.delete(queryCache.keys().next().value);
  return value;
}

function newReportId() {
  // Your own unique id. Re-using it with the same VIN returns the same report.
  return `${Date.now()}${crypto.randomInt(100, 999)}`;
}

// Paid call: pulls the full report (uses one VinAudit report credit).
async function pull(vin) {
  const id = newReportId();
  const j = await getJson(`${BASE}/pullreport?${params({ vin, id })}`, 45000);
  if (!j.success) throw new Error(j.error_message || j.error || 'Report could not be generated');
  return normalize(j, id);
}

// Official PDF of a report already pulled (no extra charge: same id + vin)
async function pdf(vin, id, lang = 'en') {
  const p = params({ vin, id, format: 'pdf', type: 'USA', brand: '0', lang: lang === 'es' ? 'es' : 'en' });
  const res = await fetch(`${BASE}/pullreport?${p}`, { signal: AbortSignal.timeout(45000) });
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || buf.subarray(0, 4).toString() !== '%PDF') throw new Error('PDF not available');
  return buf;
}

const arr = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? Object.values(x) : []);
const join = (...a) => a.filter((x) => x !== undefined && x !== null && String(x).trim() !== '').join(' · ');
const place = (city, state) => [city, state].filter(Boolean).join(', ');
const code2 = (c) => String(c ?? '').padStart(2, '0');

function normalize(j, id) {
  const a = j.attributes || {};
  const n = (x) => String(x || '').replace(/[^\d.]/g, '') || '?';
  const mpg = a.city_mileage || a.highway_mileage ? `${n(a.city_mileage)} city / ${n(a.highway_mileage)} hwy` : '';
  return {
    vin: j.vin,
    provider: 'vinaudit',
    providerReportId: id,
    demo: false,
    vehicle: {
      year: a.year || '',
      make: a.make || '',
      model: a.model || '',
      trim: a.trim || '',
      body: a.style || a.type || '',
      engine: a.engine || '',
      madeIn: a.made_in || '',
      mpg,
      seating: a.standard_seating || '',
      abs: a['anti-brake_system'] || '',
    },
    titles: arr(j.titles).map((t) => ({
      date: t.date || '',
      state: t.state || '',
      odometer: t.meter || t.odometer ? Number(t.meter || t.odometer) : null,
      unit: t.meter_unit === 'K' ? 'km' : 'mi',
      current: String(t.current) === 'true',
    })),
    brands: [
      ...arr(j.checks).map((x) => {
        const c = code2(x.brand_code);
        return {
          date: x.date || '',
          type: BRANDS[c] || x.brand_title || x.brand_name || `Title brand (code ${x.brand_code})`,
          source: join(x.brander_type, x.brander_name || x.brander_code),
          info: INFO_BRANDS.has(c),
        };
      }),
      ...arr(j.jsi).map((x) => ({
        date: x.date || '',
        type: join(x.record_type || 'Junk / salvage / insurance record', x.vehicle_disposition),
        source: join(x.brander_name || x.brander_code, place(x.brander_city, x.brander_state)),
        info: false,
      })),
    ],
    accidents: arr(j.accidents).map((x) => ({
      date: x.date || '',
      type: x.type || 'Accident',
      details: join(x.manner_of_collision, x.source_name, place(x.source_city, x.source_state)),
    })),
    salvage: arr(j.salvage).map((x) => ({
      date: x.date || '',
      type: x.type || 'Salvage auction',
      details: join(
        x.primary_damage && `Damage: ${x.primary_damage}${x.secondary_damage ? ', ' + x.secondary_damage : ''}`,
        x.odometer && `Odometer: ${Number(x.odometer).toLocaleString()}`,
        x.sale_document && `Document: ${x.sale_document}`,
        x.location
      ),
    })),
    thefts: arr(j.thefts).map((x) => ({
      date: x.date || x.date_of_theft || '',
      status: join(x.theft_status, x.date_of_recovery && `Recovered ${x.date_of_recovery}`, x.theft_reported_state && `Reported in ${x.theft_reported_state}`),
    })),
    liens: arr(j.lien || j.lie).map((x) => ({ date: x.date || '', type: join(x.record_type || 'Lien', x.agency, x.status) })),
    sales: arr(j.sale).map((x) => ({
      date: x.date || '',
      type: join(x.type || 'Sale', x.listing_price && `$${Number(x.listing_price).toLocaleString()}`, x.seller_type, place(x.seller_city, x.seller_state)),
    })),
  };
}

module.exports = { query, pull, pdf, normalize, BRANDS };
