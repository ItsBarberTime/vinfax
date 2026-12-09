// Secure storage for admin-uploaded report PDFs.
// Files live under the data dir (NOT in public/), named by id, so they can only
// be reached through the authorized download route.
const fs = require('fs');
const path = require('path');
const config = require('./config');

const DIR = path.join(config.dataDir, 'report-files');
fs.mkdirSync(DIR, { recursive: true });

const MAX_BYTES = 25 * 1024 * 1024; // 25 MB

// Accepts a base64 string (optionally a data: URL). Validates it's really a PDF.
function saveBase64(id, b64) {
  const comma = String(b64).indexOf(',');
  const raw = comma !== -1 && String(b64).slice(0, comma).includes('base64') ? String(b64).slice(comma + 1) : String(b64);
  const buf = Buffer.from(raw, 'base64');
  if (!buf.length) throw new Error('The file was empty.');
  if (buf.length > MAX_BYTES) throw new Error('That file is too big (max 25 MB).');
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('That file is not a PDF.');
  const file = path.join(DIR, `${id}.pdf`);
  fs.writeFileSync(file, buf);
  return { file, bytes: buf.length };
}

const pathFor = (id) => path.join(DIR, `${id}.pdf`);
const exists = (id) => fs.existsSync(pathFor(id));

module.exports = { saveBase64, pathFor, exists, DIR };
