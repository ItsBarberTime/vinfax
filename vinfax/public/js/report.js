(async function () {
  const App = await window.App.ready;
  const { api, esc, fmtDate, num } = App;
  const id = App.qs('id');
  const t = App.qs('t') || '';
  const head = document.getElementById('report-head');
  const body = document.getElementById('report-body');

  let r;
  try {
    r = await api(`/reports/${encodeURIComponent(id || '')}?t=${encodeURIComponent(t)}`);
  } catch (e) {
    head.innerHTML = '<h1>Report not found</h1><p class="vin-line">Check the link, or sign in to the account that bought it.</p>';
    body.innerHTML = '<div class="card center"><a class="btn btn-primary" href="/">Run a new report</a></div>';
    return;
  }

  const d = r.data;
  const s = d.summary || {};
  const v = d.vehicle || {};
  document.title = `${App.vehicleName(v)} – ${d.vin} | ${App.config.siteName}`;

  head.innerHTML = `
    <div class="small" style="color:#3fb6ff;font-weight:800;letter-spacing:.08em;text-transform:uppercase">Vehicle History Report</div>
    <h1 style="margin-top:6px">${esc(App.vehicleName(v))}</h1>
    <div class="vin-line mono">VIN ${esc(d.vin)} · Report date ${fmtDate(d.generatedAt || r.createdAt)} · ID ${esc(r.id)}</div>`;

  const check = (ok, title, sub, kind) => `
    <div class="check ${kind || (ok ? 'ok' : 'bad')}">
      <div class="dot">${kind === 'info' ? 'i' : ok ? '✓' : '!'}</div>
      <div><b>${esc(title)}</b><span>${esc(sub)}</span></div>
    </div>`;
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  const table = (cols, rows) =>
    rows.length
      ? `<div class="table-wrap"><table class="data"><thead><tr>${cols.map((c) => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${rows
          .map((row) => `<tr>${cols.map((c) => `<td>${c[1](row)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>`
      : '<div class="empty">No records found.</div>';

  const section = (title, count, inner) => `
    <div class="card report-section">
      <h3>${title} <span class="count">${count}</span></h3>
      ${inner}
    </div>`;

  const specs = [
    ['Year', v.year], ['Make', v.make], ['Model', v.model], ['Trim', v.trim], ['Body', v.body],
    ['Engine', v.engine], ['Fuel', v.fuel], ['Drive', v.drive], ['Transmission', v.transmission], ['Fuel economy (mpg)', v.mpg], ['Seats', v.seating], ['Brakes', v.abs], ['Made in', v.madeIn],
  ].filter(([, val]) => val);

  const last = s.lastOdometer;
  const clean = !s.problemsFound;

  if (d.rawOnly && d.raw) {
    body.innerHTML = `
      <div class="card" style="margin-top:0">
        <div class="demo-banner" style="margin-bottom:14px">This provider returned data, but its fields aren't mapped yet. Edit <b>provider-map.json</b> to lay it out like a normal report. The raw response is shown below.</div>
        <h3>Raw provider response</h3>
        <pre class="log" style="white-space:pre-wrap">${esc(JSON.stringify(d.raw, null, 2))}</pre>
      </div>`;
    return;
  }

  body.innerHTML = `
    ${d.demo ? '<div class="demo-banner" style="margin-bottom:0">SAMPLE REPORT — demo data for testing, not real vehicle history.</div>' : ''}
    <div class="card" style="margin-top:${d.demo ? '12px' : '0'}">
      <div class="verdict ${clean ? 'ok' : 'bad'}">
        <span style="font-size:1.4rem">${clean ? '✓' : '⚠'}</span>
        <span>${clean ? 'No problems reported in this vehicle\'s records.' : `${plural(s.problemsFound, 'problem record')} found. Review the details below.`}</span>
      </div>
      <div class="summary-grid">
        ${check(!s.brands, 'Title brands', s.brands ? plural(s.brands, 'brand record') : 'No brands reported')}
        ${check(!s.accidents, 'Accidents', s.accidents ? plural(s.accidents, 'record') : 'None reported')}
        ${check(!s.salvage, 'Salvage / junk', s.salvage ? plural(s.salvage, 'record') : 'None reported')}
        ${check(!s.thefts, 'Theft', s.thefts ? plural(s.thefts, 'record') : 'None reported')}
        ${check(!s.odometerRollback, 'Odometer', s.odometerRollback ? 'Possible rollback' : last ? `Last: ${num(last.reading)} ${esc(last.unit)}` : 'No readings')}
        ${check(true, 'Title records', `${plural(s.titleRecords || 0, 'record')} · ${plural(s.liens || 0, 'lien')}`, 'info')}
        ${Array.isArray(d.recalls) ? check(!d.recalls.length, 'Safety recalls', d.recalls.length ? `${plural(d.recalls.length, 'recall')} for this model` : 'None found for this model', d.recalls.length ? 'bad' : 'ok') : ''}
      </div>
      <div class="actions no-print" style="margin-top:18px">
        <button class="btn btn-dark" onclick="window.print()">Print / Save as PDF</button>
        ${d.provider === 'vinaudit' ? `<a class="btn btn-outline" href="/api/reports/${esc(r.id)}/pdf?t=${encodeURIComponent(t)}">Download PDF</a><a class="btn btn-outline" href="/api/reports/${esc(r.id)}/pdf?t=${encodeURIComponent(t)}&lang=es">PDF en español</a>` : ''}
        <button class="btn btn-outline" id="copy-link">Copy report link</button>
        <a class="btn btn-outline" href="/auctions?vin=${esc(d.vin)}">Free auction history</a>
      </div>
    </div>

    ${specs.length ? section('Vehicle specifications', specs.length, `<div class="spec-list">${specs.map(([k, val]) => `<div><span>${k}</span><span>${esc(val)}</span></div>`).join('')}</div>`) : ''}

    ${section('Odometer history', (s.odometerReadings || []).length, `${odoChart(s.odometerReadings || [])}${table(
      [['Date', (x) => fmtDate(x.date)], ['Reading', (x) => `${num(x.reading)} ${esc(x.unit)}`]],
      s.odometerReadings || []
    )}`)}

    ${section('Title history', d.titles.length, table(
      [['Date', (x) => fmtDate(x.date)], ['State', (x) => esc(x.state)], ['Odometer', (x) => (x.odometer ? `${num(x.odometer)} ${esc(x.unit)}` : '—')], ['Current', (x) => (x.current ? '<b>Current title</b>' : '')]],
      d.titles
    ))}

    ${section('Title brands &amp; junk/salvage/insurance records', d.brands.length, table(
      [['Date', (x) => fmtDate(x.date)], ['Record', (x) => (x.info ? esc(x.type) + ' <span class="count">info</span>' : `<b>${esc(x.type)}</b>`)], ['Reported by', (x) => esc(x.source) || '—']],
      d.brands
    ))}

    ${section('Accidents', d.accidents.length, table(
      [['Date', (x) => fmtDate(x.date)], ['Type', (x) => esc(x.type)], ['Details', (x) => esc(x.details) || '—']],
      d.accidents
    ))}

    ${section('Salvage records', d.salvage.length, table(
      [['Date', (x) => fmtDate(x.date)], ['Type', (x) => esc(x.type)], ['Details', (x) => esc(x.details) || '—']],
      d.salvage
    ))}

    ${section('Theft records', d.thefts.length, table(
      [['Date', (x) => fmtDate(x.date)], ['Status', (x) => esc(x.status) || '—']],
      d.thefts
    ))}

    ${section('Liens', d.liens.length, table([['Date', (x) => fmtDate(x.date)], ['Record', (x) => esc(x.type)]], d.liens))}

    ${Array.isArray(d.recalls) ? section('Safety recalls for this model', d.recalls.length, d.recalls.length
      ? d.recalls.map((x) => `<div style="border-bottom:1px solid var(--line);padding:12px 0">
          <b>${esc(x.component)}</b> <span class="muted small">· ${fmtDate(x.date)}${x.campaign ? ' · Campaign ' + esc(x.campaign) : ''}</span>
          <p class="small" style="margin:6px 0">${esc(x.summary)}</p>
          ${x.remedy ? `<p class="small muted" style="margin:0"><b>Fix:</b> ${esc(x.remedy)}</p>` : ''}</div>`).join('') +
        '<p class="small muted" style="margin-top:10px">Recalls are listed for the model and year. Check if this exact car was fixed at <a href="https://www.nhtsa.gov/recalls" target="_blank" rel="noopener">nhtsa.gov/recalls</a> or with a dealer.</p>'
      : '<div class="empty">No safety recalls found for this model and year.</div>') : ''}

    ${section('Sales &amp; ownership changes', d.sales.length, table([['Date', (x) => fmtDate(x.date)], ['Event', (x) => esc(x.type)]], d.sales))}

    <div class="card report-section small muted">
      <b>About this report.</b> This report is based on records reported to the National Motor Vehicle Title Information System (NMVTIS) and other data sources by state agencies, insurers, junk and salvage yards and auctions.
      Not every event is reported, so a vehicle can have problems that don't appear here. Always get a pre-purchase inspection from a trusted mechanic.
      ${App.esc(App.config.siteName)} is not affiliated with CARFAX or AutoCheck.
    </div>`;

  document.getElementById('copy-link').onclick = async () => {
    const url = `${location.origin}/report?id=${r.id}&t=${t}`;
    try {
      await navigator.clipboard.writeText(url);
      App.toast('Report link copied');
    } catch {
      prompt('Copy this link:', url);
    }
  };

  function odoChart(points) {
    if (points.length < 2) return '';
    const W = 640, H = 200, P = 34;
    const xs = points.map((p) => Date.parse(p.date));
    const ys = points.map((p) => p.reading);
    const minX = Math.min(...xs), maxX = Math.max(...xs) || minX + 1;
    const maxY = Math.max(...ys) * 1.1 || 1;
    const X = (x) => P + ((x - minX) / (maxX - minX || 1)) * (W - P * 2);
    const Y = (y) => H - P - (y / maxY) * (H - P * 2);
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(ys[i]).toFixed(1)}`).join(' ');
    const dots = points.map((p, i) => `<circle cx="${X(xs[i]).toFixed(1)}" cy="${Y(ys[i]).toFixed(1)}" r="4.5" fill="#1e88f0"><title>${fmtDate(p.date)}: ${num(p.reading)}</title></circle>`).join('');
    return `<svg class="odo-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Odometer readings over time">
      <line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" stroke="#e3e8f0"/>
      <path d="${path}" fill="none" stroke="#0b1f3a" stroke-width="2.5"/>${dots}
      <text x="${P}" y="${H - 10}" font-size="11" fill="#5b6b82">${new Date(minX).getFullYear()}</text>
      <text x="${W - P}" y="${H - 10}" font-size="11" fill="#5b6b82" text-anchor="end">${new Date(maxX).getFullYear()}</text>
    </svg>`;
  }
})();
