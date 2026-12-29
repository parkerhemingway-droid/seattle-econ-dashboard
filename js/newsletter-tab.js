// "Newsletter Blasts" tab — port of the Lakeview dashboard
// "Monthly Newsletter Email NW - Email Blasts". Data comes from
// js/newsletter-data.js (refresh with scripts/fetch_newsletter_blasts.py).
//
// Metric definitions (same as the dashboard):
//   Open Rate = unique opens / delivered      Click Rate = unique clicks / delivered
//   Click-to-Open = unique clicks / unique opens
// Opens/clicks only exist for sends matched to email-tracking events.

function renderNewsletter() {
  const el = document.createElement('div');
  const D = typeof NEWSLETTER_DATA !== 'undefined' ? NEWSLETTER_DATA : null;

  el.innerHTML = `<div class="section-title">Newsletter Blasts</div>
    <div class="section-subtitle">Monthly Newsletter Email NW — Marketing Center email blasts by agent${D ? ` · Data as of ${D.generatedAt}` : ''}</div>`;

  if (!D) {
    el.insertAdjacentHTML('beforeend', '<p style="color:var(--text-muted)">No data loaded. Run <code>python3 scripts/fetch_newsletter_blasts.py</code>.</p>');
    return el;
  }

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const int = v => v == null ? '—' : Math.round(v).toLocaleString();
  const pct = (v, d = 1) => v == null ? '—' : `${(v * 100).toFixed(d)}%`;
  const ratio = (n, d) => d ? n / d : null;
  const monthLabel = m => new Date(m + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  const dayLabel = s => s ? String(s).slice(0, 10) : '—';

  const months = [...new Set(D.newsletter_metrics.map(r => r.send_month))].sort();
  const state = { agent: '', from: months[0], to: months[months.length - 1] };

  // ── Filters ──
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:0 0 16px';
  const inputCss = 'background:var(--surface2);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:7px 10px;font-size:0.85rem';
  const monthOpts = sel => months.map(m => `<option value="${m}"${m === sel ? ' selected' : ''}>${monthLabel(m)}</option>`).join('');
  bar.innerHTML = `
    <label class="luxury-hero-label">Agent<br><input id="nl-agent" type="search" placeholder="Search name or email…" style="${inputCss};width:240px"></label>
    <label class="luxury-hero-label">From<br><select id="nl-from" style="${inputCss}">${monthOpts(state.from)}</select></label>
    <label class="luxury-hero-label">To<br><select id="nl-to" style="${inputCss}">${monthOpts(state.to)}</select></label>
    <span id="nl-note" style="font-size:0.72rem;color:var(--text-muted);padding-bottom:8px"></span>
    <button id="nl-pdf" class="btn-icon" style="margin-left:auto;padding:7px 14px" title="Opens a print view — choose “Save as PDF”">⬇ Download PDF</button>
    <span id="nl-pdf-err" style="font-size:0.72rem;color:var(--red);padding-bottom:8px"></span>`;
  el.appendChild(bar);
  let snapshot = null; // what the tab is showing right now; the PDF prints this

  const body = document.createElement('div');
  el.appendChild(body);

  const matchAgent = (name, email) => {
    const q = state.agent.trim().toLowerCase();
    return !q || (name || '').toLowerCase().includes(q) || (email || '').toLowerCase().includes(q);
  };

  function draw() {
    ['nl-sends-chart', 'nl-rates-chart'].forEach(destroyChart);

    const rows = D.newsletter_metrics.filter(r =>
      r.send_month >= state.from && r.send_month <= state.to && matchAgent(r.agent_full_name, r.agent_email));
    const summary = D.agent_summary.filter(r => matchAgent(r.agent_full_name, r.agent_email));

    const sum = (arr, k) => arr.reduce((s, r) => s + (r[k] || 0), 0);
    const tot = {
      sends: sum(rows, 'num_email_blasts_sent'), tracked: sum(rows, 'num_sends_with_tracking'),
      delivered: sum(rows, 'emails_delivered'), opens: sum(rows, 'unique_opens'), clicks: sum(rows, 'unique_clicks'),
      agents: new Set(rows.map(r => r.agent_id)).size,
    };

    // Monthly roll-up (only months that have sends)
    const byMonth = new Map();
    rows.forEach(r => {
      const m = byMonth.get(r.send_month) || { sends: 0, delivered: 0, opens: 0, clicks: 0, agentIds: new Set() };
      m.sends += r.num_email_blasts_sent || 0; m.delivered += r.emails_delivered || 0;
      m.opens += r.unique_opens || 0; m.clicks += r.unique_clicks || 0;
      m.agentIds.add(r.agent_id);
      byMonth.set(r.send_month, m);
    });
    const mKeys = [...byMonth.keys()].sort();

    // Per-agent roll-up over the selected range (feeds the PDF's agent table).
    const byAgent = new Map();
    rows.forEach(r => {
      const a = byAgent.get(r.agent_id) || { name: r.agent_full_name, email: r.agent_email, sends: 0, months: 0, tracked: 0, delivered: 0, opens: 0, clicks: 0 };
      a.sends += r.num_email_blasts_sent || 0; a.months += 1; a.tracked += r.num_sends_with_tracking || 0;
      a.delivered += r.emails_delivered || 0; a.opens += r.unique_opens || 0; a.clicks += r.unique_clicks || 0;
      byAgent.set(r.agent_id, a);
    });
    byMonth.forEach(m => { m.agents = m.agentIds.size; });
    snapshot = {
      generatedAt: D.generatedAt, from: state.from, to: state.to, agentQuery: state.agent.trim(),
      tot, mKeys, byMonth, agents: [...byAgent.values()].sort((a, b) => b.sends - a.sends),
    };

    body.innerHTML = '';

    // Hero stats
    const hero = document.createElement('div');
    hero.className = 'luxury-hero';
    hero.innerHTML = [
      { label: 'Email Blasts Sent', value: int(tot.sends), sub: `${int(tot.tracked)} with tracking` },
      { label: 'Sending Agents', value: int(tot.agents), sub: 'distinct agents' },
      { label: 'Emails Delivered', value: int(tot.delivered), sub: 'tracked sends' },
      { label: 'Open Rate', value: pct(ratio(tot.opens, tot.delivered)), sub: 'inflated by Apple MPP' },
      { label: 'Click Rate', value: pct(ratio(tot.clicks, tot.delivered), 2), sub: 'clicks / delivered' },
      { label: 'Click-to-Open', value: pct(ratio(tot.clicks, tot.opens)), sub: 'clicks / opens' },
    ].map(s => `<div class="luxury-hero-stat"><div class="luxury-hero-label">${s.label}</div>
      <div class="luxury-hero-value">${s.value}</div><div class="luxury-hero-sub">${s.sub}</div></div>`).join('');
    body.appendChild(hero);

    const note = document.createElement('div');
    note.style.cssText = 'font-size:0.75rem;color:var(--text-muted);margin:-4px 0 4px';
    note.textContent = 'Opens and clicks come from email-tracking events matched to each send (~81% of sends have tracking), so rates cover tracked sends only.';
    body.appendChild(note);

    // Charts
    const row = document.createElement('div');
    row.className = 'luxury-chart-row';
    const mkCard = (title, id) => {
      const c = document.createElement('div');
      c.className = 'luxury-chart-card';
      c.style.cursor = 'default';
      c.innerHTML = `<div class="luxury-chart-title">${title}</div><div class="luxury-chart-wrap" style="height:260px"><canvas id="${id}"></canvas></div>`;
      return c;
    };
    row.append(mkCard('Email Blasts Sent Over Time', 'nl-sends-chart'), mkCard('Open, Click & Click-to-Open Rate Over Time', 'nl-rates-chart'));
    body.appendChild(row);

    const tickColor = '#90A4AE';
    const scale = { ticks: { color: tickColor, font: { size: 10 }, padding: 6, maxTicksLimit: 12 }, grid: { color: 'rgba(218,218,218,0.1)', drawTicks: false }, border: { display: false } };
    const tt = { backgroundColor: '#ffffff', borderColor: '#DADADA', borderWidth: 1, titleColor: '#000', bodyColor: '#4a4a4a', padding: 10, cornerRadius: 4 };
    const labels = mKeys.map(monthLabel);

    chartRegistry['nl-sends-chart'] = new Chart(document.getElementById('nl-sends-chart').getContext('2d'), {
      type: 'bar',
      data: { labels, datasets: [{ label: 'Email Blasts Sent', data: mKeys.map(k => byMonth.get(k).sends), backgroundColor: '#4f8ef7cc', borderRadius: 3, borderWidth: 0 }] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: tt }, scales: { x: { ...scale, grid: { display: false } }, y: { ...scale, beginAtZero: true } } },
    });

    const line = (label, fn, color) => ({ label, data: mKeys.map(k => { const m = byMonth.get(k); const v = fn(m); return v == null ? null : +(v * 100).toFixed(2); }), borderColor: color, backgroundColor: color, borderWidth: 2, pointRadius: 2, tension: 0.25, spanGaps: true });
    chartRegistry['nl-rates-chart'] = new Chart(document.getElementById('nl-rates-chart').getContext('2d'), {
      type: 'line',
      data: { labels, datasets: [
        line('Open Rate', m => ratio(m.opens, m.delivered), '#34d399'),
        line('Click Rate', m => ratio(m.clicks, m.delivered), '#fbbf24'),
        line('Click-to-Open Rate', m => ratio(m.clicks, m.opens), '#FF7043'),
      ] },
      options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { labels: { color: tickColor, boxWidth: 10, font: { size: 10 } } }, tooltip: { ...tt, callbacks: { label: c => ` ${c.dataset.label}: ${c.parsed.y}%` } } },
        scales: { x: { ...scale, grid: { display: false } }, y: { ...scale, beginAtZero: true, ticks: { ...scale.ticks, callback: v => v + '%' } } } },
    });

    // Tables
    const t1 = sortableTable('Agent Summary (All Time)', summary, [
      { k: 'agent_full_name', h: 'Agent', f: esc }, { k: 'agent_email', h: 'Email', f: esc },
      { k: 'total_email_blasts_sent', h: 'Blasts Sent', f: int, n: 1 }, { k: 'active_months', h: 'Active Months', f: int, n: 1 },
      { k: 'avg_blasts_per_active_month', h: 'Avg / Active Mo.', f: v => v == null ? '—' : v.toFixed(2), n: 1 },
      { k: 'num_sends_with_tracking', h: 'Tracked Sends', f: int, n: 1 }, { k: 'emails_delivered', h: 'Delivered', f: int, n: 1 },
      { k: 'avg_recipients_per_send', h: 'Avg Recipients', f: int, n: 1 },
      { k: 'open_rate', h: 'Open Rate', f: v => pct(v), n: 1 }, { k: 'click_rate', h: 'Click Rate', f: v => pct(v, 2), n: 1 },
      { k: 'click_to_open_rate', h: 'CTOR', f: v => pct(v), n: 1 },
      { k: 'first_sent_at', h: 'First Sent', f: dayLabel }, { k: 'last_sent_at', h: 'Last Sent', f: dayLabel },
    ], 'total_email_blasts_sent', 25, 'Not date-filtered — all-time totals per agent.');
    body.appendChild(t1);

    const detail = rows.map(r => ({ ...r,
      open_rate: ratio(r.unique_opens, r.emails_delivered), click_rate: ratio(r.unique_clicks, r.emails_delivered),
      ctor: ratio(r.unique_clicks, r.unique_opens) }));
    const t2 = sortableTable('Email Blasts per Agent per Month', detail, [
      { k: 'send_month', h: 'Send Month', f: monthLabel }, { k: 'agent_full_name', h: 'Agent', f: esc }, { k: 'agent_email', h: 'Email', f: esc },
      { k: 'num_email_blasts_sent', h: 'Blasts Sent', f: int, n: 1 }, { k: 'num_sends_with_tracking', h: 'Tracked Sends', f: int, n: 1 },
      { k: 'emails_delivered', h: 'Delivered', f: int, n: 1 }, { k: 'unique_opens', h: 'Opens', f: int, n: 1 },
      { k: 'open_rate', h: 'Open Rate', f: v => pct(v), n: 1 }, { k: 'unique_clicks', h: 'Clicks', f: int, n: 1 },
      { k: 'click_rate', h: 'Click Rate', f: v => pct(v, 2), n: 1 }, { k: 'ctor', h: 'CTOR', f: v => pct(v), n: 1 },
    ], 'send_month', 25);
    body.appendChild(t2);

    document.getElementById('nl-note').textContent = `${int(rows.length)} agent-months · ${int(summary.length)} agents`;
  }

  // Sortable, paged table. `sortKey` is the default (descending) sort.
  function sortableTable(title, data, cols, sortKey, pageSize, footnote) {
    const wrap = document.createElement('div');
    wrap.style.margin = '24px 0 0';
    const sort = { k: sortKey, dir: -1 };
    let shown = pageSize;
    const render = () => {
      const sorted = [...data].sort((a, b) => {
        const x = a[sort.k], y = b[sort.k];
        if (x == null) return 1; if (y == null) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
      const page = sorted.slice(0, shown);
      wrap.innerHTML = `<div class="subsection-title">${title} <span style="font-weight:400;color:var(--text-muted);font-size:0.75rem">· ${int(data.length)} rows${footnote ? ' · ' + footnote : ''}</span></div>
        <div style="overflow-x:auto"><table class="data-table"><thead><tr>${cols.map(c =>
          `<th data-k="${c.k}" style="cursor:pointer;white-space:nowrap${c.n ? ';text-align:right' : ''}">${c.h}${sort.k === c.k ? (sort.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`).join('')}</tr></thead>
        <tbody>${page.map(r => `<tr>${cols.map(c => `<td${c.n ? ' style="text-align:right"' : ''}>${c.f(r[c.k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
        ${shown < sorted.length ? `<button class="btn-icon" style="margin-top:10px;padding:6px 14px" data-more>Show more (${int(sorted.length - shown)} remaining)</button>` : ''}`;
      wrap.querySelectorAll('th').forEach(th => th.onclick = () => {
        const k = th.dataset.k;
        sort.dir = sort.k === k ? -sort.dir : (cols.find(c => c.k === k).n || k.endsWith('_at') || k === 'send_month' ? -1 : 1);
        sort.k = k; render();
      });
      const more = wrap.querySelector('[data-more]');
      if (more) more.onclick = () => { shown += 100; render(); };
    };
    render();
    return wrap;
  }

  bar.querySelector('#nl-pdf').addEventListener('click', () => {
    const err = bar.querySelector('#nl-pdf-err');
    err.textContent = '';
    if (typeof newsletterPdf !== 'function' || !snapshot) { err.textContent = 'PDF export unavailable.'; return; }
    if (!newsletterPdf(snapshot)) err.textContent = 'Popup blocked — allow popups for this site and try again.';
  });

  let debounce;
  bar.querySelector('#nl-agent').addEventListener('input', e => { clearTimeout(debounce); debounce = setTimeout(() => { state.agent = e.target.value; draw(); }, 200); });
  bar.querySelector('#nl-from').addEventListener('change', e => { state.from = e.target.value; if (state.from > state.to) { state.to = state.from; bar.querySelector('#nl-to').value = state.to; } draw(); });
  bar.querySelector('#nl-to').addEventListener('change', e => { state.to = e.target.value; if (state.to < state.from) { state.from = state.to; bar.querySelector('#nl-from').value = state.from; } draw(); });

  // Canvases must be in the document before Chart.js can size them.
  setTimeout(draw, 0);
  return el;
}
