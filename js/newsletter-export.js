// Newsletter Blasts tab → printable PDF.
// Same approach as js/zip-report-export.js: build a self-contained light-theme
// document and hand it to the browser's print dialog ("Save as PDF"). No library
// — the dashboard has no build step, and the tables stay selectable text.
// Charts are drawn as inline SVG (vector) so they print crisply on white paper.
//
// Input is the snapshot the tab is currently showing, so the PDF honours the
// agent / month filters:
//   { generatedAt, from, to, agentQuery, regionQuery, regions, tot, mKeys, byMonth, agents }

const NX_MARK = typeof AR_PDF_MARK === 'string' ? AR_PDF_MARK : '';

const NX_CSS = `
 @page { size: letter portrait; margin: .45in; }
 * { box-sizing: border-box; }
 html, body { margin:0; padding:0; }
 body { font-family: Arial, Helvetica, sans-serif; color:#1a1a1a; font-size:9px;
   -webkit-print-color-adjust: exact; print-color-adjust: exact; }
 h1 { font-size:21px; font-weight:400; text-align:right; margin:0; letter-spacing:-.5px; }
 h2 { color:#007bff; font-size:10px; margin:16px 0 5px; text-transform:uppercase; letter-spacing:.045em; }
 .sub { font-size:11px; font-weight:bold; text-align:right; }
 .meta { font-size:8.5px; color:#444; text-align:right; margin-top:2px; }
 .topbar { display:flex; align-items:center; justify-content:space-between;
   border-bottom:1px solid #d5d5d5; padding-bottom:6px; }
 .brand { display:flex; align-items:center; gap:8px; }
 .brand svg { height:30px; width:auto; display:block; }
 .brand-words { display:flex; flex-direction:column; line-height:1; }
 .brand-market { font-size:15px; font-weight:300; color:#111; }
 .brand-research { font-size:15px; font-weight:300; color:#007bff; }
 .brand-sub { font-size:5.5px; letter-spacing:.14em; text-transform:uppercase; color:#555; margin-top:3px; font-family:Georgia,serif; }
 .hero { display:flex; gap:5px; margin-top:11px; }
 .tile { flex:1; min-width:0; border:.5px solid #c4c4c4; border-top:2px solid #007bff;
   padding:5px 4px; text-align:center; background:#fafbfc; }
 .tile .k { font-size:6.4px; text-transform:uppercase; letter-spacing:.05em; color:#555; line-height:1.25; }
 .tile .v { font-size:14px; font-weight:bold; margin-top:2px; letter-spacing:-.3px; }
 .tile .s { font-size:6.4px; color:#777; margin-top:1px; }
 .charts { display:flex; gap:10px; }
 .chart { flex:1; min-width:0; border:.5px solid #d5d5d5; padding:6px 6px 2px; }
 .chart .t { font-size:7.4px; font-weight:bold; text-transform:uppercase; letter-spacing:.05em; color:#33475b; margin-bottom:2px; }
 .chart svg { width:100%; height:auto; display:block; }
 table { border-collapse:collapse; width:100%; font-size:8px; }
 th, td { border:.5px solid #c4c4c4; padding:2.5px 5px; text-align:right; }
 thead th { background:#f2f6fa; font-weight:bold; font-size:7.6px; color:#33475b; }
 td.lab, th.lab { text-align:left; }
 tr.alt td { background:#f7f8f9; }
 tr { break-inside:avoid; }
 thead { display:table-header-group; }
 .note { font-size:7.2px; color:#555; line-height:1.45; margin-top:10px; border-top:.5px solid #d5d5d5; padding-top:6px; }
`;

const nxEsc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const nxInt = v => v == null ? '&mdash;' : Math.round(v).toLocaleString('en-US');
const nxPct = (v, d = 1) => v == null ? '&mdash;' : `${(v * 100).toFixed(d)}%`;
const nxRatio = (n, d) => d ? n / d : null;
const nxMonth = m => new Date(m + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

// ── Charts (inline SVG) ──────────────────────────────────────────────────────

const NX_W = 340, NX_H = 150, NX_PAD = { l: 30, r: 8, t: 8, b: 22 };

function nxNiceMax(v) {
  if (!(v > 0)) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  return [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= v);
}

// Shared frame: gridlines, y labels, sparse x labels. Returns scale helpers.
function nxFrame(labels, yMax, yFmt) {
  const iw = NX_W - NX_PAD.l - NX_PAD.r, ih = NX_H - NX_PAD.t - NX_PAD.b;
  const X = i => NX_PAD.l + (labels.length === 1 ? iw / 2 : (i + 0.5) * iw / labels.length);
  const Y = v => NX_PAD.t + ih - (v / yMax) * ih;
  let g = '';
  for (let k = 0; k <= 4; k++) {
    const v = yMax * k / 4, y = Y(v);
    g += `<line x1="${NX_PAD.l}" x2="${NX_W - NX_PAD.r}" y1="${y}" y2="${y}" stroke="#e3e6ea" stroke-width=".5"/>` +
         `<text x="${NX_PAD.l - 4}" y="${y + 2.5}" font-size="7" fill="#666" text-anchor="end">${yFmt(v)}</text>`;
  }
  const every = Math.max(1, Math.ceil(labels.length / 7));
  labels.forEach((l, i) => {
    if (i % every === 0) g += `<text x="${X(i)}" y="${NX_H - 8}" font-size="6.5" fill="#666" text-anchor="middle">${nxEsc(l)}</text>`;
  });
  return { X, Y, iw, g };
}

function nxBarChart(labels, values) {
  if (!labels.length) return '<div style="font-size:8px;color:#777;padding:30px 0;text-align:center">No sends in range</div>';
  const yMax = nxNiceMax(Math.max(...values));
  const f = nxFrame(labels, yMax, v => nxInt(v));
  const bw = Math.max(1.5, f.iw / labels.length * 0.7);
  const bars = values.map((v, i) =>
    `<rect x="${f.X(i) - bw / 2}" y="${f.Y(v)}" width="${bw}" height="${Math.max(0, f.Y(0) - f.Y(v))}" fill="#007bff"/>`).join('');
  return `<svg viewBox="0 0 ${NX_W} ${NX_H}">${f.g}${bars}</svg>`;
}

function nxLineChart(labels, series) {
  const all = series.flatMap(s => s.values).filter(v => v != null);
  if (!labels.length || !all.length) return '<div style="font-size:8px;color:#777;padding:30px 0;text-align:center">No tracked sends in range</div>';
  const yMax = nxNiceMax(Math.max(...all));
  const f = nxFrame(labels, yMax, v => `${+(v * 100).toFixed(0)}%`);
  const lines = series.map(s => {
    let d = '', pen = false;
    s.values.forEach((v, i) => {
      if (v == null) { pen = false; return; }
      d += `${pen ? 'L' : 'M'}${f.X(i).toFixed(1)},${f.Y(v).toFixed(1)}`; pen = true;
    });
    return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="1.4" stroke-linejoin="round"/>`;
  }).join('');
  const legend = series.map((s, i) =>
    `<rect x="${NX_PAD.l + i * 88}" y="0" width="7" height="3" fill="${s.color}"/>` +
    `<text x="${NX_PAD.l + i * 88 + 10}" y="4" font-size="6.5" fill="#444">${s.name}</text>`).join('');
  return `<svg viewBox="0 -4 ${NX_W} ${NX_H + 4}">${f.g}${lines}${legend}</svg>`;
}

// ── Document ─────────────────────────────────────────────────────────────────

function nxDocument(s) {
  const { tot, mKeys, byMonth } = s;
  const labels = mKeys.map(nxMonth);
  const range = s.from === s.to ? nxMonth(s.from) : `${nxMonth(s.from)} &ndash; ${nxMonth(s.to)}`;
  const filt = [range, s.agentQuery ? `Agent filter: &ldquo;${nxEsc(s.agentQuery)}&rdquo;` : 'All agents',
    ...(s.regionQuery ? [`Region: ${nxEsc(s.regionQuery)}`] : [])].join(' &middot; ');

  // Region table (only when the data carries regions). The stopgap export is
  // blasts only (s.regionsBlastsOnly), so agent counts and rates are left out.
  const bo = !!s.regionsBlastsOnly;
  const regTotal = (s.regions || []).reduce((t, g) => t + g.sends, 0);
  const regionRows = (s.regions || []).map((g, i) => bo
    ? `<tr class="${i % 2 ? 'alt' : ''}"><td class="lab">${nxEsc(g.region)}</td><td>${nxInt(g.sends)}</td><td>${nxPct(regTotal ? g.sends / regTotal : null)}</td></tr>`
    : `<tr class="${i % 2 ? 'alt' : ''}">
    <td class="lab">${nxEsc(g.region)}</td><td>${nxInt(g.sends)}</td><td>${nxInt(g.agents)}</td><td>${nxInt(g.tracked)}</td>
    <td>${nxInt(g.delivered)}</td><td>${nxPct(g.open_rate)}</td><td>${nxPct(g.click_rate, 2)}</td><td>${nxPct(g.ctor)}</td></tr>`).join('');
  const regionSection = regionRows ? `<h2>By region</h2>
${bo ? `<table><thead><tr><th class="lab">Region</th><th>Blasts</th><th>% of blasts</th></tr></thead><tbody>${regionRows}</tbody></table>
<div class="note" style="margin-top:6px">Region is read from the email template title. Blasts by region for all agents; agent counts and rates per region are not included in this export.</div>`
: `<table><thead><tr><th class="lab">Region</th><th>Blasts</th><th>Sending agents</th><th>Tracked sends</th>
  <th>Delivered</th><th>Open rate</th><th>Click rate</th><th>CTOR</th></tr></thead><tbody>${regionRows}</tbody></table>
<div class="note" style="margin-top:6px">Region is read from the email template title. An agent who sent several regions counts once in each, so Sending agents can add up to more than the total.</div>`}` : '';

  const tiles = [
    ['Email Blasts Sent', nxInt(tot.sends), `${nxInt(tot.tracked)} with tracking`],
    ['Sending Agents', nxInt(tot.agents), 'distinct agents'],
    ['Emails Delivered', nxInt(tot.delivered), 'tracked sends'],
    ['Open Rate', nxPct(nxRatio(tot.opens, tot.delivered)), 'inflated by Apple MPP'],
    ['Click Rate', nxPct(nxRatio(tot.clicks, tot.delivered), 2), 'clicks / delivered'],
    ['Click-to-Open', nxPct(nxRatio(tot.clicks, tot.opens)), 'clicks / opens'],
  ].map(([k, v, sub]) => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`).join('');

  const rate = fn => mKeys.map(k => fn(byMonth.get(k)));
  const bars = nxBarChart(labels, mKeys.map(k => byMonth.get(k).sends));
  const lines = nxLineChart(labels, [
    { name: 'Open Rate', color: '#00875a', values: rate(m => nxRatio(m.opens, m.delivered)) },
    { name: 'Click Rate', color: '#e0a100', values: rate(m => nxRatio(m.clicks, m.delivered)) },
    { name: 'Click-to-Open', color: '#e8590c', values: rate(m => nxRatio(m.clicks, m.opens)) },
  ]);

  const agentRows = s.agents.slice(0, 25).map((a, i) => `<tr class="${i % 2 ? 'alt' : ''}">
    <td class="lab">${nxEsc(a.name)}</td><td class="lab">${nxEsc(a.email)}</td>
    <td>${nxInt(a.sends)}</td><td>${nxInt(a.months)}</td><td>${nxInt(a.tracked)}</td><td>${nxInt(a.delivered)}</td>
    <td>${nxPct(nxRatio(a.opens, a.delivered))}</td><td>${nxPct(nxRatio(a.clicks, a.delivered), 2)}</td>
    <td>${nxPct(nxRatio(a.clicks, a.opens))}</td></tr>`).join('');

  const monthRows = [...mKeys].reverse().map((k, i) => {
    const m = byMonth.get(k);
    return `<tr class="${i % 2 ? 'alt' : ''}"><td class="lab">${nxMonth(k)}</td><td>${nxInt(m.sends)}</td><td>${nxInt(m.agents)}</td>
      <td>${nxInt(m.delivered)}</td><td>${nxPct(nxRatio(m.opens, m.delivered))}</td>
      <td>${nxPct(nxRatio(m.clicks, m.delivered), 2)}</td><td>${nxPct(nxRatio(m.clicks, m.opens))}</td></tr>`;
  }).join('');

  // Month comparison (month A vs month B for the current agent/region filters)
  let compareSection = '';
  if (s.compare) {
    const c = s.compare, la = nxMonth(c.a), lb = nxMonth(c.b);
    const dc = (a, b) => { if (a == null || b == null) return '&mdash;'; const d = b - a; return `${d > 0 ? '+' : ''}${nxInt(d)}${a ? ` (${d > 0 ? '+' : ''}${(d / a * 100).toFixed(0)}%)` : ''}`; };
    const dr = (a, b, dec = 1) => (a == null || b == null) ? '&mdash;' : `${b - a > 0 ? '+' : ''}${((b - a) * 100).toFixed(dec)} pts`;
    const kp = [['Email blasts sent', 'sends', nxInt, dc], ['Sending agents', 'agents', nxInt, dc], ['Emails delivered', 'delivered', nxInt, dc],
      ['Open rate', 'open_rate', v => nxPct(v), dr], ['Click rate', 'click_rate', v => nxPct(v, 2), (a, b) => dr(a, b, 2)],
      ['Click-to-open', 'ctor', v => nxPct(v), dr]];
    const kRows = kp.map(([h, k, f, d], i) => `<tr class="${i % 2 ? 'alt' : ''}"><td class="lab">${h}</td><td>${f(c.ta[k])}</td><td>${f(c.tb[k])}</td><td>${d(c.ta[k], c.tb[k])}</td></tr>`).join('');
    const hasAg = (c.regions || []).some(r => r.aa != null);
    const rRows = (c.regions || []).map((r, i) => `<tr class="${i % 2 ? 'alt' : ''}"><td class="lab">${nxEsc(r.region)}</td><td>${nxInt(r.sa)}</td><td>${nxInt(r.sb)}</td><td>${dc(r.sa, r.sb)}</td>${
      hasAg ? `<td>${nxInt(r.aa)}</td><td>${nxInt(r.ab)}</td><td>${dc(r.aa, r.ab)}</td>` : ''}</tr>`).join('');
    const mRows = c.movers.map((r, i) => `<tr class="${i % 2 ? 'alt' : ''}"><td class="lab">${nxEsc(r.name)}</td><td class="lab">${nxEsc(r.status)}</td>
      <td>${nxInt(r.a)}</td><td>${nxInt(r.b)}</td><td>${dc(r.a, r.b)}</td></tr>`).join('');
    compareSection = `<h2>Month comparison: ${lb} vs ${la}</h2>
<table><thead><tr><th class="lab">Metric</th><th>${la}</th><th>${lb}</th><th>Change</th></tr></thead><tbody>${kRows}</tbody></table>
<div class="note" style="margin:6px 0 10px">${c.agentsUnavailable ? 'Agents and rates are not available by region in this export, so only blasts are shown. ' : `${nxInt(c.nBoth)} agents sent in both months, ${nxInt(c.nNew)} only in ${lb}, ${nxInt(c.nStop)} only in ${la}. `}Follows the agent and region filters.</div>
${rRows ? `<table><thead><tr><th class="lab">Region</th><th>Blasts ${la}</th><th>Blasts ${lb}</th><th>Change</th>${hasAg ? `<th>Agents ${la}</th><th>Agents ${lb}</th><th>Change</th>` : ''}</tr></thead><tbody>${rRows}</tbody></table>` : ''}
${mRows ? `<h2>Biggest agent changes</h2><table><thead><tr><th class="lab">Agent</th><th class="lab">Status</th><th>${la}</th><th>${lb}</th><th>Change</th></tr></thead><tbody>${mRows}</tbody></table>` : ''}`;
  }

  const shown = Math.min(25, s.agents.length);
  return `<!doctype html><html><head><meta charset="utf-8">
<title>Newsletter Blasts - ${range.replace(/&ndash;/g, "to")}</title><style>${NX_CSS}</style></head><body>
<div class="topbar">
  <div class="brand">${NX_MARK}
    <div class="brand-words"><span class="brand-market">Market</span>
      <span class="brand-research">Research</span>
      <span class="brand-sub">Compass International Holdings</span></div></div>
  <div><h1>Newsletter Blasts</h1>
    <div class="sub">Monthly Newsletter Email NW</div>
    <div class="meta">${filt} &middot; Data as of ${nxEsc(s.generatedAt)}</div></div>
</div>
<div class="hero">${tiles}</div>

<h2>Trends</h2>
<div class="charts">
  <div class="chart"><div class="t">Email blasts sent per month</div>${bars}</div>
  <div class="chart"><div class="t">Open, click &amp; click-to-open rate</div>${lines}</div>
</div>

${regionSection}

${compareSection}

${s.agentsUnavailable ? '' : `<h2>Top agents by blasts sent${s.agents.length > shown ? ` (top ${shown} of ${nxInt(s.agents.length)})` : ''}</h2>
<table><thead><tr><th class="lab">Agent</th><th class="lab">Email</th><th>Blasts</th><th>Active months</th>
  <th>Tracked sends</th><th>Delivered</th><th>Open rate</th><th>Click rate</th><th>CTOR</th></tr></thead>
  <tbody>${agentRows || '<tr><td class="lab" colspan="9">No sends in range</td></tr>'}</tbody></table>
`}

<h2>Month by month</h2>
<table><thead><tr><th class="lab">Month</th><th>Blasts</th><th>Agents</th><th>Delivered</th>
  <th>Open rate</th><th>Click rate</th><th>CTOR</th></tr></thead>
  <tbody>${monthRows || '<tr><td class="lab" colspan="7">No sends in range</td></tr>'}</tbody></table>

<div class="note">Source: Marketing Center sends of the &ldquo;Monthly Newsletter Email NW&rdquo; template and its agent copies
(main.silver_marketing_orders.order_history), matched to email-tracking events (main.silver_notification.email_tracking).
Only about 81% of sends have tracking, so open and click rates cover tracked sends only. Open rates are inflated by Apple Mail
Privacy Protection. Open rate = unique opens / delivered; click rate = unique clicks / delivered; CTOR = unique clicks / unique opens.
Agent table reflects the selected month range and agent filter.</div>
</body></html>`;
}

// Opens the print view. Returns false if the popup was blocked so the caller can
// surface that rather than failing silently.
function newsletterPdf(snapshot) {
  const w = window.open('', '_blank', 'width=900,height=1100');
  if (!w) return false;
  w.document.open();
  w.document.write(nxDocument(snapshot));
  w.document.close();
  const go = () => setTimeout(() => { w.focus(); w.print(); }, 350);
  if (w.document.readyState === 'complete') go();
  else w.addEventListener('load', go);
  return true;
}
