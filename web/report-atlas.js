// PoEF visual system V1.0 for the report page: the components of the PoEF Visual Identity atlas (radial atlas,
// command center, track bars, slate tables, labelled donuts, gridded line and bar charts, wallet graph, DNA helix,
// Lorenz curve, histogram, hard-risk-gate card, coverage bars), drawn with the token's real data.
// Every block says where its numbers come from. Nothing here is a probability or a price forecast.
(function () {
  "use strict";
  const K = { bg: "#080D16", surface: "#101827", raised: "#172233", slate: "#243047", grid: "#243047", gold: "#D4B46E", green: "#35C69A", red: "#E05260", amber: "#E4AD55", blue: "#4D9DE0", violet: "#A78BFA", ink: "#EAF0F8", muted: "#9AA8BB" };
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const tip = (t) => ' data-tip="' + esc(t) + '"';
  const num = (n, d) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d == null ? 0 : d }));
  const usd = (n) => { if (n == null || isNaN(n)) return "–"; n = Number(n); const a = Math.abs(n); if (a >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B"; if (a >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M"; if (a >= 1e3) return "$" + (n / 1e3).toFixed(a >= 1e4 ? 0 : 1) + "K"; if (a >= 1) return "$" + n.toFixed(2); return n === 0 ? "$0" : "$" + n.toPrecision(4); };
  const pct = (n, d) => (n == null || isNaN(n) ? "–" : num(n, d == null ? 1 : d) + "%");
  const scoreColor = (v) => (v == null ? K.slate : v >= 70 ? K.green : v >= 40 ? K.amber : K.red);
  const nice = (lo, hi, n) => { const span = hi - lo || 1, step0 = span / (n || 5), mag = Math.pow(10, Math.floor(Math.log10(step0))), step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0); const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, t = []; for (let x = a; x <= b + step / 2; x += step) t.push(+x.toPrecision(10)); return t; };

  // ---------- atlas components ----------
  // track bars (Command center, Contract security, Manipulation, Sentinel): label, gold value, thin rounded bar on a slate track
  function track(items, opt) {
    opt = opt || {};
    return '<div class="trk">' + items.map((x) => { const v = x.value == null ? null : Math.max(0, Math.min(100, x.value)), c = x.color || scoreColor(v);
      return '<div class="trk-row"' + tip(x.tip || x.label + ": " + (x.text || (v == null ? "not measured" : v))) + '><div class="trk-top"><span>' + esc(x.label) + '</span><b>' + esc(x.text || (v == null ? "n/m" : Math.round(v))) + '</b></div><div class="trk-bar"><i style="width:' + (v == null ? 0 : v) + "%;background:" + c + '"></i></div></div>'; }).join("") + "</div>" + (opt.caption ? '<p class="a-cap">' + opt.caption + "</p>" : "");
  }
  // slate tables: gold header row on slate, rounded dark rows
  function table(head, rows, opt) {
    opt = opt || {};
    return '<div class="a-tbl-wrap"><table class="a-tbl"><thead><tr>' + head.map((h, i) => "<th" + (opt.right && opt.right.includes(i) ? ' class="r"' : "") + ">" + esc(h) + "</th>").join("") + "</tr></thead><tbody>" +
      rows.map((r) => "<tr" + (r.hi ? ' class="hi"' : "") + ">" + (r.cells || r).map((c, i) => "<td" + (opt.right && opt.right.includes(i) ? ' class="r"' : "") + ">" + c + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>";
  }
  const kpis = (list) => '<div class="kpis">' + list.map((k) => '<div class="kpi"' + (k.tip ? tip(k.tip) : "") + "><span>" + esc(k.label) + "</span><b" + (k.color ? ' style="color:' + k.color + '"' : "") + ">" + k.value + "</b></div>").join("") + "</div>";
  // gridded line chart (matplotlib-dark look of the atlas): series [{name,color,values}], x labels
  function lines(labels, series, opt) {
    opt = opt || {}; const W = 640, H = opt.h || 300, L = 78, R = 16, T = 16, B = 34, all = series.flatMap((s) => s.values.filter((v) => v != null));
    if (!all.length || labels.length < 2) return "";
    const ticks = nice(opt.min != null ? opt.min : Math.min(...all), opt.max != null ? opt.max : Math.max(...all), 5), lo = ticks[0], hi = ticks[ticks.length - 1];
    const X = (i) => L + (i * (W - L - R)) / (labels.length - 1), Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
    const every = Math.max(1, Math.ceil(labels.length / 8));
    let g = '<rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '" fill="none" stroke="' + K.grid + '"/>';
    ticks.forEach((t) => { g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" stroke="' + K.grid + '" stroke-width=".7"/><text x="' + (L - 8) + '" y="' + (Y(t) + 4).toFixed(1) + '" text-anchor="end" class="ax">' + esc((opt.fy || num)(t)) + "</text>"; });
    labels.forEach((l, i) => { if (opt.allLabels ? !l : i % every && i !== labels.length - 1) return; g += '<line x1="' + X(i).toFixed(1) + '" x2="' + X(i).toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + K.grid + '" stroke-width=".7"/><text x="' + X(i).toFixed(1) + '" y="' + (H - B + 18) + '" text-anchor="' + (i === labels.length - 1 ? "end" : i === 0 ? "start" : "middle") + '" class="ax">' + esc(l) + "</text>"; });
    series.forEach((s) => { const d = s.values.map((v, i) => (v == null ? null : X(i).toFixed(1) + " " + Y(v).toFixed(1))).filter(Boolean); g += '<path d="M' + d.join(" L") + '" fill="none" stroke="' + s.color + '" stroke-width="2.4" stroke-linejoin="round"/>'; });
    // hover columns
    labels.forEach((l, i) => { const w = (W - L - R) / labels.length; g += '<rect class="mark" x="' + (X(i) - w / 2).toFixed(1) + '" y="' + T + '" width="' + w.toFixed(1) + '" height="' + (H - T - B) + '" fill="transparent"' + tip(l + ": " + series.map((s) => s.name + " " + (s.values[i] == null ? "–" : (opt.fv || opt.fy || num)(s.values[i]))).join(" · ")) + "/>"; });
    const legend = series.length > 1 ? '<g transform="translate(' + (L + 12) + "," + (T + 10) + ')"><rect width="' + (Math.max(...series.map((s) => s.name.length)) * 7.2 + 40) + '" height="' + (series.length * 18 + 8) + '" fill="' + K.surface + '" stroke="' + K.muted + '" stroke-width=".6" rx="3"/>' + series.map((s, i) => '<line x1="8" x2="26" y1="' + (14 + i * 18) + '" y2="' + (14 + i * 18) + '" stroke="' + s.color + '" stroke-width="3"/><text x="32" y="' + (18 + i * 18) + '" class="lg">' + esc(s.name) + "</text>").join("") + "</g>" : "";
    return '<div class="a-panel"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opt.title || "chart") + '">' + g + legend + "</svg>" + (opt.caption ? '<p class="a-cap">' + opt.caption + "</p>" : "") + "</div>";
  }
  // gridded vertical bars, grouped: groups [{label, values:[..]}], series [{name,color}]
  function bars(groups, series, opt) {
    opt = opt || {}; const W = 640, H = opt.h || 300, L = 56, R = 16, T = 16, B = 40, vals = groups.flatMap((g) => g.values.filter((v) => v != null));
    if (!vals.length) return "";
    const ticks = nice(Math.min(0, ...vals), Math.max(...vals), 5), lo = ticks[0], hi = ticks[ticks.length - 1], Y = (v) => T + (1 - (v - lo) / (hi - lo || 1)) * (H - T - B);
    const gw = (W - L - R) / groups.length, bw = Math.min(70, (gw * 0.7) / series.length);
    let g = '<rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '" fill="none" stroke="' + K.grid + '"/>';
    ticks.forEach((t) => { g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(t).toFixed(1) + '" y2="' + Y(t).toFixed(1) + '" stroke="' + K.grid + '" stroke-width=".7"/><text x="' + (L - 8) + '" y="' + (Y(t) + 4).toFixed(1) + '" text-anchor="end" class="ax">' + esc((opt.fy || num)(t)) + "</text>"; });
    groups.forEach((gr, i) => { const cx = L + gw * (i + 0.5), x0 = cx - (bw * series.length) / 2;
      gr.values.forEach((v, j) => { if (v == null) return; const y = Y(Math.max(0, v)), h = Math.abs(Y(v) - Y(0)); g += '<rect class="mark" x="' + (x0 + j * bw).toFixed(1) + '" y="' + (v >= 0 ? y : Y(0)).toFixed(1) + '" width="' + (bw - 2).toFixed(1) + '" height="' + Math.max(1, h).toFixed(1) + '" fill="' + (gr.colors ? gr.colors[j] : series[j].color) + '"' + tip(gr.label + " · " + series[j].name + ": " + (opt.fv || opt.fy || num)(v)) + "/>"; });
      g += '<text x="' + cx.toFixed(1) + '" y="' + (H - B + 20) + '" text-anchor="middle" class="ax">' + esc(gr.label) + "</text>"; });
    const legend = series.length > 1 ? '<g transform="translate(' + (W - R - 12 - (Math.max(...series.map((s) => s.name.length)) * 7.2 + 40)) + "," + (T + 10) + ')"><rect width="' + (Math.max(...series.map((s) => s.name.length)) * 7.2 + 40) + '" height="' + (series.length * 18 + 8) + '" fill="' + K.surface + '" stroke="' + K.muted + '" stroke-width=".6" rx="3"/>' + series.map((s, i) => '<rect x="8" y="' + (8 + i * 18) + '" width="16" height="10" fill="' + s.color + '"/><text x="32" y="' + (18 + i * 18) + '" class="lg">' + esc(s.name) + "</text>").join("") + "</g>" : "";
    return '<div class="a-panel"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opt.title || "chart") + '">' + g + legend + "</svg>" + (opt.caption ? '<p class="a-cap">' + opt.caption + "</p>" : "") + "</div>";
  }
  // labelled donut (Wallet forensics, Manipulation): labels sit outside the ring
  function donut(segs, opt) {
    opt = opt || {}; const W = 520, H = 320, cx = 260, cy = 160, r = 92, sw = 44, tot = segs.reduce((a, s) => a + Math.max(0, s.value), 0) || 1; let a0 = -Math.PI / 2, g = "";
    segs.forEach((s) => { const v = Math.max(0, s.value); if (!v) return; const a1 = a0 + (v / tot) * Math.PI * 2, large = a1 - a0 > Math.PI ? 1 : 0, p = (a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
      const [x0, y0] = p(a0), [x1, y1] = p(a1 - 0.0001), mid = (a0 + a1) / 2, lx = cx + (r + 48) * Math.cos(mid), ly = cy + (r + 40) * Math.sin(mid);
      g += '<path class="mark" d="M' + x0.toFixed(1) + " " + y0.toFixed(1) + " A" + r + " " + r + " 0 " + large + " 1 " + x1.toFixed(1) + " " + y1.toFixed(1) + '" fill="none" stroke="' + s.color + '" stroke-width="' + sw + '"' + tip(s.label + ": " + s.text) + "/>";
      if (v / tot > 0.03) g += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="' + (Math.cos(mid) > 0.2 ? "start" : Math.cos(mid) < -0.2 ? "end" : "middle") + '" class="dl">' + esc(s.label + " " + s.text) + "</text>"; a0 = a1; });
    return '<div class="a-panel"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opt.title || "donut") + '">' + g + (opt.center ? '<text x="' + cx + '" y="' + (cy + 6) + '" text-anchor="middle" class="dc">' + esc(opt.center) + "</text>" : "") + "</svg>" + (opt.caption ? '<p class="a-cap">' + opt.caption + "</p>" : "") + "</div>";
  }
  // wallet graph (Wallet forensics): TOKEN in the middle, the largest holders around it, coloured by kind
  function graph(nodes, opt) {
    opt = opt || {}; const W = 420, H = 300, cx = 210, cy = 150, R = 112, n = nodes.length; let lines = "", dots = "";
    nodes.forEach((nd, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n, x = cx + R * Math.cos(a), y = cy + R * Math.sin(a), rad = 18 + Math.min(14, Math.sqrt(nd.pct || 0) * 5);
      lines += '<line x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="' + K.muted + '" stroke-width="1"/>';
      dots += '<g class="mark"' + tip(nd.tip || nd.label) + '><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + rad.toFixed(1) + '" fill="' + nd.color + '"/><text x="' + x.toFixed(1) + '" y="' + (y - 2).toFixed(1) + '" text-anchor="middle" class="gn">' + esc(nd.label) + '</text><text x="' + x.toFixed(1) + '" y="' + (y + 10).toFixed(1) + '" text-anchor="middle" class="gs">' + esc(pct(nd.pct)) + "</text></g>"; });
    return '<div class="a-panel graph"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="wallet graph">' + lines + '<rect x="' + (cx - 44) + '" y="' + (cy - 17) + '" width="88" height="34" rx="6" fill="' + K.surface + '" stroke="' + K.slate + '"/><text x="' + cx + '" y="' + (cy + 5) + '" text-anchor="middle" class="gt">' + esc(opt.center || "TOKEN") + "</text>" + dots + "</svg>" + (opt.caption ? '<p class="a-cap">' + opt.caption + "</p>" : "") + "</div>";
  }
  // DNA helix (Token digital DNA): each rung is one dimension, gold for verified, blue for observed
  function helix(n) {
    let g = ""; const H = 28 + n * 22;
    for (let i = 0; i < n; i++) { const y = 18 + i * 22, w = Math.abs(Math.sin(i * 0.62)) * 46 + 8, c = i % 2 ? K.blue : K.gold;
      g += '<line x1="' + (60 - w) + '" x2="' + (60 + w) + '" y1="' + y + '" y2="' + y + '" stroke="' + c + '" stroke-width="1.6"/><circle cx="' + (60 - w) + '" cy="' + y + '" r="3.2" fill="' + K.gold + '"/><circle cx="' + (60 + w) + '" cy="' + y + '" r="3.2" fill="' + K.blue + '"/>'; }
    return '<svg class="helix" viewBox="0 0 120 ' + H + '" aria-hidden="true">' + g + "</svg>";
  }
  // radial atlas (cover): POEF at the centre, the dimensions this report measures around it
  function atlas(dims) {
    const W = 420, c = 210; let g = "";
    [70, 100, 130, 160, 190].forEach((r) => { g += '<circle cx="' + c + '" cy="' + c + '" r="' + r + '" fill="none" stroke="' + K.slate + '" stroke-width=".8"/>'; });
    dims.forEach((d, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / dims.length, x = c + 160 * Math.cos(a), y = c + 160 * Math.sin(a);
      g += '<line x1="' + (c + 46 * Math.cos(a)).toFixed(1) + '" y1="' + (c + 30 * Math.sin(a)).toFixed(1) + '" x2="' + (c + 140 * Math.cos(a)).toFixed(1) + '" y2="' + (c + 140 * Math.sin(a)).toFixed(1) + '" stroke="' + (d.on ? K.gold : K.slate) + '" stroke-width="1"/>' +
        '<g' + tip(d.label + ": " + (d.on ? d.text || "measured in this report" : "not measured")) + '><rect x="' + (x - 42).toFixed(1) + '" y="' + (y - 11).toFixed(1) + '" width="84" height="22" rx="5" fill="' + K.surface + '"/><text x="' + x.toFixed(1) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="middle" class="at' + (d.on ? "" : " off") + '">' + esc(d.label.toUpperCase()) + "</text></g>"; });
    g += '<rect x="' + (c - 58) + '" y="' + (c - 30) + '" width="116" height="60" rx="8" fill="' + K.raised + '"/><text x="' + c + '" y="' + (c + 11) + '" text-anchor="middle" class="ac">POEF</text>';
    return '<svg class="atlas" viewBox="0 0 ' + W + " " + W + '" role="img" aria-label="PoEF intelligence dimensions">' + g + "</svg>";
  }
  function lorenz(pts) {
    const lab = [0, 25, 50, 75, 100];
    return lines(lab.map(String), [{ name: "Equality", color: "#B8C2D3", values: lab }, { name: "Lorenz (largest wallets)", color: K.gold, values: lab.map((x) => { const p = x / 100; let best = pts[0]; for (const q of pts) if (Math.abs(q[0] - p) < Math.abs(best[0] - p)) best = q; return Math.round(best[1] * 1000) / 10; }) }], { min: 0, max: 100, title: "Lorenz curve", fv: (v) => v + "%", h: 280 });
  }
  function hist(values, opt) { // values: daily returns in %
    opt = opt || {}; const edges = [-Infinity, -50, -25, -10, 0, 10, 25, 50, 100, Infinity], names = ["< −50%", "−50…−25", "−25…−10", "−10…0", "0…+10", "+10…+25", "+25…+50", "+50…+100", "> +100%"];
    const counts = names.map((_, i) => values.filter((v) => v >= edges[i] && v < edges[i + 1]).length);
    return bars(names.map((n, i) => ({ label: n, values: [counts[i]] })), [{ name: "days", color: K.violet }], { title: "Daily returns", fy: (v) => num(v), caption: opt.caption, h: 280 });
  }
  const gateCard = (state, lines) => '<div class="gatecard ' + state.toLowerCase() + '"><b>HARD RISK GATE</b><div class="gs-state">' + esc(state) + "</div>" + lines.map((l) => "<p>" + esc(l) + "</p>").join("") + "</div>";

  window.POEF_ATLAS = { K, track, table, kpis, lines, bars, donut, graph, helix, atlas, lorenz, hist, gateCard, scoreColor, usd, pct, num, esc };
})();
