// Free VIN decoder from the US government (NHTSA vPIC). No key needed.
const cache = new Map();

const title = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bBmw\b/, 'BMW')
    .replace(/\bGmc\b/, 'GMC');

async function decode(vin) {
  if (cache.has(vin)) return cache.get(vin);
  try {
    const url = `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${encodeURIComponent(vin)}?format=json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const j = await res.json();
    const x = (j.Results && j.Results[0]) || {};
    if (!x.Make) return null;
    const disp = Number(x.DisplacementL);
    const out = {
      year: x.ModelYear || '',
      make: title(x.Make),
      model: x.Model || '',
      trim: x.Trim || x.Series || '',
      body: x.BodyClass || '',
      engine: [disp ? `${disp.toFixed(1)}L` : '', x.EngineCylinders ? `${x.EngineCylinders}-cyl` : ''].filter(Boolean).join(' '),
      fuel: x.FuelTypePrimary || '',
      drive: x.DriveType || '',
      transmission: x.TransmissionStyle || '',
      madeIn: [title(x.PlantCity), title(x.PlantCountry)].filter(Boolean).join(', '),
      vehicleType: x.VehicleType || '',
    };
    cache.set(vin, out);
    if (cache.size > 5000) cache.delete(cache.keys().next().value);
    return out;
  } catch {
    return null;
  }
}

// Free safety recall list from NHTSA (by make / model / year). Returns null if NHTSA can't be reached.
const recallCache = new Map();
async function recalls(make, model, year) {
  if (!make || !model || !year) return null;
  const key = `${make}|${model}|${year}`.toLowerCase();
  const hit = recallCache.get(key);
  if (hit && hit.at > Date.now() - 24 * 3600_000) return hit.value;
  try {
    const q = new URLSearchParams({ make, model, modelYear: String(year) });
    const res = await fetch(`https://api.nhtsa.gov/recalls/recallsByVehicle?${q}`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const j = await res.json();
    const value = (j.results || []).map((r) => ({
      campaign: r.NHTSACampaignNumber || '',
      date: String(r.ReportReceivedDate || '').replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$1-$2'),
      component: r.Component || '',
      summary: r.Summary || '',
      consequence: r.Consequence || '',
      remedy: r.Remedy || '',
    }));
    recallCache.set(key, { at: Date.now(), value });
    if (recallCache.size > 2000) recallCache.delete(recallCache.keys().next().value);
    return value;
  } catch {
    return null;
  }
}

module.exports = { decode, recalls };
