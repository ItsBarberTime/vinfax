(async function () {
  const App = await window.App.ready;
  const { api, esc, fmtDate, money } = App;
  if (!App.me || !App.me.isAdmin) {
    location.href = '/login?next=/account';
    return;
  }
  const panel = document.getElementById('panel');
  const dollars = (c) => (c / 100).toFixed(2);
  let cannedCache = [];

  async function loadStats() {
    const s = await api('/admin/stats');
    const f = s.features;
    document.getElementById('feature-line').textContent =
      `Mode: ${s.manual ? 'manual (you deliver reports)' : f.history} · Payments: ${f.payments} · Email: ${f.email}`;
    const stat = (v, l, hot) => `<div class="card stat"${hot ? ' style="border-color:#1e88f0"' : ''}><b${hot ? ' style="color:#1e88f0"' : ''}>${v}</b><span>${l}</span></div>`;
    document.getElementById('stats').innerHTML =
      stat(s.awaitingReports, 'Reports to send', s.awaitingReports > 0) +
      stat(money(s.revenueTodayCents), 'Revenue today') +
      stat(money(s.revenueCents), 'Total revenue') +
      stat(s.deliveredReports, 'Reports delivered') +
      stat(s.paidOrders, 'Paid orders') +
      stat(s.users, 'Users');
  }

  // ---- read a chosen PDF as base64, send it, deliver the report ----
  async function sendReport(orderId, input, btn) {
    const file = input.files[0];
    if (!file) return App.toast('Choose your report PDF first.');
    if (file.type && file.type !== 'application/pdf') return App.toast('That file is not a PDF.');
    if (file.size > 25 * 1024 * 1024) return App.toast('That PDF is too big (max 25 MB).');
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'Sending…';
    try {
      const dataB64 = await new Promise((res, rej) => {
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(new Error('Could not read the file.'));
        fr.readAsDataURL(file);
      });
      await api(`/admin/orders/${orderId}/deliver`, { filename: file.name, dataB64 });
      App.toast('Report sent to the customer ✓');
      tabs.orders();
      loadStats();
    } catch (e) {
      btn.disabled = false;
      btn.textContent = label;
      App.toast(e.message);
    }
  }

  const tabs = {
    async orders() {
      const { orders } = await api('/admin/orders');
      const todo = orders.filter((o) => o.status === 'awaiting_report');
      const todoHtml = todo.length
        ? `<h3 style="margin:0 0 10px">Reports to send (${todo.length})</h3>
           <div class="grid" style="gap:12px;margin-bottom:22px">${todo
             .map(
               (o) => `<div class="card" style="border-color:#1e88f0">
                 <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px">
                   <div><b class="mono">${esc(o.vin || '')}</b> <span class="muted small">· ${esc(o.email || 'no email')}</span></div>
                   <span class="muted small">${fmtDate(o.paidAt || o.createdAt)} · Order ${esc(o.id)}</span>
                 </div>
                 <div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap">
                   <input type="file" accept="application/pdf" id="f-${o.id}" class="input" style="flex:1;min-width:180px;padding:8px">
                   <button class="btn btn-primary" data-send="${o.id}">Send report</button>
                 </div></div>`
             )
             .join('')}</div>`
        : '<div class="card" style="margin-bottom:22px"><b>Nothing waiting 🎉</b><div class="muted small">New paid orders will appear here for you to send.</div></div>';

      panel.innerHTML = `${todoHtml}
        <h3 style="margin:0 0 10px">All orders</h3>
        ${orders.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Date</th><th>Email</th><th>Item</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>${orders
          .map(
            (o) => `<tr><td>${fmtDate(o.paidAt || o.createdAt)}</td><td>${esc(o.email || 'guest')}</td>
            <td>${o.type === 'package' ? `${esc(o.packageId)} · ${o.credits} credits` : `<span class="mono">${esc(o.vin || '')}</span>${o.intro ? ' <span class="badge">intro</span>' : ''}`}</td>
            <td>${money(o.amountCents)}</td>
            <td><span class="badge ${esc(o.status)}">${esc(o.status.replace('_', ' '))}</span>${o.error ? `<div class="small muted">${esc(o.error)}</div>` : ''}</td>
            <td><div class="actions">
              ${o.report && o.report.kind === 'pdf' ? `<a class="btn btn-outline btn-sm" href="/api/reports/${o.report.id}/file?t=${o.report.token}" target="_blank" rel="noopener">PDF</a><button class="btn btn-outline btn-sm" data-resend="${o.id}">Resend</button>` : ''}
              ${o.report && o.report.kind !== 'pdf' ? `<a class="btn btn-outline btn-sm" href="/report?id=${o.report.id}&t=${o.report.token}">Report</a>` : ''}
              ${o.refunded ? '<span class="badge">refunded</span>' : `<button class="btn btn-outline btn-sm" data-refund="${o.id}">Refund</button>`}
            </div></td></tr>`
          )
          .join('')}</tbody></table></div>` : '<div class="empty">No paid orders yet.</div>'}`;

      panel.querySelectorAll('[data-send]').forEach((b) => (b.onclick = () => sendReport(b.dataset.send, document.getElementById('f-' + b.dataset.send), b)));
      panel.querySelectorAll('[data-resend]').forEach((b) => (b.onclick = async () => {
        b.disabled = true;
        try { await api(`/admin/orders/${b.dataset.resend}/resend`, {}); App.toast('Email resent'); } catch (e) { App.toast(e.message); }
        b.disabled = false;
      }));
      panel.querySelectorAll('[data-refund]').forEach((b) => (b.onclick = async () => {
        if (!confirm('Refund this order in full? Package credits are taken back.')) return;
        b.disabled = true;
        try { await api(`/admin/orders/${b.dataset.refund}/refund`, {}); App.toast('Refunded'); tabs.orders(); loadStats(); }
        catch (e) { b.disabled = false; App.toast(e.message); }
      }));
    },

    async packages() {
      const { packages: list, enabled } = await api('/admin/packages');
      panel.innerHTML = `
        <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px">
          <div><b>Packages page</b><div class="muted small">Customers ${enabled ? 'can see and buy packages.' : 'cannot see packages right now.'}</div></div>
          <button class="btn ${enabled ? 'btn-outline' : 'btn-primary'}" id="pkg-toggle">${enabled ? 'Turn packages OFF' : 'Turn packages ON'}</button>
        </div>
        <div id="pkg-list"></div>
        <button class="btn btn-dark btn-block" id="pkg-add" style="margin-top:4px">+ Add a package</button>`;
      renderPackages(list);

      document.getElementById('pkg-toggle').onclick = async (e) => {
        e.target.disabled = true;
        try { await api('/admin/packages/toggle', { enabled: !enabled }); tabs.packages(); App.toast('Saved'); }
        catch (err) { e.target.disabled = false; App.toast(err.message); }
      };
      document.getElementById('pkg-add').onclick = () => {
        document.getElementById('pkg-list').insertAdjacentHTML('beforeend', pkgCard({ id: 'new', name: '', priceCents: 0, credits: 1, tagline: '', popular: false, active: true }));
        bindPkgCards();
        document.querySelector('[data-pkg="new"]').scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    },

    async users(q = '') {
      const { users } = await api('/admin/users?q=' + encodeURIComponent(q));
      panel.innerHTML = `
        <form id="user-search" class="search-row" style="margin-bottom:14px"><input class="input" name="q" placeholder="Search by email" value="${esc(q)}"><button class="btn btn-dark">Search</button></form>
        ${users.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Customer</th><th>Joined</th><th>Reports</th><th>Credits</th><th>Adjust</th></tr></thead><tbody>${users
          .map(
            (u) => `<tr><td><b>${esc(u.name || '—')}</b> ${u.isAdmin ? '<span class="badge">admin</span>' : ''}<div class="small muted">${esc(u.email)}${u.phone ? ` · ${esc(u.phone)}` : ''}</div></td><td>${fmtDate(u.createdAt)}</td><td>${u.reports}</td>
            <td><b id="cr-${u.id}">${u.credits}</b></td>
            <td><div class="search-row"><input class="input" style="max-width:80px;padding:6px 10px" type="number" id="d-${u.id}" placeholder="+5"><button class="btn btn-outline btn-sm" data-user="${u.id}">Apply</button></div></td></tr>`
          )
          .join('')}</tbody></table></div>` : '<div class="empty">No users found.</div>'}`;
      document.getElementById('user-search').onsubmit = (e) => { e.preventDefault(); tabs.users(e.target.q.value); };
      panel.querySelectorAll('button[data-user]').forEach((b) => (b.onclick = async () => {
        const id = b.dataset.user;
        const delta = Number(document.getElementById('d-' + id).value);
        if (!delta) return;
        try { const r = await api(`/admin/users/${id}/credits`, { delta }); document.getElementById('cr-' + id).textContent = r.credits; document.getElementById('d-' + id).value = ''; App.toast('Updated'); }
        catch (e) { App.toast(e.message); }
      }));
    },

    async messages() {
      const [{ messages }, { canned }] = await Promise.all([api('/admin/messages'), api('/admin/canned')]);
      cannedCache = canned;
      if (!messages.length) { panel.innerHTML = '<div class="empty">No messages yet. Customer conversations show up here.</div>'; return; }
      panel.innerHTML = messages.map((m) => {
        const bubbles = (m.messages || []).map((x) => {
          const mine = x.from === 'admin';
          return `<div style="display:flex;justify-content:${mine ? 'flex-end' : 'flex-start'};margin:6px 0">
            <div style="max-width:80%;background:${mine ? '#1e88f0' : '#eef2f8'};color:${mine ? '#fff' : '#142033'};padding:8px 12px;border-radius:12px;white-space:pre-wrap">${esc(x.text)}<div style="font-size:11px;opacity:.7;margin-top:3px">${fmtDate(x.at)}</div></div></div>`;
        }).join('');
        return `<div class="card" style="margin-bottom:14px;${m.done ? 'opacity:.6' : ''}${m.unread ? 'border-color:#1e88f0' : ''}" data-thread="${m.id}">
          <div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:6px">
            <div><b>${esc(m.subject)}</b> ${m.unread ? '<span class="badge" style="background:#1e88f0;color:#fff">new</span>' : ''}${m.done ? ' <span class="badge">closed</span>' : ''}
              <div class="small muted">${esc(m.name || 'No name')} · <a href="mailto:${esc(m.email)}">${esc(m.email)}</a></div></div>
            <span class="muted small">${fmtDate(m.updatedAt || m.createdAt)}</span>
          </div>
          <div style="margin:10px 0">${bubbles}</div>
          <select class="input canned-pick" style="margin-bottom:8px"><option value="">Insert a quick reply…</option>${cannedCache.map((c, i) => `<option value="${i}">${esc(c.title)}</option>`).join('')}</select>
          <textarea class="input reply-text" rows="2" placeholder="Type your reply — the customer gets it by email"></textarea>
          <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
            <button class="btn btn-primary btn-sm" data-reply="${m.id}">Send reply</button>
            <button class="btn btn-outline btn-sm" data-done="${!m.done}" data-close="${m.id}">${m.done ? 'Reopen' : 'Mark done'}</button>
          </div></div>`;
      }).join('');

      panel.querySelectorAll('[data-thread]').forEach((card) => {
        const pick = card.querySelector('.canned-pick');
        const ta = card.querySelector('.reply-text');
        pick.onchange = () => { const c = cannedCache[pick.value]; if (c) { ta.value = (ta.value ? ta.value + '\n\n' : '') + c.body; pick.value = ''; ta.focus(); } };
      });
      panel.querySelectorAll('[data-reply]').forEach((b) => (b.onclick = async () => {
        const card = b.closest('[data-thread]');
        const text = card.querySelector('.reply-text').value.trim();
        if (!text) return App.toast('Write a reply first.');
        b.disabled = true;
        try { await api(`/admin/messages/${b.dataset.reply}/reply`, { text }); App.toast('Reply sent ✓'); tabs.messages(); loadStats(); }
        catch (e) { b.disabled = false; App.toast(e.message); }
      }));
      panel.querySelectorAll('[data-close]').forEach((b) => (b.onclick = async () => {
        await api(`/admin/messages/${b.dataset.close}/done`, { done: b.dataset.done === 'true' });
        tabs.messages(); loadStats();
      }));
    },

    async canned() {
      const { canned } = await api('/admin/canned');
      panel.innerHTML = `
        <div class="card" style="margin-bottom:16px"><b>Quick replies</b>
          <div class="muted small">Customers see these on the support page and can read the answer instantly. You can also drop them into a reply with one click.</div></div>
        <div id="canned-list"></div>
        <button class="btn btn-dark btn-block" id="canned-add" style="margin-top:4px">+ Add a quick reply</button>`;
      renderCanned(canned);
      document.getElementById('canned-add').onclick = () => {
        document.getElementById('canned-list').insertAdjacentHTML('beforeend', cannedCard({ id: 'new', title: '', body: '' }));
        bindCanned();
        document.querySelector('[data-canned="new"]').scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
    },

    async email() {
      const { email } = await api('/admin/settings/email');
      panel.innerHTML = `
        <div class="grid grid-2" style="gap:16px;align-items:start">
          <div class="card">
            <b>Report-ready email</b>
            <div class="muted small" style="margin-bottom:10px">This is what customers get when you send their report. Tags fill in automatically: <code>{{vin}}</code>, <code>{{name}}</code>, <code>{{orderId}}</code>, <code>{{site}}</code>.</div>
            <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:12px">
              <button class="btn btn-outline btn-sm" data-preset="vin">Title = VIN</button>
              <button class="btn btn-outline btn-sm" data-preset="auto">Automated</button>
              <button class="btn btn-outline btn-sm" data-preset="friendly">Friendly</button>
            </div>
            <div class="field"><label class="small">Logo image URL (optional)</label><input class="input" id="e-logo" placeholder="https://yoursite.com/logo.png" value="${esc(email.logoUrl || '')}"></div>
            <div class="field"><label class="small">Subject / title</label><input class="input" id="e-subject" value="${esc(email.subject || '')}"></div>
            <div class="field"><label class="small">Header</label><input class="input" id="e-heading" value="${esc(email.heading || '')}"></div>
            <div class="field"><label class="small">Message</label><textarea class="input" id="e-body" rows="4">${esc(email.body || '')}</textarea></div>
            <div class="field"><label class="small">Button label</label><input class="input" id="e-btn" value="${esc(email.buttonLabel || '')}"></div>
            <div class="field"><label class="small">Sign-off</label><input class="input" id="e-signoff" value="${esc(email.signoff || '')}"></div>
            <label class="small" style="display:flex;gap:6px;align-items:center;margin:4px 0 14px"><input type="checkbox" id="e-attach" ${email.attachPdf !== false ? 'checked' : ''}> Attach the report PDF to the email</label>
            <button class="btn btn-primary btn-block" id="e-save">Save email</button>
          </div>
          <div>
            <div class="muted small" style="margin-bottom:6px">Live preview</div>
            <div class="card" style="padding:12px"><div class="small muted" style="margin-bottom:6px">Subject: <b id="pv-subject"></b></div><div id="pv-html" style="background:#fff;border-radius:8px;overflow:auto"></div></div>
          </div>
        </div>`;

      const fields = () => ({
        logoUrl: document.getElementById('e-logo').value,
        subject: document.getElementById('e-subject').value,
        heading: document.getElementById('e-heading').value,
        body: document.getElementById('e-body').value,
        buttonLabel: document.getElementById('e-btn').value,
        signoff: document.getElementById('e-signoff').value,
        attachPdf: document.getElementById('e-attach').checked,
      });
      let pvTimer;
      const refreshPreview = async () => {
        try { const p = await api('/admin/settings/email/preview', fields()); document.getElementById('pv-subject').textContent = p.subject; document.getElementById('pv-html').innerHTML = p.html; }
        catch {}
      };
      panel.querySelectorAll('#e-logo,#e-subject,#e-heading,#e-body,#e-btn,#e-signoff,#e-attach').forEach((el) => el.addEventListener('input', () => { clearTimeout(pvTimer); pvTimer = setTimeout(refreshPreview, 250); }));
      const presets = {
        vin: { subject: '{{vin}}', heading: 'Your vehicle history report', body: 'Your report for VIN {{vin}} is attached and ready to download.' },
        auto: { subject: '{{site}} Automated — report for {{vin}}', heading: 'Your report is ready', body: 'Your vehicle history report for VIN {{vin}} is attached. Order {{orderId}}.' },
        friendly: { subject: "Here's your report, {{name}}! — {{vin}}", heading: 'Thanks for your order, {{name}}!', body: "Your full vehicle history report for VIN {{vin}} is attached. Reply any time if you have questions." },
      };
      panel.querySelectorAll('[data-preset]').forEach((b) => (b.onclick = () => {
        const p = presets[b.dataset.preset];
        document.getElementById('e-subject').value = p.subject;
        document.getElementById('e-heading').value = p.heading;
        document.getElementById('e-body').value = p.body;
        refreshPreview();
      }));
      document.getElementById('e-save').onclick = async (e) => {
        e.target.disabled = true;
        try { await api('/admin/settings/email', fields(), 'PUT'); App.toast('Email saved ✓'); }
        catch (err) { App.toast(err.message); }
        e.target.disabled = false;
      };
      refreshPreview();
    },

    async searches() {
      const { searches } = await api('/admin/searches');
      panel.innerHTML = searches.length
        ? `<div class="table-wrap"><table class="data"><thead><tr><th>Time</th><th>VIN</th><th>User</th></tr></thead><tbody>${searches
            .map((s) => `<tr><td>${new Date(s.at).toLocaleString()}</td><td class="mono">${esc(s.vin)}</td><td>${s.userId ? 'member' : 'guest'}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">No searches yet.</div>';
    },

    async audit() {
      const { audit } = await api('/admin/audit');
      panel.innerHTML = audit.length
        ? `<div class="table-wrap"><table class="data"><thead><tr><th>Time</th><th>Admin</th><th>Action</th><th>Detail</th></tr></thead><tbody>${audit
            .map((a) => `<tr><td>${new Date(a.at).toLocaleString()}</td><td>${esc(a.admin)}</td><td>${esc(a.action)}</td><td class="muted">${esc(a.detail)}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">No activity yet.</div>';
    },
  };

  // ---- package editor cards ----
  function pkgCard(p) {
    return `<div class="card" data-pkg="${esc(p.id)}" style="margin-bottom:12px">
      <div class="grid grid-2" style="gap:10px">
        <div><label class="small">Name</label><input class="input" data-f="name" value="${esc(p.name)}" placeholder="Starter"></div>
        <div><label class="small">Tagline</label><input class="input" data-f="tagline" value="${esc(p.tagline || '')}" placeholder="Perfect for getting started"></div>
        <div><label class="small">Price (USD)</label><input class="input" data-f="price" type="number" step="0.01" min="0" value="${dollars(p.priceCents)}"></div>
        <div><label class="small">Credits (reports)</label><input class="input" data-f="credits" type="number" min="1" value="${esc(p.credits)}"></div>
      </div>
      <div class="row" style="gap:16px;margin-top:10px;flex-wrap:wrap">
        <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-f="popular" ${p.popular ? 'checked' : ''}> Most popular</label>
        <label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-f="active" ${p.active !== false ? 'checked' : ''}> Visible</label>
        <div style="flex:1"></div>
        <button class="btn btn-primary btn-sm" data-save>Save</button>
        <button class="btn btn-outline btn-sm" data-del>${p.id === 'new' ? 'Cancel' : 'Delete'}</button>
      </div></div>`;
  }
  function renderPackages(list) {
    document.getElementById('pkg-list').innerHTML = list.length ? list.map(pkgCard).join('') : '<div class="empty">No packages yet. Add one below.</div>';
    bindPkgCards();
  }
  function bindPkgCards() {
    document.querySelectorAll('[data-pkg]').forEach((card) => {
      const id = card.dataset.pkg;
      const val = (f) => card.querySelector(`[data-f="${f}"]`);
      card.querySelector('[data-save]').onclick = async (e) => {
        const body = {
          name: val('name').value,
          priceCents: Math.round(Number(val('price').value) * 100),
          credits: Number(val('credits').value),
          tagline: val('tagline').value,
          popular: val('popular').checked,
          active: val('active').checked,
        };
        e.target.disabled = true;
        try {
          if (id === 'new') await api('/admin/packages', body);
          else await api('/admin/packages/' + id, body, 'PUT');
          App.toast('Saved'); tabs.packages();
        } catch (err) { e.target.disabled = false; App.toast(err.message); }
      };
      card.querySelector('[data-del]').onclick = async () => {
        if (id === 'new') return card.remove();
        if (!confirm('Delete this package?')) return;
        try { await api('/admin/packages/' + id, {}, 'DELETE'); App.toast('Deleted'); tabs.packages(); }
        catch (e) { App.toast(e.message); }
      };
    });
  }

  // ---- quick-reply editor cards ----
  function cannedCard(c) {
    return `<div class="card" data-canned="${esc(c.id)}" style="margin-bottom:12px">
      <div class="field"><label class="small">Title (the question)</label><input class="input" data-f="title" value="${esc(c.title)}" placeholder="How long does my report take?"></div>
      <div class="field"><label class="small">Answer</label><textarea class="input" data-f="body" rows="3" placeholder="Write the answer customers will see.">${esc(c.body || '')}</textarea></div>
      <div class="row" style="gap:8px;justify-content:flex-end">
        <button class="btn btn-primary btn-sm" data-save>Save</button>
        <button class="btn btn-outline btn-sm" data-del>${c.id === 'new' ? 'Cancel' : 'Delete'}</button>
      </div></div>`;
  }
  function renderCanned(list) {
    document.getElementById('canned-list').innerHTML = list.length ? list.map(cannedCard).join('') : '<div class="empty">No quick replies yet. Add one below.</div>';
    bindCanned();
  }
  function bindCanned() {
    document.querySelectorAll('[data-canned]').forEach((card) => {
      const id = card.dataset.canned;
      const val = (f) => card.querySelector(`[data-f="${f}"]`);
      card.querySelector('[data-save]').onclick = async (e) => {
        const body = { title: val('title').value, body: val('body').value };
        e.target.disabled = true;
        try {
          if (id === 'new') await api('/admin/canned', body);
          else await api('/admin/canned/' + id, body, 'PUT');
          App.toast('Saved'); tabs.canned();
        } catch (err) { e.target.disabled = false; App.toast(err.message); }
      };
      card.querySelector('[data-del]').onclick = async () => {
        if (id === 'new') return card.remove();
        if (!confirm('Delete this quick reply?')) return;
        try { await api('/admin/canned/' + id, {}, 'DELETE'); App.toast('Deleted'); tabs.canned(); }
        catch (e) { App.toast(e.message); }
      };
    });
  }

  document.querySelectorAll('.admin-tabs .tab').forEach((t) =>
    t.addEventListener('click', () => {
      document.querySelectorAll('.admin-tabs .tab').forEach((x) => x.classList.toggle('active', x === t));
      panel.innerHTML = '<div class="loading-block"><span class="spinner"></span></div>';
      tabs[t.dataset.tab]();
    })
  );

  loadStats();
  tabs.orders();
})();
