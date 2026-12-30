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
  const state = { agent: '', region: '', from: months[0], to: months[months.length - 1] };

  // Region is read from the email template title by the dataset SQL (keyword
  // match, first hit wins). Data fetched before regions existed has no `region`
  // field; the region UI is hidden then rather than showing one fake bucket.
  const hasRegion = D.newsletter_metrics.some(r => r.region);
  // Stopgap: blasts-per-region-per-month export (no agents or rates), used only
  // until the agent-level data has been fetched with regions.
  const RB = !hasRegion && typeof NEWSLETTER_REGION_BLASTS !== 'undefined' ? NEWSLETTER_REGION_BLASTS : null;
  const blastsOnly = !!RB;
  const regionOf = r => r.region || 'No Region in Title';
  const regionTotals = new Map();
  if (RB) RB.forEach(r => regionTotals.set(r.region, (regionTotals.get(r.region) || 0) + r.blasts));
  else D.newsletter_metrics.forEach(r => regionTotals.set(regionOf(r), (regionTotals.get(regionOf(r)) || 0) + (r.num_email_blasts_sent || 0)));
  // On the blasts-only stopgap a selected region can filter blasts, but agents,
  // delivery and rates have no region, so those show "—" instead of all-region numbers.
  const regionBlind = () => blastsOnly && !!state.region;
  const regionBlasts = m => RB.reduce((t, r) => t + (r.region === state.region && r.send_month === m ? r.blasts : 0), 0);
  const regions = [...regionTotals.entries()].sort((a, b) => b[1] - a[1]).map(e => e[0]);
  const REGION_COLORS = ['#4f8ef7', '#34d399', '#fbbf24', '#FF7043', '#a78bfa', '#22d3ee', '#f472b6', '#94a3b8'];
  const regionColor = name => REGION_COLORS[Math.max(0, regions.indexOf(name)) % REGION_COLORS.length];

  // ── Filters ──
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:0 0 16px';
  const inputCss = 'background:var(--surface2);color:var(--text);border:1px solid var(--border);border-radius:6px;padding:7px 10px;font-size:0.85rem';
  const monthOpts = sel => months.map(m => `<option value="${m}"${m === sel ? ' selected' : ''}>${monthLabel(m)}</option>`).join('');
  bar.innerHTML = `
    <label class="luxury-hero-label">Agent<br><input id="nl-agent" type="search" placeholder="Search name or email…" style="${inputCss};width:240px"></label>
    <label class="luxury-hero-label">From<br><select id="nl-from" style="${inputCss}">${monthOpts(state.from)}</select></label>
    <label class="luxury-hero-label">To<br><select id="nl-to" style="${inputCss}">${monthOpts(state.to)}</select></label>
    ${(hasRegion || blastsOnly) ? `<label class="luxury-hero-label">Region<br><select id="nl-region" style="${inputCss}"><option value="">All regions</option>${regions.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join('')}</select></label>` : ''}
    <span id="nl-note" style="font-size:0.72rem;color:var(--text-muted);padding-bottom:8px"></span>
    <button id="nl-pdf" class="btn-icon" style="margin-left:auto;padding:7px 14px" title="Opens a print view — choose “Save as PDF”">⬇ Download PDF</button>
    <span id="nl-pdf-err" style="font-size:0.72rem;color:var(--red);padding-bottom:8px"></span>`;
  el.appendChild(bar);
  let snapshot = null; // what the tab is showing right now; the PDF prints this
  let scoped = [], cmpWrap = null;
  // Month comparison defaults: latest month in the data vs the one before it.
  const cmp = { a: months[Math.max(0, months.length - 2)], b: months[months.length - 1] };

  // Month A vs Month B, for whatever the agent + region filters currently select.
  function drawCompare() {
    const agg = m => {
      if (regionBlind()) return { t: { sends: regionBlasts(m), agents: null, delivered: null, open_rate: null, click_rate: null, ctor: null }, ag: new Map(), rg: new Map() };
      const t = { sends: 0, tracked: 0, delivered: 0, opens: 0, clicks: 0 }, ag = new Map(), rg = new Map();
      scoped.forEach(r => {
        if (r.send_month !== m) return;
        const n = r.num_email_blasts_sent || 0;
        t.sends += n; t.tracked += r.num_sends_with_tracking || 0; t.delivered += r.emails_delivered || 0;
        t.opens += r.unique_opens || 0; t.clicks += r.unique_clicks || 0;
        const a = ag.get(r.agent_id) || { name: r.agent_full_name, email: r.agent_email, sends: 0 };
        a.sends += n; ag.set(r.agent_id, a);
        const g = rg.get(regionOf(r)) || { sends: 0, agents: new Set() };
        g.sends += n; g.agents.add(r.agent_id); rg.set(regionOf(r), g);
      });
      t.agents = ag.size; t.open_rate = ratio(t.opens, t.delivered); t.click_rate = ratio(t.clicks, t.delivered); t.ctor = ratio(t.clicks, t.opens);
      return { t, ag, rg };
    };
    const A = agg(cmp.a), B = agg(cmp.b);
    const la = monthLabel(cmp.a), lb = monthLabel(cmp.b);
    const col = d => d > 0 ? '#34d399' : d < 0 ? 'var(--red)' : 'var(--text-muted)';
    const dCount = (a, b) => { if (a == null || b == null) return '—'; const d = b - a; return `<span style="color:${col(d)}">${d > 0 ? '+' : ''}${int(d)}${a ? ` (${d > 0 ? '+' : ''}${(d / a * 100).toFixed(0)}%)` : ''}</span>`; };
    const dRate = (a, b, dec = 1) => { if (a == null || b == null) return '—'; const d = (b - a) * 100; return `<span style="color:${col(d)}">${d > 0 ? '+' : ''}${d.toFixed(dec)} pts</span>`; };

    const kpis = [
      ['Email Blasts Sent', 'sends', int, dCount], ['Sending Agents', 'agents', int, dCount], ['Emails Delivered', 'delivered', int, dCount],
      ['Open Rate', 'open_rate', v => pct(v), dRate], ['Click Rate', 'click_rate', v => pct(v, 2), (a, b) => dRate(a, b, 2)],
      ['Click-to-Open', 'ctor', v => pct(v), dRate],
    ];
    const th = 'style="text-align:right;white-space:nowrap"';
    const kpiTable = `<div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Metric</th><th ${th}>${la}</th><th ${th}>${lb}</th><th ${th}>Change</th></tr></thead><tbody>${
      kpis.map(([h, k, f, d]) => `<tr><td>${h}</td><td style="text-align:right">${f(A.t[k])}</td><td style="text-align:right">${f(B.t[k])}</td><td style="text-align:right">${d(A.t[k], B.t[k])}</td></tr>`).join('')}</tbody></table></div>`;

    // Agents: who started, stopped, or kept sending between the two months
    const ids = new Set([...A.ag.keys(), ...B.ag.keys()]);
    const agentRows = [...ids].map(id => {
      const x = A.ag.get(id), y = B.ag.get(id);
      const a = x ? x.sends : 0, b = y ? y.sends : 0;
      return { name: (y || x).name, email: (y || x).email, a, b, delta: b - a, abs: Math.abs(b - a),
        status: !a ? `Only in ${lb}` : !b ? `Only in ${la}` : 'Sent both' };
    });
    const nNew = agentRows.filter(r => !r.a).length;
    const nStop = agentRows.filter(r => !r.b).length;
    const nBoth = agentRows.length - nNew - nStop;
    const blind = regionBlind();

    let regionTable = '', regionRows = [];
    if (blastsOnly) {
      // Blasts only, all agents (the stopgap export has no agent detail).
      const tot = m => { const o = new Map(); RB.forEach(r => { if (r.send_month === m && (!state.region || r.region === state.region)) o.set(r.region, (o.get(r.region) || 0) + r.blasts); }); return o; };
      const ra = tot(cmp.a), rb = tot(cmp.b);
      regionRows = [...new Set([...ra.keys(), ...rb.keys()])].map(g => ({ region: g, sa: ra.get(g) || 0, sb: rb.get(g) || 0 }))
        .sort((p, q) => (q.sa + q.sb) - (p.sa + p.sb));
      regionTable = `<div class="subsection-title" style="margin-top:18px;font-size:0.85rem">By region <span style="font-weight:400;color:var(--text-muted);font-size:0.75rem">· all agents; blasts only</span></div><div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Region</th>
        <th ${th}>Blasts ${la}</th><th ${th}>Blasts ${lb}</th><th ${th}>Change</th></tr></thead><tbody>${
        regionRows.map(r => `<tr><td>${esc(r.region)}</td><td style="text-align:right">${int(r.sa)}</td><td style="text-align:right">${int(r.sb)}</td><td style="text-align:right">${dCount(r.sa, r.sb)}</td></tr>`).join('')}</tbody></table></div>`;
    } else if (hasRegion) {
      regionRows = [...new Set([...A.rg.keys(), ...B.rg.keys()])].map(g => {
        const x = A.rg.get(g), y = B.rg.get(g);
        return { region: g, sa: x ? x.sends : 0, sb: y ? y.sends : 0, aa: x ? x.agents.size : 0, ab: y ? y.agents.size : 0 };
      }).sort((p, q) => (q.sa + q.sb) - (p.sa + p.sb));
      regionTable = `<div class="subsection-title" style="margin-top:18px;font-size:0.85rem">By region</div><div style="overflow-x:auto"><table class="data-table"><thead><tr><th>Region</th>
        <th ${th}>Blasts ${la}</th><th ${th}>Blasts ${lb}</th><th ${th}>Change</th><th ${th}>Agents ${la}</th><th ${th}>Agents ${lb}</th><th ${th}>Change</th></tr></thead><tbody>${
        regionRows.map(r => `<tr><td>${esc(r.region)}</td><td style="text-align:right">${int(r.sa)}</td><td style="text-align:right">${int(r.sb)}</td><td style="text-align:right">${dCount(r.sa, r.sb)}</td>
          <td style="text-align:right">${int(r.aa)}</td><td style="text-align:right">${int(r.ab)}</td><td style="text-align:right">${dCount(r.aa, r.ab)}</td></tr>`).join('')}</tbody></table></div>`;
    }

    const monthOpts = sel => months.map(m => `<option value="${m}"${m === sel ? ' selected' : ''}>${monthLabel(m)}</option>`).join('');
    cmpWrap.innerHTML = `<div class="subsection-title" style="margin-top:28px">Month Comparison <span style="font-weight:400;color:var(--text-muted);font-size:0.75rem">· follows the agent${(hasRegion || blastsOnly) ? ' and region' : ''} filters, not the From/To range</span></div>
      <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin:0 0 12px">
        <label class="luxury-hero-label">Compare<br><select id="nl-cmp-a" style="${inputCss}">${monthOpts(cmp.a)}</select></label>
        <label class="luxury-hero-label">against<br><select id="nl-cmp-b" style="${inputCss}">${monthOpts(cmp.b)}</select></label>
        <span style="font-size:0.75rem;color:var(--text-muted);padding-bottom:8px">${esc(lb)} vs ${esc(la)}${blind ? ' · agents and rates are not available by region until the agent-level refresh' : ` · ${int(nBoth)} agents sent in both, ${int(nNew)} only in ${esc(lb)}, ${int(nStop)} only in ${esc(la)}`}</span>
      </div>${kpiTable}${regionTable}<div id="nl-cmp-agents"></div>`;
    if (!blind) cmpWrap.querySelector('#nl-cmp-agents').appendChild(sortableTable(`Agent Changes (${la} → ${lb})`, agentRows, [
      { k: 'name', h: 'Agent', f: esc }, { k: 'email', h: 'Email', f: esc },
      { k: 'a', h: `Blasts ${la}`, f: int, n: 1 }, { k: 'b', h: `Blasts ${lb}`, f: int, n: 1 },
      { k: 'delta', h: 'Change', f: (v, r) => dCount(r.a, r.b), n: 1 }, { k: 'status', h: 'Status', f: esc },
    ], 'abs', 15, 'sorted by biggest change; click a header to re-sort'));
    cmpWrap.querySelector('#nl-cmp-a').onchange = e => { cmp.a = e.target.value; drawCompare(); };
    cmpWrap.querySelector('#nl-cmp-b').onchange = e => { cmp.b = e.target.value; drawCompare(); };

    if (snapshot) snapshot.compare = {
      a: cmp.a, b: cmp.b, ta: A.t, tb: B.t, regions: regionRows, nBoth, nNew, nStop, agentsUnavailable: blind,
      movers: agentRows.sort((p, q) => q.abs - p.abs).slice(0, 15),
    };
  }

  const body = document.createElement('div');
  el.appendChild(body);

  const matchAgent = (name, email) => {
    const q = state.agent.trim().toLowerCase();
    return !q || (name || '').toLowerCase().includes(q) || (email || '').toLowerCase().includes(q);
  };

  function draw() {
    ['nl-sends-chart', 'nl-rates-chart', 'nl-region-chart', 'nl-region-time-chart'].forEach(destroyChart);

    // Agent + region filters only (no month range): feeds the month comparison,
    // which has its own two month pickers.
    scoped = D.newsletter_metrics.filter(r => matchAgent(r.agent_full_name, r.agent_email) &&
      (!state.region || blastsOnly || regionOf(r) === state.region));
    const blind = regionBlind();
    // Blasts-only data can't say which agents sent a region, so no agent rows then.
    const rows = blind ? [] : scoped.filter(r => r.send_month >= state.from && r.send_month <= state.to);
    // Agent summary: rolled up from the same agent-month rows, so it follows both
    // filters. Over the full range it matches the all-time summary query, whose
    // exact first/last send timestamps we reuse; for a narrower range the data
    // only has month granularity, so First/Last Sent show the month.
    const fullRange = state.from === months[0] && state.to === months[months.length - 1];
    // Exact timestamps are all-regions; a region filter falls back to months.
    const exact = fullRange && !state.region;
    const exactDates = new Map(D.agent_summary.map(r => [r.agent_id, r]));
    const sumByAgent = new Map();
    rows.forEach(r => {
      const a = sumByAgent.get(r.agent_id) || { agent_full_name: r.agent_full_name, agent_email: r.agent_email,
        total_email_blasts_sent: 0, _months: new Set(), num_sends_with_tracking: 0, emails_delivered: 0,
        unique_opens: 0, unique_clicks: 0, first_sent_at: r.send_month, last_sent_at: r.send_month };
      // Distinct months: with regions an agent can have several rows in one month.
      a.total_email_blasts_sent += r.num_email_blasts_sent || 0; a._months.add(r.send_month);
      a.num_sends_with_tracking += r.num_sends_with_tracking || 0; a.emails_delivered += r.emails_delivered || 0;
      a.unique_opens += r.unique_opens || 0; a.unique_clicks += r.unique_clicks || 0;
      if (r.send_month < a.first_sent_at) a.first_sent_at = r.send_month;
      if (r.send_month > a.last_sent_at) a.last_sent_at = r.send_month;
      sumByAgent.set(r.agent_id, a);
    });
    const summary = [...sumByAgent.entries()].map(([id, a]) => ({ ...a, active_months: a._months.size,
      avg_blasts_per_active_month: a.total_email_blasts_sent / a._months.size,
      avg_recipients_per_send: ratio(a.emails_delivered, a.num_sends_with_tracking),
      open_rate: ratio(a.unique_opens, a.emails_delivered), click_rate: ratio(a.unique_clicks, a.emails_delivered),
      click_to_open_rate: ratio(a.unique_clicks, a.unique_opens),
      first_sent_at: exact && exactDates.get(id) ? exactDates.get(id).first_sent_at : a.first_sent_at,
      last_sent_at: exact && exactDates.get(id) ? exactDates.get(id).last_sent_at : a.last_sent_at,
      _exact: exact && !!exactDates.get(id) }));
    const rangeLabel = state.from === state.to ? monthLabel(state.from) : `${monthLabel(state.from)} – ${monthLabel(state.to)}`;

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
    if (blind) {
      // Only blasts are known for a region: no agents, delivery or rates.
      RB.forEach(r => {
        if (r.region !== state.region || r.send_month < state.from || r.send_month > state.to) return;
        const m = byMonth.get(r.send_month) || { sends: 0, delivered: null, opens: null, clicks: null, agentIds: new Set() };
        m.sends += r.blasts; byMonth.set(r.send_month, m);
      });
      tot.sends = [...byMonth.values()].reduce((t, m) => t + m.sends, 0);
      tot.tracked = null; tot.delivered = null; tot.opens = null; tot.clicks = null; tot.agents = null;
    }
    const mKeys = [...byMonth.keys()].sort();

    // Per-agent roll-up over the selected range (feeds the PDF's agent table).
    const byAgent = new Map();
    rows.forEach(r => {
      const a = byAgent.get(r.agent_id) || { name: r.agent_full_name, email: r.agent_email, sends: 0, months: new Set(), tracked: 0, delivered: 0, opens: 0, clicks: 0 };
      a.sends += r.num_email_blasts_sent || 0; a.months.add(r.send_month); a.tracked += r.num_sends_with_tracking || 0;
      a.delivered += r.emails_delivered || 0; a.opens += r.unique_opens || 0; a.clicks += r.unique_clicks || 0;
      byAgent.set(r.agent_id, a);
    });
    byMonth.forEach(m => { m.agents = blind ? null : m.agentIds.size; });

    // Region roll-ups. "Sending agents" is distinct agents per region, so an
    // agent who sent both Snohomish and Seattle counts once in each.
    const byRegion = new Map(), byMonthRegion = new Map(), byAgentRegion = new Map();
    rows.forEach(r => {
      const k = regionOf(r);
      const g = byRegion.get(k) || { region: k, sends: 0, tracked: 0, delivered: 0, opens: 0, clicks: 0, agentIds: new Set() };
      g.sends += r.num_email_blasts_sent || 0; g.tracked += r.num_sends_with_tracking || 0;
      g.delivered += r.emails_delivered || 0; g.opens += r.unique_opens || 0; g.clicks += r.unique_clicks || 0;
      g.agentIds.add(r.agent_id); byRegion.set(k, g);
      const mr = byMonthRegion.get(r.send_month) || new Map();
      mr.set(k, (mr.get(k) || 0) + (r.num_email_blasts_sent || 0)); byMonthRegion.set(r.send_month, mr);
      const ak = r.agent_id + '|' + k;
      const ar = byAgentRegion.get(ak) || { region: k, agent_full_name: r.agent_full_name, agent_email: r.agent_email, sends: 0, tracked: 0, delivered: 0, opens: 0, clicks: 0 };
      ar.sends += r.num_email_blasts_sent || 0; ar.tracked += r.num_sends_with_tracking || 0;
      ar.delivered += r.emails_delivered || 0; ar.opens += r.unique_opens || 0; ar.clicks += r.unique_clicks || 0;
      byAgentRegion.set(ak, ar);
    });
    if (blastsOnly) {
      // Rows carry no region here, so drop the all-"No Region" roll-up built above.
      byRegion.clear(); byMonthRegion.clear(); byAgentRegion.clear();
      RB.forEach(r => {
        if (r.send_month < state.from || r.send_month > state.to || (state.region && r.region !== state.region)) return;
        const g = byRegion.get(r.region) || { region: r.region, sends: 0, tracked: 0, delivered: 0, opens: 0, clicks: 0, agentIds: new Set() };
        g.sends += r.blasts; byRegion.set(r.region, g);
        const mr = byMonthRegion.get(r.send_month) || new Map();
        mr.set(r.region, (mr.get(r.region) || 0) + r.blasts); byMonthRegion.set(r.send_month, mr);
      });
    }
    const withRates = g => ({ ...g, open_rate: ratio(g.opens, g.delivered), click_rate: ratio(g.clicks, g.delivered), ctor: ratio(g.clicks, g.opens) });
    const regionRows = [...byRegion.values()].map(g => withRates({ ...g, agents: g.agentIds.size })).sort((a, b) => b.sends - a.sends);
    const agentRegionRows = [...byAgentRegion.values()].map(withRates);

    snapshot = {
      generatedAt: D.generatedAt, from: state.from, to: state.to, agentQuery: state.agent.trim(),
      regionQuery: state.region, agentsUnavailable: blind, regions: (hasRegion || blastsOnly) ? regionRows : [], regionsBlastsOnly: blastsOnly,
      tot, mKeys, byMonth, agents: [...byAgent.values()].map(a => ({ ...a, months: a.months.size })).sort((a, b) => b.sends - a.sends),
    };

    body.innerHTML = '';

    // Hero stats
    const hero = document.createElement('div');
    hero.className = 'luxury-hero';
    hero.innerHTML = [
      { label: 'Email Blasts Sent', value: int(tot.sends), sub: blind ? 'selected region' : `${int(tot.tracked)} with tracking` },
      { label: 'Sending Agents', value: int(tot.agents), sub: blind ? 'needs agent-level refresh' : 'distinct agents' },
      { label: 'Emails Delivered', value: int(tot.delivered), sub: 'tracked sends' },
      { label: 'Open Rate', value: pct(ratio(tot.opens, tot.delivered)), sub: 'inflated by Apple MPP' },
      { label: 'Click Rate', value: pct(ratio(tot.clicks, tot.delivered), 2), sub: 'clicks / delivered' },
      { label: 'Click-to-Open', value: pct(ratio(tot.clicks, tot.opens)), sub: 'clicks / opens' },
    ].map(s => `<div class="luxury-hero-stat"><div class="luxury-hero-label">${s.label}</div>
      <div class="luxury-hero-value">${s.value}</div><div class="luxury-hero-sub">${s.sub}</div></div>`).join('');
    body.appendChild(hero);

    const note = document.createElement('div');
    note.style.cssText = 'font-size:0.75rem;color:var(--text-muted);margin:-4px 0 4px';
    note.textContent = blind ? `Showing blasts for ${state.region} only${state.agent.trim() ? ' (the Agent search does not apply to region data)' : ''}. Agents, delivery and open/click rates by region need the agent-level data refresh.` : 'Opens and clicks come from email-tracking events matched to each send (~81% of sends have tracking), so rates cover tracked sends only.';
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

    cmpWrap = document.createElement('div');
    body.appendChild(cmpWrap);
    drawCompare();

    // By Region: answers "how many agents sent a Snohomish blast vs a Seattle one?"
    if (hasRegion || blastsOnly) {
      const rt = document.createElement('div');
      rt.className = 'subsection-title';
      rt.style.marginTop = '28px';
      rt.innerHTML = 'By Region <span style="font-weight:400;color:var(--text-muted);font-size:0.75rem">· region is read from the email template title; an agent who sent several regions counts once in each</span>';
      body.appendChild(rt);

      const rrow = document.createElement('div');
      rrow.className = 'luxury-chart-row';
      rrow.append(mkCard('Email Blasts Sent by Region', 'nl-region-chart'), mkCard('Email Blasts Sent Over Time by Region', 'nl-region-time-chart'));
      body.appendChild(rrow);

      const visRegions = regionRows.map(g => g.region);
      chartRegistry['nl-region-chart'] = new Chart(document.getElementById('nl-region-chart').getContext('2d'), {
        type: 'bar',
        data: { labels: visRegions, datasets: [{ label: 'Email Blasts Sent', data: regionRows.map(g => g.sends), backgroundColor: visRegions.map(g => regionColor(g) + 'cc'), borderRadius: 3, borderWidth: 0 }] },
        options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: tt },
          scales: { x: { ...scale, beginAtZero: true }, y: { ...scale, grid: { display: false } } } },
      });
      chartRegistry['nl-region-time-chart'] = new Chart(document.getElementById('nl-region-time-chart').getContext('2d'), {
        type: 'bar',
        data: { labels, datasets: visRegions.map(g => ({ label: g, data: mKeys.map(k => (byMonthRegion.get(k) || new Map()).get(g) || 0), backgroundColor: regionColor(g) + 'cc', borderWidth: 0 })) },
        options: { responsive: true, maintainAspectRatio: false, animation: false, interaction: { mode: 'index', intersect: false },
          plugins: { legend: { labels: { color: tickColor, boxWidth: 10, font: { size: 10 } } }, tooltip: tt },
          scales: { x: { ...scale, stacked: true, grid: { display: false } }, y: { ...scale, stacked: true, beginAtZero: true } } },
      });

      if (blastsOnly) {
        const blastTotal = regionRows.reduce((t, g) => t + g.sends, 0);
        const n = document.createElement('div');
        n.style.cssText = 'font-size:0.75rem;color:var(--text-muted);margin:0 0 4px';
        n.textContent = 'Blasts by region only, for all agents' + (state.agent.trim() ? ' (the Agent search does not apply here)' : '') + '. Agent counts and open/click rates per region need the agent-level data refresh.';
        body.appendChild(n);
        body.appendChild(sortableTable('Region Summary', regionRows.map(g => ({ region: g.region, sends: g.sends, share: blastTotal ? g.sends / blastTotal : null })), [
          { k: 'region', h: 'Region', f: esc }, { k: 'sends', h: 'Blasts Sent', f: int, n: 1 }, { k: 'share', h: '% of Blasts', f: v => pct(v), n: 1 },
        ], 'sends', 20));
      } else {
      body.appendChild(sortableTable('Region Summary', regionRows, [
        { k: 'region', h: 'Region', f: esc }, { k: 'sends', h: 'Blasts Sent', f: int, n: 1 }, { k: 'agents', h: 'Sending Agents', f: int, n: 1 },
        { k: 'tracked', h: 'Tracked Sends', f: int, n: 1 }, { k: 'delivered', h: 'Delivered', f: int, n: 1 },
        { k: 'open_rate', h: 'Open Rate', f: v => pct(v), n: 1 }, { k: 'click_rate', h: 'Click Rate', f: v => pct(v, 2), n: 1 },
        { k: 'ctor', h: 'CTOR', f: v => pct(v), n: 1 },
      ], 'sends', 20));

      body.appendChild(sortableTable(`Who Sent Which Region (${fullRange ? 'All Time' : rangeLabel})`, agentRegionRows, [
        { k: 'region', h: 'Region', f: esc }, { k: 'agent_full_name', h: 'Agent', f: esc }, { k: 'agent_email', h: 'Email', f: esc },
        { k: 'sends', h: 'Blasts Sent', f: int, n: 1 }, { k: 'tracked', h: 'Tracked Sends', f: int, n: 1 }, { k: 'delivered', h: 'Delivered', f: int, n: 1 },
        { k: 'open_rate', h: 'Open Rate', f: v => pct(v), n: 1 }, { k: 'click_rate', h: 'Click Rate', f: v => pct(v, 2), n: 1 },
        { k: 'ctor', h: 'CTOR', f: v => pct(v), n: 1 },
      ], 'sends', 25));
      }
    }

    // Tables
    const t1 = sortableTable(`Agent Summary (${fullRange ? 'All Time' : rangeLabel})`, summary, [
      { k: 'agent_full_name', h: 'Agent', f: esc }, { k: 'agent_email', h: 'Email', f: esc },
      { k: 'total_email_blasts_sent', h: 'Blasts Sent', f: int, n: 1 }, { k: 'active_months', h: 'Active Months', f: int, n: 1 },
      { k: 'avg_blasts_per_active_month', h: 'Avg / Active Mo.', f: v => v == null ? '—' : v.toFixed(2), n: 1 },
      { k: 'num_sends_with_tracking', h: 'Tracked Sends', f: int, n: 1 }, { k: 'emails_delivered', h: 'Delivered', f: int, n: 1 },
      { k: 'avg_recipients_per_send', h: 'Avg Recipients', f: int, n: 1 },
      { k: 'open_rate', h: 'Open Rate', f: v => pct(v), n: 1 }, { k: 'click_rate', h: 'Click Rate', f: v => pct(v, 2), n: 1 },
      { k: 'click_to_open_rate', h: 'CTOR', f: v => pct(v), n: 1 },
      { k: 'first_sent_at', h: 'First Sent', f: (v, r) => r._exact ? dayLabel(v) : monthLabel(String(v).slice(0, 10)) },
      { k: 'last_sent_at', h: 'Last Sent', f: (v, r) => r._exact ? dayLabel(v) : monthLabel(String(v).slice(0, 10)) },
    ], 'total_email_blasts_sent', 25, fullRange ? 'All-time totals per agent.' : 'First/Last Sent are by month for a partial range.');
    if (!blind) body.appendChild(t1);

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
    if (!blind) body.appendChild(t2);

    document.getElementById('nl-note').textContent = blind ? '' : `${int(rows.length)} agent-months · ${int(summary.length)} agents`;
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
        <tbody>${page.map(r => `<tr>${cols.map(c => `<td${c.n ? ' style="text-align:right"' : ''}>${c.f(r[c.k], r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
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
  const regionSel = bar.querySelector('#nl-region');
  if (regionSel) regionSel.addEventListener('change', e => { state.region = e.target.value; draw(); });
  bar.querySelector('#nl-from').addEventListener('change', e => { state.from = e.target.value; if (state.from > state.to) { state.to = state.from; bar.querySelector('#nl-to').value = state.to; } draw(); });
  bar.querySelector('#nl-to').addEventListener('change', e => { state.to = e.target.value; if (state.to < state.from) { state.from = state.to; bar.querySelector('#nl-from').value = state.from; } draw(); });

  // Canvases must be in the document before Chart.js can size them.
  setTimeout(draw, 0);
  return el;
}
