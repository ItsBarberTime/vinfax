(async function () {
  const App = await window.App.ready;
  const { api, esc, money } = App;
  const $ = (id) => document.getElementById(id);
  const cfg = App.config;
  const methods = cfg.payMethods || [];

  // ---- Hero ----
  $('hero-price').textContent = money(cfg.pricing.singleCents);
  if (cfg.pricing.introCents > 0 && (!App.me || App.me.introEligible)) {
    $('offer-badge').textContent = `🔥 ${money(cfg.pricing.introCents)} first report for new accounts`;
    $('offer-badge').classList.remove('hidden');
  }
  if (App.me) $('hero-auth').innerHTML = `<a href="/account">My Reports</a><a href="/packages">${App.me.credits} credit${App.me.credits === 1 ? '' : 's'}</a>`;
  if (methods.includes('paypal')) $('pp-logo').classList.remove('hidden');
  $('support-slot').innerHTML = App.supportBlock();
  $('state-select').insertAdjacentHTML('beforeend', cfg.states.map((s) => `<option>${s}</option>`).join(''));
  if (App.qs('verified')) App.toast('Email confirmed – welcome!');

  const normalizeVin = (raw) => {
    let v = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (v.length === 18 && v[0] === 'I') v = v.slice(1);
    return v;
  };
  const validVin = (v) => /^[A-HJ-NPR-Z0-9]{17}$/.test(v);

  function showError(msg) {
    $('search-error').textContent = msg;
    $('search-error').classList.toggle('hidden', !msg);
  }
  function showSearch() {
    $('results').classList.add('hidden');
    $('lookup').classList.remove('hidden');
    history.replaceState(null, '', '/');
    $('vin-input').focus();
  }

  // ---- VIN search ----
  $('vin-form').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const vin = normalizeVin($('vin-input').value);
    $('vin-input').value = vin;
    if (!validVin(vin)) return showError('A VIN is exactly 17 letters and numbers. It never uses the letters I, O or Q.');
    runCheck(vin, ev.submitter);
  });

  // ---- Plate search ----
  $('plate-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = ev.submitter;
    showError('');
    const state = $('state-select').value;
    const plate = $('plate-input').value.trim();
    if (!state) return showError('Please choose the state.');
    App.busy(btn, true, '');
    try {
      const r = await api('/plate', { state, plate });
      $('vin-input').value = r.vin;
      App.busy(btn, false);
      runCheck(r.vin, btn);
    } catch (e) {
      App.busy(btn, false);
      showError(e.message);
    }
  });

  async function runCheck(vin, btn) {
    showError('');
    App.busy(btn, true, '');
    try {
      const d = await api('/check', { vin });
      history.replaceState(null, '', `/?vin=${vin}`);
      renderResults(d);
    } catch (e) {
      showError(e.message);
    } finally {
      App.busy(btn, false);
    }
  }

  const avail = (st, what) =>
    st === 'available' ? `<small class="ok">${what} available</small>` : st === 'disabled' ? '<small>Temporarily disabled</small>' : `<small>${what} unavailable</small>`;

  function payButtons(price) {
    const b = [];
    if (methods.includes('card')) b.push(`<button class="btn btn-primary btn-pill" data-pay="card">Pay ${price}</button>`);
    if (methods.includes('paypal')) b.push(`<button class="btn btn-paypal" data-pay="paypal">${b.length ? 'PayPal' : `Pay ${price} with PayPal`}</button>`);
    return b.length ? b.join('') : '<small class="muted">Checkout is not set up yet</small>';
  }

  function renderResults(d) {
    const v = d.vehicle;
    const h = d.reports.history;
    const a = d.reports.auction;
    const me = App.me;
    const priceText = money(h.priceCents);

    let histAction = '';
    let extra = '';
    if (h.status === 'available') {
      if (d.owned) histAction = `<a class="btn btn-green btn-pill" href="/report?id=${d.owned.id}&t=${d.owned.token}">View report</a>`;
      else if (me && me.credits > 0) histAction = `<button class="btn btn-primary btn-pill" id="use-credit">Use 1 credit</button>`;
      else {
        histAction = (h.intro ? `<s class="muted small">${money(cfg.pricing.singleCents)}</s>` : '') + payButtons(priceText);
        if (!me) {
          extra = `<div class="rc-extra">
            <input class="input" id="guest-email" type="email" placeholder="Email for your report link (recommended)">
            <div style="margin-top:8px">Have credits? <a href="/login?next=${encodeURIComponent('/?vin=' + d.vin)}">Sign in</a>${
              cfg.pricing.introCents > 0 ? ` · New? <a href="/register?next=${encodeURIComponent('/?vin=' + d.vin)}">Get Started</a> and pay ${money(cfg.pricing.introCents)} for your first report` : ''
            }</div></div>`;
        }
      }
    }
    const aucAction = a.status === 'available' ? `<a class="btn btn-dark btn-pill" href="/auctions?vin=${d.vin}">View free</a>` : '';

    $('results').innerHTML = `
      <div class="result-card">
        ${h.demo || a.demo ? '<div class="demo-banner">Demo mode: sample data, no real charges.</div>' : ''}
        ${!d.checkDigitOk ? '<div class="demo-banner">This VIN\'s check digit doesn\'t match – please double-check it.</div>' : ''}
        <div class="rc-head"><b>${esc(v ? [v.year, v.make, v.model].filter(Boolean).join(' ') : 'Vehicle')}</b><span>VIN: ${esc(d.vin)}</span></div>
        <div class="rc-row">
          <div class="rc-icon hist">${esc(cfg.siteName.slice(0, 2))}</div>
          <div class="info"><b>${esc(cfg.siteName)}</b>${avail(h.status, 'Report')}</div>
          <div class="rc-actions">${histAction}</div>
        </div>
        ${extra}
        <div class="rc-row">
          <div class="rc-icon auc">A</div>
          <div class="info"><b>Auction</b>${avail(a.status, 'Report')}</div>
          <div class="rc-actions">${aucAction}</div>
        </div>
        <div id="result-error" class="form-error hidden" style="margin:0 20px 14px"></div>
        <div class="rc-foot"><a id="search-again">Search again</a></div>
      </div>`;
    $('lookup').classList.add('hidden');
    $('results').classList.remove('hidden');
    $('search-again').onclick = showSearch;
    if ($('use-credit')) $('use-credit').onclick = (e) => getWithCredit(d.vin, e.target);
    $('results').querySelectorAll('[data-pay]').forEach((b) => (b.onclick = () => buySingle(d.vin, b, b.dataset.pay)));
  }

  function resultError(msg) {
    $('result-error').textContent = msg;
    $('result-error').classList.remove('hidden');
  }

  async function getWithCredit(vin, btn) {
    App.busy(btn, true, '');
    try {
      const r = await api('/reports', { vin });
      location.href = `/report?id=${r.id}&t=${r.token}`;
    } catch (e) {
      App.busy(btn, false);
      resultError(e.message);
    }
  }

  async function buySingle(vin, btn, method) {
    App.busy(btn, true, '');
    try {
      const email = $('guest-email') ? $('guest-email').value.trim() : '';
      const r = await api('/checkout/single', { vin, email, method });
      location.href = r.url;
    } catch (e) {
      App.busy(btn, false);
      resultError(e.message);
    }
  }

  // ---- Prefill from URL ----
  const qvin = App.qs('vin');
  if (App.qs('canceled')) App.toast('Payment canceled – you were not charged.');
  if (qvin && validVin(normalizeVin(qvin))) {
    $('vin-input').value = normalizeVin(qvin);
    runCheck(normalizeVin(qvin));
  }

  // ---- VIN barcode scanner ----
  let scanner = null;
  const loadScannerLib = () =>
    new Promise((resolve, reject) => {
      if (window.Html5Qrcode) return resolve();
      const s = document.createElement('script');
      s.src = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load the scanner.'));
      document.head.appendChild(s);
    });
  const formats = () => {
    const F = window.Html5QrcodeSupportedFormats;
    return [F.CODE_39, F.CODE_128, F.DATA_MATRIX, F.QR_CODE, F.PDF_417];
  };
  function onScanned(text) {
    const vin = normalizeVin(text);
    if (!validVin(vin)) {
      $('scan-msg').textContent = `That barcode isn't a VIN (${text.slice(0, 30)}). Keep trying.`;
      return false;
    }
    closeScanner();
    $('vin-input').value = vin;
    runCheck(vin);
    return true;
  }
  async function openScanner() {
    $('scan-modal').classList.remove('hidden');
    $('scan-msg').textContent = 'Starting camera…';
    try {
      await loadScannerLib();
      scanner = new window.Html5Qrcode('scanner-view', { formatsToSupport: formats(), verbose: false });
      await scanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 300, height: 120 } }, (t) => onScanned(t), () => {});
      $('scan-msg').textContent = '';
    } catch {
      $('scan-msg').textContent = 'Camera not available. You can upload a photo of the barcode instead.';
    }
  }
  async function closeScanner() {
    $('scan-modal').classList.add('hidden');
    if (scanner) {
      try {
        if (scanner.isScanning) await scanner.stop();
        scanner.clear();
      } catch {}
      scanner = null;
    }
  }
  $('scan-btn').onclick = openScanner;
  $('scan-close').onclick = closeScanner;
  $('scan-modal').addEventListener('click', (e) => e.target.id === 'scan-modal' && closeScanner());
  $('scan-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $('scan-msg').textContent = 'Reading photo…';
    try {
      await loadScannerLib();
      if (scanner && scanner.isScanning) await scanner.stop();
      scanner = scanner || new window.Html5Qrcode('scanner-view', { formatsToSupport: formats(), verbose: false });
      const text = await scanner.scanFile(file, false);
      if (!onScanned(text)) $('scan-msg').textContent = 'No VIN barcode found in that photo.';
    } catch {
      $('scan-msg').textContent = 'No barcode found in that photo. Try a closer, sharper picture.';
    }
    e.target.value = '';
  });
})();
