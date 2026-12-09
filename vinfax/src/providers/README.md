# Report providers

Your website never talks to a vehicle-history vendor directly. It talks to your
own API, and your API asks the **registry** for the active provider:

```
Website  ->  your /api  ->  reports.js  ->  registry.active()  ->  provider  ->  vendor
```

Switch providers by changing one env var, `REPORT_PROVIDER`. No website or API
code changes.

## The standard provider interface

Every provider module exports the same three functions:

| Function | Returns | Purpose |
|---|---|---|
| `configured()` | boolean | Does it have real credentials/endpoints? |
| `query(vin)` | `{ available, attributes, error }` | Free "is a report available?" check |
| `pull(vin)` | normalized report object | The paid full report |

`pull()` returns this normalized shape (the rest of the site only ever sees this,
never a vendor's raw format):

```
{ vin, provider, providerReportId, vehicle:{year,make,model,trim,body,engine,madeIn},
  titles:[{date,state,odometer,unit,current}], brands:[{date,type,source,info}],
  accidents:[{date,type,details}], salvage:[...], thefts:[{date,status}],
  liens:[{date,type}], sales:[{date,type}] }
```

## The providers

| `REPORT_PROVIDER` | Module | Notes |
|---|---|---|
| `vinaudit` | `vinaudit.js` | Built-in NMVTIS integration (also returns official PDFs). |
| `carfax` | `carfax.js` | Inert adapter — needs a genuine CARFAX agreement; see `../../CARFAX-INTEGRATION.md`. |
| `custom` | `custom.js` | Any authorized JSON API, configured via `CUSTOM_*` + `provider-map.json`. |
| `mock` | registry | Built-in sample data, for testing. |

`carfax.js` and `custom.js` are both thin wrappers over `restAdapter.js`, a factory
that turns a config block + a field map (JSON) into a standard provider. No vendor
URLs, auth schemes, or response formats are hard-coded anywhere — they all come
from config you fill in from that vendor's official docs.

## Adding a provider

1. Create `src/providers/myprovider.js` exporting `configured`, `query`, `pull`
   (or, for a JSON API, `module.exports = require('./restAdapter').make(config.myprovider)`).
2. Register it in `registry.js`.
3. Add its config block in `config.js` and its `PROVIDER_*` vars in `.env.example`.

That's the whole change. Done.
