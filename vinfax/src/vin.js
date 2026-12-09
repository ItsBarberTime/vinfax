// VIN helpers: cleanup, format check and North American check digit.
const TRANSLIT = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
  S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9,
};
const WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];

function normalize(raw) {
  let v = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  // Door-jamb barcodes on imported cars often add a leading "I".
  if (v.length === 18 && v[0] === 'I') v = v.slice(1);
  return v;
}

function isValidFormat(v) {
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(v);
}

function computeCheckDigit(v) {
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const c = v[i];
    const val = /[0-9]/.test(c) ? Number(c) : TRANSLIT[c] || 0;
    sum += val * WEIGHTS[i];
  }
  const r = sum % 11;
  return r === 10 ? 'X' : String(r);
}

function checkDigitOk(v) {
  return isValidFormat(v) && v[8] === computeCheckDigit(v);
}

module.exports = { normalize, isValidFormat, computeCheckDigit, checkDigitOk };
