// =============================================================================
//  Provider registry
// -----------------------------------------------------------------------------
//  The single place that knows which report providers exist. Your own API
//  (src/routes/api.js -> src/reports.js) asks the registry for the active
//  provider; it never talks to a vendor directly. To add a provider, write a
//  module that implements { configured(), query(vin), pull(vin) } and register
//  it here. Nothing else in the codebase changes.
//
//      Website  ->  your /api  ->  registry.active()  ->  provider  ->  vendor
// =============================================================================
const config = require('../config');
const mock = require('./mock');

const PROVIDERS = {
  vinaudit: require('./vinaudit'),
  carfax: require('./carfax'),
  custom: require('./custom'),
  // "mock" is the built-in sample-data provider, always available for testing.
  mock: {
    configured: () => true,
    query: async () => ({ available: true, attributes: {}, error: '' }),
    pull: async (vin) => mock.report(vin),
  },
};

function get(name) {
  const p = PROVIDERS[name];
  if (!p) throw new Error(`Unknown REPORT_PROVIDER "${name}" (use: ${Object.keys(PROVIDERS).join(', ')})`);
  return p;
}

// The provider selected by REPORT_PROVIDER.
function active() {
  return get(config.reportProvider);
}

module.exports = { active, get, names: Object.keys(PROVIDERS) };
