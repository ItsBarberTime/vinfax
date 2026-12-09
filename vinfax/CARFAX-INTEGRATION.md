# CARFAX integration — what's real, and how your site is wired

You asked for a CARFAX API integration. Here is the honest situation and exactly
what the site now does, so you can make real decisions.

## The short version

**CARFAX does not offer a public or self-serve API, and its agreements forbid
reselling reports to consumers.** There is no authorized CARFAX API to "activate"
for a discount VIN-report resale site. The "cheap CARFAX" reseller sites get their
reports through unauthorized access (someone with a corporate unlimited account
reselling on the side), which:

- violates CARFAX's terms,
- can be shut off without warning (your supply vanishes), and
- carries legal and chargeback risk that lands on **you**, because the customer's
  contract is with your site.

So I did **not** build fake CARFAX endpoints or credentials. Instead I made the
report source **swappable**, so you can plug in any provider you are actually
licensed to use — today VinAudit, or anything else later — by editing config, with
no code changes.

## What CARFAX actually sells (and why it doesn't fit resale)

CARFAX runs B2B programs for **dealers, insurers, lenders, repair shops and police**.
Each requires a signed agreement, a qualifying business, and each one prohibits
selling the reports or the data to third parties. None of them is a "buy reports
wholesale and resell them at $4.99" program — that program does not exist.

If you are, or become, a franchised/used-car **dealer**, you can get CARFAX reports
to show **on your own lot's listings** (not to resell as a standalone product). That
is a different business from the resale site.

## What your site is wired to do now

Your website talks to **your own API**, and your API picks a provider through a
registry — it never talks to a vendor directly:

```
Website  ->  your /api  ->  reports.js  ->  provider registry  ->  provider  ->  vendor
```

Every provider implements the same interface (`configured / query / pull`), so you
switch providers by changing one env var, with no website or API code changes. See
`src/providers/README.md` for the interface and how to add a provider.

`REPORT_PROVIDER` in `.env` chooses the source:

| Value | Source | Status |
|---|---|---|
| `vinaudit` | Built-in VinAudit (NMVTIS data), incl. official PDFs | Ready — add keys |
| `carfax`   | `src/providers/carfax.js` | **Inert** — needs a genuine CARFAX agreement + real docs |
| `custom`   | Any authorized JSON API | Ready — fill `CUSTOM_*` + `provider-map.json` |
| `mock`     | Built-in sample data | Ready — for testing, works even in production |
| (blank)    | Auto-picks vinaudit → custom → carfax by what's configured, else demo | — |

The `carfax` and `custom` providers invent nothing: the URL, the auth header, and
every response field path come from **that vendor's** official docs, via `.env` and
the provider's field-map JSON. Until you configure a real provider, the site runs on
demo sample data (dev) or reports "off" (production).

### Wiring up an authorized provider (example)

1. Sign up with a provider whose license permits consumer resale (e.g. an
   NMVTIS-approved reseller). Get their API docs.
2. In `.env`:
   ```
   REPORT_PROVIDER=custom
   CUSTOM_REPORT_URL=https://api.theprovider.com/report?vin={vin}
   CUSTOM_API_KEY=your-key
   CUSTOM_API_KEY_HEADER=Authorization
   ```
3. In `provider-map.json`, set each field to the path in **their** JSON response.
   (The file ships with a VinAudit-shaped example and a `_README`.)
4. Restart. If you haven't mapped the fields yet, the report page shows the raw
   response so you can see exactly what to map.

## Testing

- **Demo:** leave `REPORT_PROVIDER` blank, run `npm start`, search any 17-char VIN.
- **A real provider:** set the `CUSTOM_*` values, then search one of that provider's
  documented test VINs. The availability check and the full report both run through
  `src/providers/custom.js`.
- The provider layer is covered by the swap-in test approach described in README.md
  (point it at the provider's sandbox and confirm fields map correctly).

## Deployment

No change from README.md — the provider is just configuration. Set the same
`REPORT_PROVIDER` / `CUSTOM_*` (or `VINAUDIT_*`) values as environment variables on
your host (Render `render.yaml` is included), keep keys server-side only (they are
never sent to the browser), and use HTTPS.

## Exactly what you'd need from CARFAX to use CARFAX

To be blunt, so you don't chase it in circles:

1. A **qualifying business** CARFAX will contract with (dealer, insurer, lender,
   repair shop, fleet, government). A discount-resale website is not one.
2. A **signed CARFAX data agreement** for that business, with real API
   credentials and docs issued by CARFAX.
3. That agreement will **forbid reselling** the reports as a standalone product,
   which is the thing your site does.

Because of #3, the realistic path for this site is **not** CARFAX. It's an
authorized vehicle-history API (VinAudit, already built in; or a comparable
NMVTIS-approved provider via the `custom` slot). Those legally let you sell reports
to the public, which is what you're trying to do.

If you ever do get a genuine CARFAX agreement with real docs for a use CARFAX
permits, the `custom` provider will take those real values with no code changes —
but do not advertise or sell "CARFAX reports" without that signed agreement in hand.
