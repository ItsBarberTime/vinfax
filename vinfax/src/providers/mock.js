// Demo data so the whole site works before you have API keys.
// Never used when NODE_ENV=production.
const { computeCheckDigit } = require('../vin');

function seedOf(s) {
  let h = 2166136261;
  for (const c of String(s)) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const pad = (n) => String(n).padStart(2, '0');
const date = (y, r) => `${y}-${pad(1 + Math.floor(r() * 12))}-${pad(1 + Math.floor(r() * 28))}`;

const VEHICLES = [
  ['Toyota', 'Camry', 'Sedan', '2.5L 4-cyl', 'FWD'],
  ['Honda', 'Accord', 'Sedan', '1.5L 4-cyl Turbo', 'FWD'],
  ['Ford', 'F-150', 'Pickup', '3.5L V6', '4WD'],
  ['Chevrolet', 'Silverado 1500', 'Pickup', '5.3L V8', '4WD'],
  ['Nissan', 'Altima', 'Sedan', '2.5L 4-cyl', 'FWD'],
  ['Jeep', 'Grand Cherokee', 'SUV', '3.6L V6', '4WD'],
  ['BMW', '330i', 'Sedan', '2.0L 4-cyl Turbo', 'RWD'],
  ['Hyundai', 'Tucson', 'SUV', '2.5L 4-cyl', 'AWD'],
];
const STATES = ['PA', 'NJ', 'NY', 'OH', 'FL', 'TX', 'CA', 'GA', 'NC', 'MD', 'VA', 'IL'];
const CITIES = { PA: 'Philadelphia', NJ: 'Newark', NY: 'Buffalo', OH: 'Columbus', FL: 'Orlando', TX: 'Dallas', CA: 'Sacramento', GA: 'Atlanta', NC: 'Raleigh', MD: 'Baltimore', VA: 'Richmond', IL: 'Chicago' };

function vehicle(vin) {
  const r = rng(seedOf(vin));
  const [make, model, body, engine, drive] = pick(r, VEHICLES);
  const year = 2009 + Math.floor(r() * 15);
  return {
    year: String(year),
    make,
    model,
    trim: pick(r, ['Base', 'SE', 'LX', 'XLT', 'Limited', 'Sport']),
    body,
    engine,
    fuel: 'Gasoline',
    drive,
    transmission: 'Automatic',
    madeIn: 'United States',
  };
}

function report(vin) {
  const r = rng(seedOf(vin) + 1);
  const v = vehicle(vin);
  const year = Number(v.year);
  const thisYear = new Date().getFullYear();

  const titles = [];
  let miles = 0;
  let y = year;
  const nTitles = 2 + Math.floor(r() * 3);
  for (let i = 0; i < nTitles && y <= thisYear; i++) {
    miles += 8000 + Math.floor(r() * 30000);
    titles.push({ date: date(y, r), state: pick(r, STATES), odometer: miles, unit: 'mi', current: false });
    y += 1 + Math.floor(r() * 3);
  }
  titles.sort((a, b) => a.date.localeCompare(b.date));
  if (titles.length) titles[titles.length - 1].current = true;

  const lastYear = Number((titles.at(-1) || { date: String(year) }).date.slice(0, 4));
  const between = () => year + Math.floor(r() * Math.max(1, lastYear - year + 1));

  const accidents = [];
  if (r() < 0.4) {
    const n = 1 + Math.floor(r() * 2);
    for (let i = 0; i < n; i++)
      accidents.push({ date: date(between(), r), type: 'Accident', details: pick(r, ['Front impact reported', 'Rear impact reported', 'Side impact reported', 'Minor damage reported']) });
  }
  const salvage = r() < 0.12 ? [{ date: date(between(), r), type: 'Salvage', details: 'Reported to junk/salvage/insurance database' }] : [];
  const brands = salvage.length ? [{ date: salvage[0].date, type: 'Salvage title', source: `State – ${pick(r, STATES)}` }] : [];
  const thefts = r() < 0.05 ? [{ date: date(between(), r), status: 'Recovered' }] : [];
  const liens = r() < 0.3 ? [{ date: titles[0]?.date || date(year, r), type: 'Lien recorded' }] : [];
  const sales = titles.slice(1).map((t) => ({ date: t.date, type: 'Sale / ownership change' }));

  return {
    vin,
    provider: 'demo',
    providerReportId: null,
    demo: true,
    vehicle: v,
    titles,
    brands,
    accidents,
    salvage,
    thefts,
    liens,
    sales,
  };
}

function auction(vin) {
  const r = rng(seedOf(vin) + 2);
  if (r() < 0.45) return [];
  const v = vehicle(vin);
  const n = 1 + Math.floor(r() * 2);
  const lots = [];
  for (let i = 0; i < n; i++) {
    const st = pick(r, STATES);
    lots.push({
      date: date(Number(v.year) + 2 + i * 2, r),
      auction: pick(r, ['Insurance auto auction', 'Dealer auction', 'Salvage auction']),
      lot: String(10000000 + Math.floor(r() * 89999999)),
      location: `${CITIES[st]}, ${st}`,
      odometer: 20000 + Math.floor(r() * 120000),
      damage: pick(r, ['Front end', 'Rear end', 'Side', 'Hail', 'Minor dents/scratches', 'Water/flood', 'Normal wear']),
      title: pick(r, ['Clean title', 'Salvage certificate', 'Clean title']),
      status: 'Sold',
      price: 500 + Math.floor(r() * 180) * 100,
      images: [],
    });
  }
  return lots;
}

const WMIS = ['1HG', '1FT', '2T1', '1G1', 'JN1', '3VW', 'KMH', '1C4', '5UX'];
const CHARS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789';
function plateToVin(state, plate) {
  const r = rng(seedOf(`${state}:${plate}`));
  let v = pick(r, WMIS);
  for (let i = 0; i < 5; i++) v += pick(r, CHARS);
  v += '0'; // check digit placeholder
  v += pick(r, 'ABCDEFGHJKLMNP'.split('')); // model year code
  v += pick(r, CHARS);
  for (let i = 0; i < 6; i++) v += Math.floor(r() * 10);
  return v.slice(0, 8) + computeCheckDigit(v) + v.slice(9);
}

function recalls(vin) {
  const r = rng(seedOf(vin) + 3);
  if (r() < 0.5) return [];
  const v = vehicle(vin);
  return [
    {
      campaign: `${String(Number(v.year) + 1).slice(2)}V${String(100 + Math.floor(r() * 800))}000`,
      date: date(Number(v.year) + 1, r),
      component: pick(r, ['AIR BAGS', 'FUEL SYSTEM, GASOLINE', 'ELECTRICAL SYSTEM', 'SERVICE BRAKES, HYDRAULIC']),
      summary: 'SAMPLE: A component may not work as designed.',
      consequence: 'SAMPLE: This can increase the risk of a crash or injury.',
      remedy: 'SAMPLE: Dealers will inspect and replace the part free of charge.',
    },
  ];
}

module.exports = { vehicle, report, auction, plateToVin, recalls };
