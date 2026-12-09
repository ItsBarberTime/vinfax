// License plate -> VIN using auto.dev  (GET https://api.auto.dev/plate/{state}/{plate})
const config = require('../config');
const mock = require('./mock');

async function plateToVin(state, plate) {
  if (config.features.plate === 'live') {
    const url = `https://api.auto.dev/plate/${encodeURIComponent(state)}/${encodeURIComponent(plate)}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${config.autodev.key}` },
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('Plate lookup failed');
    const j = await res.json();
    return j.vin ? String(j.vin).toUpperCase() : null;
  }
  if (config.features.plate === 'demo') return mock.plateToVin(state, plate);
  throw new Error('Plate search is not set up yet');
}

module.exports = { plateToVin };
