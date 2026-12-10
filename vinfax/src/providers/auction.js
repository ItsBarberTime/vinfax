// Auction history. Works with any provider that returns JSON for a VIN.
// Set AUCTION_API_URL (with {vin}) in .env. Field names are matched loosely.
const config = require('../config');
const mock = require('./mock');

const cache = new Map();
const first = (o, keys) => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k];
  return '';
};

function normalizeLot(o) {
  // Different auction APIs name the photo field differently and may return
  // strings, objects, or http URLs. Handle all of those.
  const raw = first(o, [
    'images', 'photos', 'pictures', 'image_urls', 'imageUrls', 'lot_images', 'lotImages',
    'image', 'img', 'image_url', 'imageUrl', 'photo', 'link_img_hd', 'link_img_small', 'image_small',
  ]);
  const toUrl = (x) => (typeof x === 'string' ? x : x ? (x.url || x.link || x.src || x.href || x.image || x.full || '') : '');
  const images = (Array.isArray(raw) ? raw : raw ? [raw] : [])
    .map(toUrl)
    .map((u) => String(u).trim().replace(/^http:\/\//i, 'https://'))
    .filter((u) => /^https:\/\//i.test(u))
    .slice(0, 12);
  return {
    date: String(first(o, ['date', 'sale_date', 'saleDate', 'auction_date'])).slice(0, 10),
    auction: first(o, ['auction', 'auction_name', 'source', 'seller']),
    lot: String(first(o, ['lot', 'lot_number', 'lotNumber', 'stock'])),
    location: first(o, ['location', 'yard', 'branch']),
    odometer: Number(first(o, ['odometer', 'mileage', 'odometer_value'])) || null,
    damage: first(o, ['damage', 'primary_damage', 'primaryDamage']),
    title: first(o, ['title', 'title_type', 'document', 'doc_type']),
    status: first(o, ['status', 'sale_status']) || 'Sold',
    price: Number(first(o, ['price', 'final_bid', 'sale_price', 'finalBid'])) || null,
    images: (Array.isArray(imgs) ? imgs : []).filter((u) => /^https:\/\//.test(String(u))).slice(0, 12),
  };
}

async function lookup(vin) {
  const mode = config.features.auction;
  if (mode === 'off') return { status: 'disabled', records: [] };
  if (mode === 'demo') {
    const records = mock.auction(vin);
    return { status: records.length ? 'available' : 'unavailable', records, demo: true };
  }
  const hit = cache.get(vin);
  if (hit && hit.at > Date.now() - 30 * 60_000) return hit.value;

  const headers = {};
  if (config.auction.key) {
    const h = config.auction.header;
    headers[h] = h.toLowerCase() === 'authorization' ? `Bearer ${config.auction.key}` : config.auction.key;
  }
  const res = await fetch(config.auction.url.replace('{vin}', encodeURIComponent(vin)), {
    headers,
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 404) return { status: 'unavailable', records: [] };
  if (!res.ok) throw new Error('Auction lookup failed');
  const j = await res.json();
  const list = Array.isArray(j) ? j : j.records || j.data || j.lots || j.results || [];
  const records = (Array.isArray(list) ? list : [list]).filter(Boolean).map(normalizeLot);
  const value = { status: records.length ? 'available' : 'unavailable', records };
  cache.set(vin, { at: Date.now(), value });
  return value;
}

module.exports = { lookup };
