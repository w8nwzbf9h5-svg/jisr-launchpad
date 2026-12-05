// PoEF Intelligence layer for the report page (MCIR 1.0): scorecard (MCIS), hard risk gates, plain-language answers,
// token digital DNA, executable exit, quantitative risk, fairness index (PFI), market regime, what is not published,
// and the evidence appendix. Everything here is computed from the parts the report already read; nothing is invented.
// Scores and weights are provisional engineering defaults (constitution, article 10), not validated predictions.
(function () {
  "use strict";
  const VERSION = { report: "MCIR 1.0", scoring: "MCIS 0.1 (provisional weights)", fairness: "PFI 0.1 (equal weights, research)", rules: "rule set 0.1" };
  const WEIGHTS = [["security", "Contract security", 20], ["liquidity", "Liquidity and exit quality", 15], ["ownership", "Ownership fairness", 15], ["developer", "Developer history", 10], ["trading", "Trading authenticity", 10], ["quant", "Quantitative risk quality", 10], ["community", "Community quality", 5], ["narrative", "Narrative quality", 5], ["smart", "Smart money quality", 5], ["regime", "Market regime", 5]];
  const clamp = (x) => Math.max(0, Math.min(100, Math.round(x)));

  // ---------- mathematics (constitution, article 09) ----------
  function quant(daily) {
    const px = (daily || []).map((d) => d[1]).filter((x) => x > 0);
    if (px.length < 3) return null;
    const r = []; for (let i = 1; i < px.length; i++) r.push(Math.log(px[i] / px[i - 1]));
    const n = r.length, mean = r.reduce((a, b) => a + b, 0) / n;
    const sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
    const dd = Math.sqrt(r.reduce((a, b) => a + Math.min(b, 0) ** 2, 0) / n);
    let peak = px[0], mdd = 0; for (const p of px) { peak = Math.max(peak, p); mdd = Math.max(mdd, 1 - p / peak); }
    const losses = r.map((x) => 1 - Math.exp(x)).sort((a, b) => a - b); // simple-return losses, ascending
    const qi = Math.min(losses.length - 1, Math.floor(0.95 * losses.length));
    const var95 = losses[qi], tail = losses.slice(qi), es95 = tail.reduce((a, b) => a + b, 0) / tail.length;
    return { n, days: px.length, mean, sd, ann_vol: sd * Math.sqrt(365), downside: dd, mdd, var95, es95, sharpe: sd > 0 ? mean / sd : null, sortino: dd > 0 ? mean / dd : null, worst_day: losses[losses.length - 1], reliable: n >= 30 };
  }
  function concentration(rows) {
    const s = (rows || []).filter((r) => r.kind === "wallet").map((r) => r.pct).filter((x) => x > 0);
    if (s.length < 5) return null;
    const tot = s.reduce((a, b) => a + b, 0), sh = s.map((x) => x / tot);
    const hhi = sh.reduce((a, b) => a + b * b, 0);
    const asc = s.slice().sort((a, b) => a - b), n = asc.length, mean = tot / n; let g = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) g += Math.abs(asc[i] - asc[j]);
    const gini = g / (2 * n * n * mean);
    let cum = 0; const lorenz = [[0, 0]].concat(asc.map((x, i) => { cum += x; return [(i + 1) / n, cum / tot]; }));
    return { eligible: n, hhi, gini, lorenz, share_of_supply: tot };
  }
  function regimeOf(core, pumps) {
    const d = (core.market && core.market.history && core.market.history.daily) || [], h = core.market && core.market.history;
    if (d.length < 8) return { label: "Unknown", why: "fewer than 8 days of prices" };
    const last = d[d.length - 1][1], wk = d[d.length - 8][1], r7 = last / wk - 1, fromAth = h && h.ath_price ? last / h.ath_price - 1 : null;
    const pm = pumps && pumps.main, recent = pm && Date.now() - Date.parse(pm.peak) < 3 * 86400000;
    if (recent && pm.peak_price && last < pm.peak_price * 0.8) return { label: "Distribution", score: 35, why: "a pump peaked in the last 3 days and the price is more than 20% below that peak" };
    if (recent) return { label: "Euphoria", score: 30, why: "a pump of +" + pm.gain_pct + "% peaked in the last 3 days and the price is still near it" };
    if (fromAth != null && fromAth < -0.9) return { label: "Collapse", score: 15, why: "the price is more than 90% below its high" };
    if (r7 > 0.5) return { label: "Expansion", score: 55, why: "up " + Math.round(r7 * 100) + "% in 7 days" };
    if (r7 < -0.3) return { label: "Decline", score: 30, why: "down " + Math.round(-r7 * 100) + "% in 7 days" };
    return { label: "Range", score: 60, why: "within ±30% over 7 days" };
  }

  // ---------- the composite (MCIS), with what is not measured left out, never filled in ----------
  function scorecard(R) {
    const c = R.core || {}, d = c.diligence || {}, f = (c.contract && c.contract.findings) || [];
    const s = {};
    s.security = f.length ? clamp(100 - 50 * f.filter((x) => x.severity === "fail").length - 15 * f.filter((x) => x.severity === "caution").length) : null;
    const ex = d.executable_exit && d.executable_exit.quotes && d.executable_exit.quotes.find((q) => q.position_usd === 10000);
    s.liquidity = ex && ex.route ? clamp(100 - ex.loss_pct * 4) : d.exit ? clamp(100 - d.exit.sell_10k_impact_pct * 4) : null;
    const top10 = c.holders && c.holders.people_top10_pct, conc = concentration(c.holders && c.holders.rows);
    s.ownership = top10 != null ? clamp(100 - top10 * 1.5 - (conc ? conc.gini * 30 : 0)) : null;
    const cr = R.creator && R.creator.creator;
    s.developer = cr && cr.available ? clamp(0.5 * Math.min(100, (cr.graduated_pct || 0) * 3) + 0.5 * (cr.lived_checked ? (cr.lived_over_a_day / cr.lived_checked) * 100 : 0)) : null;
    const t = R.trading && R.trading.trading;
    s.trading = t && t.available && t.real_volume_pct != null ? clamp(t.real_volume_pct) : null;
    const q = quant(c.market && c.market.history && c.market.history.daily);
    s.quant = q ? clamp(50 * (1 - q.mdd) + 50 * (1 - Math.min(1, q.sd * 4))) : null;
    s.community = null; s.narrative = null; // not measured: no licensed social data source yet
    const pn = R.pnl && R.pnl.pnl;
    s.smart = pn && pn.available ? clamp((pn.smart_money || []).length * 15 + (pn.in_profit + pn.in_loss ? (pn.in_profit / (pn.in_profit + pn.in_loss)) * 40 : 0)) : null;
    const rg = regimeOf(c, R.pumps && R.pumps.pumps); s.regime = rg.score != null ? rg.score : null;
    let wsum = 0, tot = 0; const rows = WEIGHTS.map(([k, label, w]) => { const v = s[k]; if (v != null) { wsum += w; tot += w * v; } return { key: k, label, weight: w, value: v }; });
    const measuredW = wsum, confidence = clamp(measuredW); // share of the weight actually measured
    const parts = ["core", "creator", "trading", "wallets", "pumps", "pumpers", "pnl", "liquidity"], got = parts.filter((p) => R[p]).length;
    return { rows, mcis: wsum ? Math.round(tot / wsum) : null, data_confidence: clamp(0.6 * confidence + 0.4 * (got / parts.length) * 100), measured_weight: measuredW, regime: rg, quant: q, conc };
  }

  // ---------- hard risk gates (article 11): evidence-based; a high score never overrides them ----------
  function gates(R) {
    const c = R.core || {}, d = c.diligence || {}, f = (c.contract && c.contract.findings) || [], G = [];
    const byId = (id) => f.find((x) => x.id === id);
    const fromFinding = (id, label, absentClear) => { const x = byId(id); if (x) return G.push({ label, state: x.severity === "fail" ? "CRITICAL" : x.severity === "caution" ? "CAUTION" : x.severity === "info" ? "UNKNOWN" : "CLEAR", evidence: x.title }); G.push({ label, state: f.length ? absentClear ? "CLEAR" : "UNKNOWN" : "UNKNOWN", evidence: f.length ? (absentClear ? "not present in the token's program extensions" : "not reported") : "the contract was not read" }); };
    fromFinding("supply.mint", "Mint authority", false); fromFinding("control.freeze", "Freeze authority", false);
    fromFinding("control.delegate", "Permanent delegate", true); fromFinding("trading.pause", "Transfer pause", true); fromFinding("trading.fee", "Transfer fee", true);
    const ee = d.executable_exit, q1 = ee && ee.quotes && ee.quotes[0];
    G.push({ label: "Sellability (route)", state: !ee ? "UNKNOWN" : q1 && q1.route ? "CLEAR" : "CRITICAL", evidence: !ee ? "no routing quote was read" : q1 && q1.route ? "Jupiter quoted a sale of $1,000 into USDC across " + q1.hops + " hop(s); a quote is not a guarantee" : "no route to sell $1,000 was found" });
    const lq = R.liquidity && R.liquidity.liquidity;
    G.push({ label: "Liquidity withdrawal", state: !lq || !lq.available ? "UNKNOWN" : lq.by_creator && lq.removed ? "CRITICAL" : lq.removed_usd > 0.5 * (lq.added_usd || 0) && lq.removed_usd > 10000 ? "CAUTION" : "CLEAR", evidence: !lq || !lq.available ? "liquidity history not read" : lq.events ? lq.removed + " withdrawal(s), " + lq.by_creator + " by the creator" : "no withdrawal found in the main pool" });
    const dev = d.dev_sold_pct;
    G.push({ label: "Developer selling", state: dev == null ? "UNKNOWN" : dev >= 90 ? "CAUTION" : "CLEAR", evidence: dev == null ? "the creator's launch buy was not found" : "the creator sold " + dev + "% of what it bought at launch" });
    G.push({ label: "Critical data", state: c.holders && c.holders.rows && c.market && c.market.available ? "CLEAR" : "UNKNOWN", evidence: c.holders && c.holders.rows ? "holders and market data read" : "holders or market data could not be read" });
    const order = { CRITICAL: 0, BLOCKED: 0, UNKNOWN: 1, CAUTION: 2, CLEAR: 3 }, worst = G.reduce((a, g) => (order[g.state] < order[a] ? g.state : a), "CLEAR");
    return { list: G, overall: G.some((g) => g.state === "CRITICAL") ? "CRITICAL" : G.some((g) => g.state === "UNKNOWN") && worst !== "CAUTION" ? "UNKNOWN" : worst };
  }

  window.POEF_INTEL = { VERSION, WEIGHTS, quant, concentration, regimeOf, scorecard, gates };
})();
