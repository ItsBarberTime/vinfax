// =============================================================================
//  CARFAX provider module
// -----------------------------------------------------------------------------
//  This is a real adapter that implements the standard provider interface
//  (configured/query/pull), but it ships INERT: it contains no CARFAX endpoints,
//  URLs, auth scheme, or response format, because those are not public and must
//  not be guessed. It only does anything once you supply, in .env:
//
//      REPORT_PROVIDER=carfax
//      CARFAX_REPORT_URL=...     (from a signed CARFAX agreement's real API docs)
//      CARFAX_API_KEY=...        (issued by CARFAX)
//      CARFAX_API_KEY_HEADER=... (as their docs specify)
//
//  ...and you map their real response fields in provider-map.carfax.json.
//
//  IMPORTANT (read CARFAX-INTEGRATION.md): CARFAX has no public/self-serve API
//  and its agreements prohibit reselling reports to consumers. So for a resale
//  site there is no CARFAX access to fill in here. This module exists so that IF
//  you ever hold a genuine CARFAX agreement for a use CARFAX permits, you can
//  activate it by configuration alone — with no code changes. Until then it
//  reports "not configured" and the site uses whatever provider you did set up.
// =============================================================================
const config = require('../config');
module.exports = require('./restAdapter').make(config.carfax);
