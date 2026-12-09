// Shared helpers + header/footer for every page.
(function () {
  const App = {};
  window.App = App;

  App.esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  App.money = (cents) => '$' + (cents / 100).toFixed(2);
  App.qs = (k) => new URLSearchParams(location.search).get(k);
  App.fmtDate = (d) => {
    if (!d) return '—';
    const t = Date.parse(d);
    if (Number.isNaN(t)) return App.esc(d);
    return new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: d.length === 10 ? 'UTC' : undefined });
  };
  App.num = (n) => (n == null ? '—' : Number(n).toLocaleString());

  App.api = async (path, body, method) => {
    const opts = { method: method || (body ? 'POST' : 'GET'), credentials: 'same-origin', headers: {} };
    if (body) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch('/api' + path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Something went wrong. Please try again.');
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  };

  App.toast = (msg, ms = 3200) => {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms);
  };

  App.busy = (btn, on, label) => {
    if (!btn) return;
    if (on) {
      btn.dataset.label = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = `<span class="spinner"></span> ${label || ''}`;
    } else {
      btn.disabled = false;
      if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
    }
  };

  App.carIcon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h14M3 13l2-6a2 2 0 0 1 2-1h10a2 2 0 0 1 2 1l2 6v4a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-1H7v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><circle cx="7.5" cy="13.5" r="1"/><circle cx="16.5" cy="13.5" r="1"/></svg>';

  App.vehicleName = (v) => (v ? [v.year, v.make, v.model, v.trim].filter(Boolean).join(' ') : 'Vehicle');

  function renderHeader() {
    const c = App.config;
    const me = App.me;
    const path = location.pathname.replace(/\.html$/, '');
    const link = (href, text) => {
      const active = (href === '/' ? path === '/' || path === '/index' : path === href) ? 'active' : '';
      return `<a href="${href}" class="${active}">${text}</a>`;
    };
    const right = me
      ? `<a class="credits-pill" href="/account">${me.credits} credit${me.credits === 1 ? '' : 's'}</a>
         ${me.isAdmin ? '<a class="btn btn-ghost btn-sm" href="/admin">Admin</a>' : ''}
         <a class="btn btn-ghost btn-sm" href="/account">Account</a>`
      : `<a class="btn btn-ghost btn-sm" href="/login">Sign in</a>
         <a class="btn btn-primary btn-sm" href="/register">Register</a>`;
    const el = document.getElementById('site-header');
    if (!el) return;
    el.className = 'site-header';
    el.innerHTML = `
      <div class="container bar">
        <a class="brand" href="/"><img src="/img/logo.svg" alt="">${App.esc(c.siteName)}</a>
        <nav class="nav" id="nav">
          ${link('/', 'Run Report')}
          ${link('/auctions', 'Auctions')}
          ${c.packagesEnabled ? link('/packages', 'Packages') : ''}
          ${link('/support', 'Support')}
          ${me ? link('/account', 'My Reports') : ''}
          ${me && me.isAdmin ? link('/admin', 'Admin') : ''}
        </nav>
        <div class="header-right">${right}
          <button class="menu-btn" aria-label="Menu" id="menu-btn">☰</button>
        </div>
      </div>`;
    document.getElementById('menu-btn').onclick = () => document.getElementById('nav').classList.toggle('open');
  }

  function renderFooter() {
    const c = App.config;
    const el = document.getElementById('site-footer');
    if (!el) return;
    el.className = 'site-footer';
    el.innerHTML = `
      <div class="container">
        <div class="footer-grid">
          <div>
            <a class="brand" href="/"><img src="/img/logo.svg" alt="">${App.esc(c.siteName)}</a>
            <p style="margin-top:10px;max-width:360px">Instant vehicle history reports and free auction history for used vehicles in the USA.</p>
          </div>
          <div class="footer-links">
            <a href="mailto:${App.esc(c.supportEmail)}">${App.esc(c.supportEmail)}</a>
            <a href="/find-report">Find my report</a>
            <a href="/support">Feedback</a>
            ${c.telegramUrl ? `<a href="${App.esc(c.telegramUrl)}" target="_blank" rel="noopener">Telegram</a>` : ''}
            <a href="/privacy">Privacy Policy</a>
            <a href="/terms">Terms of Service</a>
          </div>
        </div>
        <div class="disclaimer">
          © ${new Date().getFullYear()} ${App.esc(c.siteName)}. ${App.esc(c.siteName)} is an independent service and is not affiliated with CARFAX, AutoCheck or any vehicle manufacturer.
          All third-party trademarks are the property of their respective owners. Vehicle history data is provided by NMVTIS-approved data providers; no report can guarantee a vehicle's full history.
        </div>
      </div>`;
  }

  App.supportBlock = () => {
    const c = App.config;
    return `
      <div class="card support">
        <img src="/img/support.svg" alt="">
        <div>
          <h3>Need help? We're here.</h3>
          <p class="muted" style="margin:0">Email <a href="mailto:${App.esc(c.supportEmail)}">${App.esc(c.supportEmail)}</a> or send us feedback. We usually reply within ${App.esc(c.replyHours)} hours.</p>
        </div>
        <div class="actions">
          <a class="btn btn-outline" href="/support">Contact us</a>
          ${c.telegramUrl ? `<a class="btn btn-dark" href="${App.esc(c.telegramUrl)}" target="_blank" rel="noopener">Telegram</a>` : ''}
        </div>
      </div>`;
  };

  App.refreshMe = async () => {
    App.me = (await App.api('/auth/me')).user;
    renderHeader();
    return App.me;
  };

  App.logout = async () => {
    await App.api('/auth/logout', {});
    location.href = '/';
  };

  App.ready = new Promise((resolve) => {
    Promise.all([App.api('/config'), App.api('/auth/me').catch(() => ({ user: null }))])
      .then(([config, me]) => {
        App.config = config;
        App.me = me.user;
        renderHeader();
        renderFooter();
        resolve(App);
      })
      .catch(() => {
        document.body.insertAdjacentHTML('afterbegin', '<div class="form-error" style="margin:0;border-radius:0">Could not reach the server.</div>');
      });
  });
})();
