// Custom provider — point it at ANY JSON vehicle-history API you are authorized
// to use. All settings come from the CUSTOM_* values in .env plus provider-map.json.
// Implements the standard provider interface (configured/query/pull).
const config = require('../config');
module.exports = require('./restAdapter').make(config.custom);
