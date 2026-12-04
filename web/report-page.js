// PoEF paid report page: pick a token and a tier, pay in USDC (QR code, wallet app link, or Phantom on this
// computer), wait for the payment to be read from the chain, then read and show the report part by part.
(function () {
  "use strict";
  const API = "/poef-api/v1";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const short = (a) => (a ? a.slice(0, 4) + "…" + a.slice(-4) : "");
  const acct = (a) => '<a class="mono" href="https://solscan.io/account/' + esc(a) + '" target="_blank" rel="noopener" title="' + esc(a) + '">' + esc(short(a)) + "</a>";
  const tok = (a) => '<a class="mono" href="https://solscan.io/token/' + esc(a) + '" target="_blank" rel="noopener" title="' + esc(a) + '">' + esc(short(a)) + "</a>";
  const txl = (s) => '<a class="mono" href="https://solscan.io/tx/' + esc(s) + '" target="_blank" rel="noopener">' + esc(short(s)) + "</a>";
  const num = (n, d) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d == null ? 0 : d }));
  const usd = (n) => {
    if (n == null || isNaN(n)) return "–"; n = Number(n);
    if (Math.abs(n) >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B"; if (Math.abs(n) >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M"; if (Math.abs(n) >= 1e4) return "$" + (n / 1e3).toFixed(1) + "K";
    if (n === 0) return "$0";
    if (Math.abs(n) >= 1) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
    return "$" + n.toPrecision(3);
  };
  const pct = (n) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "%");
  const date = (s) => (s ? new Date(s).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "–");
  const stat = (v, label) => '<div class="stat"><b>' + v + "</b><span>" + esc(label) + "</span></div>";
  // ---------- charts: small SVG charts; hovering or tapping a mark shows its value ----------
  // PoEF identity colours (visual identity guide): gold = brand, green = positive, red = critical, amber = warning, blue = scientific, violet = predictive
  const C = { gold: "#D4B46E", green: "#35C69A", red: "#E05260", amber: "#E4AD55", blue: "#4D9DE0", gray: "#4A5568", violet: "#A78BFA" };
  const tip = (t) => ' data-tip="' + esc(t) + '"';
  function hbars(items, opt) { // items: [{label, value, color, tip}]
    opt = opt || {}; const max = Math.max(1e-9, ...items.map((x) => Math.abs(x.value))), row = 30, W = 900, lab = opt.labelWidth || 210, H = items.length * row + 8;
    const zero = opt.signed ? lab + (W - lab) / 2 : lab, span = opt.signed ? (W - lab) / 2 - 70 : W - lab - 90;
    return '<div class="chart"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(opt.title || "bar chart") + '">' + items.map((x, i) => {
      const y = i * row + 4, w = Math.max(2, (Math.abs(x.value) / max) * span), x0 = x.value < 0 ? zero - w : zero;
      return '<g class="mark"' + tip(x.tip || x.label + ": " + x.text) + '><text x="' + (lab - 10) + '" y="' + (y + 18) + '" text-anchor="end" class="cl">' + esc(x.label) + '</text><rect x="' + x0.toFixed(1) + '" y="' + y + '" width="' + w.toFixed(1) + '" height="20" rx="4" fill="' + (x.color || C.gold) + '"/><text x="' + (x.value < 0 ? x0 - 8 : x0 + w + 8).toFixed(1) + '" y="' + (y + 15) + '" text-anchor="' + (x.value < 0 ? "end" : "start") + '" class="cv">' + esc(x.text) + "</text></g>"; }).join("") +
      (opt.signed ? '<line x1="' + zero + '" x2="' + zero + '" y1="0" y2="' + H + '" stroke="#243047"/>' : "") + "</svg>" + (opt.caption ? '<div class="small muted">' + opt.caption + "</div>" : "") + "</div>";
  }
  function stack(segs, opt) { // one horizontal bar split into parts, with a legend
    opt = opt || {}; const total = segs.reduce((a, x) => a + Math.max(0, x.value), 0) || 1; let x = 0;
    const bars = segs.map((g) => { const w = (Math.max(0, g.value) / total) * 100, r = '<div class="seg"' + tip(g.label + ": " + g.text) + ' style="width:' + w.toFixed(2) + "%;background:" + g.color + '"></div>'; x += w; return r; }).join("");
    return '<div class="chart"><div class="stack" role="img" aria-label="' + esc(opt.title || "") + '">' + bars + '</div><div class="legend">' + segs.map((g) => '<span' + tip(g.label + ": " + g.text) + '><i style="background:' + g.color + '"></i>' + esc(g.label) + " <b>" + esc(g.text) + "</b></span>").join("") + "</div>" + (opt.caption ? '<div class="small muted">' + opt.caption + "</div>" : "") + "</div>";
  }
  function donut(segs, center, opt) {
    opt = opt || {}; const total = segs.reduce((a, x) => a + Math.max(0, x.value), 0) || 1, R = 70, L = 2 * Math.PI * R; let off = 0;
    const arcs = segs.map((g) => { const len = (Math.max(0, g.value) / total) * L, a = '<circle class="mark" cx="90" cy="90" r="' + R + '" fill="none" stroke="' + g.color + '" stroke-width="26" stroke-dasharray="' + len.toFixed(1) + " " + (L - len).toFixed(1) + '" stroke-dashoffset="' + (-off).toFixed(1) + '" transform="rotate(-90 90 90)"' + tip(g.label + ": " + g.text) + "/>"; off += len; return a; }).join("");
    return '<div class="chart donut"><svg viewBox="0 0 180 180" role="img" aria-label="' + esc(opt.title || "") + '">' + arcs + '<text x="90" y="88" text-anchor="middle" class="dn">' + esc(center[0]) + '</text><text x="90" y="108" text-anchor="middle" class="cl">' + esc(center[1]) + '</text></svg><div class="legend col">' + segs.map((g) => '<span' + tip(g.label + ": " + g.text) + '><i style="background:' + g.color + '"></i>' + esc(g.label) + " <b>" + esc(g.text) + "</b></span>").join("") + "</div></div>";
  }
  function lineChart(points, opt) { // points: [[label, value, volume?]]
    opt = opt || {}; if (!points || points.length < 2) return ""; const W = 900, H = 220, P = 10, vs = points.map((p) => p[1]), lo = Math.min(...vs), hi = Math.max(...vs), vmax = Math.max(1, ...points.map((p) => p[2] || 0));
    const X = (i) => P + (i * (W - 2 * P)) / (points.length - 1), Y = (v) => H - 36 - ((v - lo) / (hi - lo || 1)) * (H - 60);
    const path = points.map((p, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(p[1]).toFixed(1)).join(" ");
    const shade = (opt.bands || []).map((b) => '<rect x="' + X(b[0]).toFixed(1) + '" y="0" width="' + Math.max(4, X(b[1]) - X(b[0])).toFixed(1) + '" height="' + (H - 30) + '" fill="rgba(255,107,107,.12)"' + tip(b[2]) + "/>").join("");
    const hits = points.map((p, i) => '<g class="mark"' + tip(p[0] + ": " + (opt.fmt || String)(p[1]) + (p[2] ? " · volume " + usd(p[2]) : "")) + '><rect x="' + (X(i) - (W / points.length) / 2).toFixed(1) + '" y="0" width="' + (W / points.length).toFixed(1) + '" height="' + H + '" fill="transparent"/>' + (p[2] ? '<rect x="' + (X(i) - 2).toFixed(1) + '" y="' + (H - (p[2] / vmax) * 28).toFixed(1) + '" width="4" height="' + ((p[2] / vmax) * 28).toFixed(1) + '" fill="#243047"/>' : "") + '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="3" class="dot" fill="' + C.gold + '"/></g>').join("");
    return '<div class="chart"><svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" style="height:220px" role="img" aria-label="' + esc(opt.title || "") + '">' + shade + '<path d="' + path + '" fill="none" stroke="' + C.gold + '" stroke-width="2" vector-effect="non-scaling-stroke"/>' + hits + '</svg><div class="small muted" style="display:flex;justify-content:space-between;gap:10px"><span>' + esc(points[0][0]) + "</span><span>" + (opt.caption || "") + "</span><span>" + esc(points[points.length - 1][0]) + "</span></div></div>";
  }
  // one tooltip for every chart
  const tipBox = document.createElement("div"); tipBox.className = "tipbox"; tipBox.hidden = true; document.body.appendChild(tipBox);
  const showTip = (e) => { const t = e.target.closest("[data-tip]"); if (!t) { tipBox.hidden = true; return; } tipBox.textContent = t.getAttribute("data-tip"); tipBox.hidden = false; const x = (e.touches ? e.touches[0].clientX : e.clientX), y = (e.touches ? e.touches[0].clientY : e.clientY); tipBox.style.left = Math.min(window.innerWidth - tipBox.offsetWidth - 8, x + 14) + "px"; tipBox.style.top = (y + 16) + "px"; };
  document.addEventListener("mousemove", showTip); document.addEventListener("touchstart", showTip, { passive: true });
  document.addEventListener("scroll", () => { tipBox.hidden = true; }, { passive: true });
  const isMint = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
  const onPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  // the launch offer on the unlimited pass: 25% off for the first 100 passes, read from the order service
  function showPromo() { api("/orders/promo").then((r) => { if (r.status !== 200 || !r.body.active) return; const p = r.body;
    document.querySelectorAll("button.unl").forEach((b) => { b.innerHTML = "Unlimited 30-day pass · <s>$" + p.list_usd.toLocaleString("en-US") + "</s> $" + p.price_usd.toLocaleString("en-US"); b.classList.add("hot"); });
    document.querySelectorAll(".promo-note").forEach((n) => { n.hidden = false; n.innerHTML = "<b>Launch offer:</b> " + p.off_pct + "% off unlimited reports for the first " + p.cap + " passes. " + p.left + " left."; }); }); }
  // ---------- sign in with a Solana wallet: one signed message, no transaction, no fee ----------
  const SESS_KEY = "poef.session";
  const getSess = () => { try { const s = JSON.parse(localStorage.getItem(SESS_KEY) || "null"); return s && Date.parse(s.expires_at) > Date.now() ? s : null; } catch (e) { return null; } };
  const setSess = (s) => { try { if (s) localStorage.setItem(SESS_KEY, JSON.stringify(s)); else localStorage.removeItem(SESS_KEY); } catch (e) { /* this tab only */ } };
  const provider = () => (window.phantom && window.phantom.solana) || window.solflare || (window.backpack && window.backpack.solana) || window.solana || null;
  async function connectWallet() {
    const p = provider();
    if (!p) { if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) { location.href = "https://phantom.app/ul/browse/" + encodeURIComponent(location.href) + "?ref=" + encodeURIComponent(location.origin); return null; }
      throw new Error("No Solana wallet was found in this browser. Install Phantom, Solflare or Backpack, then try again."); }
    const res = await p.connect(); const wallet = ((res && res.publicKey) || p.publicKey).toString();
    const n = await api("/auth/nonce?wallet=" + encodeURIComponent(wallet)); if (n.status !== 200) throw new Error(n.body.detail || "The sign-in could not start.");
    const signed = await p.signMessage(new TextEncoder().encode(n.body.message), "utf8"); const sig = signed.signature || signed;
    const v = await api("/auth/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, message: n.body.message, signature: btoa(String.fromCharCode(...new Uint8Array(sig))) }) });
    if (v.status !== 200) throw new Error(v.body.detail || "The signature was not accepted.");
    setSess({ token: v.body.session, wallet: v.body.wallet, expires_at: v.body.expires_at }); drawWalletBar(); return v.body;
  }
  async function signOut() { const s = getSess(); if (s) await api("/auth/logout", { method: "POST" }).catch(() => {}); setSess(null); drawWalletBar(); }
  function drawWalletBar() {
    const bar = $("wbar"); if (!bar) return; const s = getSess();
    bar.innerHTML = s ? '<span class="wdot"></span><span>Signed in as <b class="mono">' + esc(short(s.wallet)) + '</b></span><button type="button" class="btn ghost sm" id="wOut">Sign out</button>'
      : '<span class="muted small">Your wallet is your account: the free daily report and your passes belong to it. Signing costs nothing.</span><button type="button" class="btn sm" id="wIn">Connect wallet</button>';
    const i = $("wIn"), o = $("wOut");
    if (i) i.addEventListener("click", async () => { i.disabled = true; try { await connectWallet(); const ca = $("ca") && $("ca").value.trim(); if (ca && $("trialbox")) trialOffer(ca); } catch (e) { bar.insertAdjacentHTML("beforeend", '<p class="err small" style="flex-basis:100%">' + esc(e.message || "The wallet did not sign.") + "</p>"); } i.disabled = false; });
    if (o) o.addEventListener("click", signOut);
  }
  async function api(path, init) {
    init = Object.assign({}, init || {}); const s = getSess(); if (s) init.headers = Object.assign({}, init.headers || {}, { "x-poef-session": s.token });
    const r = await fetch(API + path, init); let j = null; try { j = await r.json(); } catch (e) { /* none */ }
    if (r.status === 401 && j && j.error === "sign_in" && s) setSess(null); // the session ended (signed in on a third device, or expired)
    return { status: r.status, body: j || {} };
  }
  const params = new URLSearchParams(location.search);
  // the owner's preview: the key is read from the page address's #fragment, which is never sent to a server
  const PREVIEW = (location.hash.match(/preview=([^&]+)/) || [])[1] || "";

  // ---------- step 1: token and tier ----------
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const ca = $("ca").value.trim(), out = $("pick");
    if (!isMint(ca)) { out.innerHTML = '<p class="err">That is not a Solana mint address.</p>'; return; }
    out.innerHTML = '<p class="loading">Reading the token…</p>';
    const r = await api("/check?chain=solana&address=" + encodeURIComponent(ca));
    if (r.status !== 200) { out.innerHTML = '<p class="err">' + esc(r.body.detail || "This token could not be read just now.") + "</p>"; return; }
    const d = r.body, tag = d.result === "fail" ? "fail" : d.result === "caution" ? "warn" : "pass";
    out.innerHTML = '<div class="panel"><div class="row"><span class="tag ' + tag + '">' + esc(d.result) + "</span><div><b>Free check: " + esc(d.checks_run) + " contract checks, " + esc(d.flags) + " raised a flag</b><small>" + esc((d.token && d.token.program) || "") + " · supply " + num(d.token && d.token.supply) + '</small></div></div>' +
      '<div id="free"><p class="loading">Reading holders, the dev, bundlers, snipers and insiders…</p></div>' +
      '<div class="tier full" style="margin-top:16px"><h3>Full investigation</h3><div class="price">$10</div><ul><li>Before you buy: what it costs to get out ($1K, $10K, $50K), the links it publishes, other tokens with the same ticker, what the first 70 buyers did</li><li>Every contract check with its evidence</li><li>The 100 largest holders, and every bundle, sniper and insider wallet</li><li>Market data and price history</li><li>The creator\'s wallet: tokens it launched, how many graduated, how many still traded after a day</li><li>Pumps: when they happened, how much money came in, whether the buyers still hold, and whether they are long-term holders or hot money</li><li>Who is making money: profit and loss of the largest holders and pump buyers, their average buy price, smart money</li><li>Liquidity added and withdrawn, and by whom</li><li>Trading: wallets that sell and buy back, bots, real volume share, average and median trade</li><li>Wallets: holders funded from one source, fresh wallets</li><li>A score out of 100, every point explained</li></ul><div id="trialbox"></div><div id="passbox"></div><button class="btn" data-tier="full">Buy the full investigation · $10</button>' +
      '<div class="passes"><b>Checking many tokens?</b><div class="actions"><button class="btn ghost sm" data-tier="pass">30-day pass · $100 for 100 reports</button><button class="btn ghost sm unl" data-tier="unlimited">Unlimited 30-day pass · $1,000</button></div><div class="promo-note" hidden></div>' +
      '<form class="passuse" id="passuse"><input id="passkey" placeholder="Have a pass? Paste its key" autocomplete="off" spellcheck="false"><button class="btn ghost sm" type="submit">Use my pass</button></form></div></div>' +
      "</div>";
    freeSummary(ca); trialOffer(ca); passOffer(ca); showPromo();
    $("passuse").addEventListener("submit", (e) => { e.preventDefault(); const k = $("passkey").value.trim(); if (k) usePass(ca, k, e.submitter || e.target.querySelector("button")); });
    out.querySelectorAll("button[data-tier]").forEach((b) => b.addEventListener("click", () => order(ca, b.dataset.tier, b)));
  });

  async function freeSummary(ca) {
    const box = $("free"), r = await api("/report?part=free&address=" + encodeURIComponent(ca));
    if (r.status !== 200 || !r.body.free) { box.innerHTML = '<p class="muted small">Holder numbers could not be read just now.</p>'; return; }
    const f = r.body.free, t = r.body.token || {};
    box.innerHTML = '<h3 style="margin:16px 0 8px">Free summary' + (t.symbol ? " · " + esc(t.symbol) : "") + '</h3><div class="stats">' + (f.holders ? stat(num(f.holders), "holders") + stat(pct(f.top10_pct), "top 10 wallets (pools left out)") : stat("–", "holders could not be read just now; try again in a minute")) +
      (f.dev ? stat(pct(f.dev.holds_pct), "the dev holds") : "") + (f.bundlers ? stat(pct(f.bundlers.hold_pct), "bundlers hold (" + f.bundlers.wallets + " wallets, took " + pct(f.bundlers.took_pct) + ")") : "") +
      (f.snipers ? stat(pct(f.snipers.hold_pct), "snipers hold (" + f.snipers.wallets + " wallets, took " + pct(f.snipers.took_pct) + ")") : "") + (f.insiders ? stat(pct(f.insiders.hold_pct), "insiders hold (" + f.insiders.wallets + " wallets from the dev)") : "") + "</div>";
  }
  // the first full report each day is free for each signed-in wallet (and connection), on the site only
  async function trialOffer(ca) {
    const box = $("trialbox"), r = await api("/orders/trial");
    if (r.status !== 200) return;
    if (r.body.available && !getSess()) {
      box.innerHTML = '<p style="margin:4px 0 10px"><b class="ok">Your first full report today is free.</b> <span class="muted small">One a day for each wallet, shown on this site only. Connect a wallet at least ' + ((r.body.rule && r.body.rule.min_age_days) || 7) + " days old with " + ((r.body.rule && r.body.rule.min_transactions) || 10) + '+ transactions; signing costs nothing.</span></p><button class="btn" style="margin-bottom:8px">Connect wallet for my free report</button>';
      box.querySelector("button").addEventListener("click", async (e) => { e.target.disabled = true; try { await connectWallet(); trialOffer(ca); } catch (err) { box.insertAdjacentHTML("beforeend", '<p class="err small">' + esc(err.message || "The wallet did not sign.") + "</p>"); e.target.disabled = false; } });
    } else if (r.body.available) {
      box.innerHTML = '<p style="margin:4px 0 10px"><b class="ok">Your first full report today is free.</b> <span class="muted small">One a day for each wallet, shown on this site only.</span></p><button class="btn" data-trial="1" style="margin-bottom:8px">Open my free full report</button>';
      box.querySelector("button").addEventListener("click", (e) => order(ca, "trial", e.target));
    } else box.innerHTML = '<p class="muted small" style="margin:4px 0 10px">Today\'s free full report for this wallet or this connection is used. The next one is free from ' + date(r.body.next_at) + ". To see the rest of the information now, the full report costs $10.</p>";
  }
  // passes: the key is kept in this browser after payment, and each use opens one report
  const PASS_KEY = "poef.pass";
  const savedPass = () => { try { return localStorage.getItem(PASS_KEY) || ""; } catch (e) { return ""; } };
  const keepPass = (k) => { try { localStorage.setItem(PASS_KEY, k); } catch (e) { /* shown to copy instead */ } };
  async function passOffer(ca) {
    const k = savedPass(); if (!k) return;
    const r = await api("/orders/" + encodeURIComponent(k)); if (r.status !== 200 || !r.body.pass || r.body.status !== "paid") return;
    const p = r.body.pass, left = p.reports == null ? "unlimited" : (p.reports - p.used) + " of " + p.reports + " left";
    if (Date.now() > Date.parse(p.expires_at) || (p.reports != null && p.used >= p.reports)) return;
    $("passbox").innerHTML = '<p style="margin:4px 0 10px"><b class="ok">Your pass is active</b> <span class="muted small">' + esc(left) + ", until " + date(p.expires_at) + '</span></p><button class="btn" style="margin-bottom:8px" type="button">Open the full report with my pass</button>';
    $("passbox").querySelector("button").addEventListener("click", (e) => usePass(ca, k, e.target));
  }
  async function usePass(ca, key, btn) {
    if (!getSess()) { try { await connectWallet(); } catch (e) { $("pick").insertAdjacentHTML("beforeend", '<p class="err">A pass is used with the wallet that bought it. ' + esc(e.message || "") + "</p>"); return; } }
    if (btn) btn.disabled = true;
    const r = await api("/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tier: "use_pass", pass: key, address: ca }) });
    if (btn) btn.disabled = false;
    if (r.status !== 201) { $("pick").insertAdjacentHTML("beforeend", '<p class="err">' + esc(r.body.detail || "The pass could not be used just now.") + "</p>"); return; }
    keepPass(key); history.replaceState(null, "", "report.html?order=" + encodeURIComponent(r.body.order)); showOrder(r.body);
  }
  async function order(address, tier, btn) {
    btn.disabled = true;
    if (tier === "pass" || tier === "unlimited") { try { sessionStorage.setItem("poef.passFor", address); } catch (e) { /* none */ } }
    const r = await api("/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, tier }) });
    btn.disabled = false;
    if (r.status !== 201) { $("pick").insertAdjacentHTML("beforeend", '<p class="err">' + esc(r.body.error === "trial_used" ? "You have used today's free full report. To see the rest of the information now, the full report costs $10." : r.body.error === "sign_in" ? "Connect a wallet first: the free report is one a day for each wallet." : (r.body.detail || "The order could not be created just now. Try again in a minute.")) + "</p>"); return; }
    history.replaceState(null, "", "report.html?order=" + encodeURIComponent(r.body.order));
    showOrder(r.body);
  }

  // ---------- step 2: payment ----------
  let polling = 0;
  function qrSvg(text) {
    if (typeof qrcode !== "function") return "";
    const q = qrcode(0, "M"); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }
  function passReady(o) {
    keepPass(o.pass.key); let ca = ""; try { ca = sessionStorage.getItem("poef.passFor") || ""; } catch (e) { /* none */ }
    $("paybox").innerHTML = '<div class="panel"><h2>Your ' + esc(o.tier_name) + " is active</h2>" +
      '<p>It opens ' + (o.pass.reports == null ? "as many full reports as you need" : o.pass.reports + " full reports") + " until " + date(o.pass.expires_at) + ". This browser remembers it. Keep the key to use it on another device:</p>" +
      '<p class="mono" style="font-size:15px">' + esc(o.pass.key) + copyBtn(o.pass.key) + '</p><p class="small muted">Anyone with this key can use your pass. Used so far: ' + o.pass.used + ".</p>" +
      '<div class="actions">' + (ca ? '<button class="btn" id="passgo" type="button">Open the full report for ' + esc(short(ca)) + "</button>" : "") + '<a class="btn ghost" href="report.html">Check another token</a></div></div>';
    if (ca) $("passgo").addEventListener("click", (e) => usePass(ca, o.pass.key, e.target));
  }
  function copyBtn(v) { return '<button class="copy noprint" type="button" data-copy="' + esc(v) + '">Copy</button>'; }
  function showOrder(o) {
    $("start").style.display = "none";
    if (o.pass && o.status === "paid") return passReady(o);
    if (o.status === "paid") { $("paybox").innerHTML = ""; return load(o); }
    $("paybox").innerHTML = '<div class="panel"><h2>Pay ' + esc(o.pay.amount) + " USDC</h2>" +
      '<p class="muted">' + esc(o.tier_name) + (o.address ? " for " + tok(o.address) : "") + ". The last digits of the amount identify your payment; send the exact amount.</p>" +
      '<div class="pay"><div class="qr" aria-label="Solana Pay QR code">' + qrSvg(o.pay.url) + "</div><div>" +
      '<dl class="kv"><dt>Amount</dt><dd><b>' + esc(o.pay.amount) + " USDC</b>" + copyBtn(o.pay.amount) + "</dd><dt>Network</dt><dd>Solana</dd><dt>To</dt><dd class=\"mono\">" + esc(o.pay.recipient) + copyBtn(o.pay.recipient) + "</dd><dt>Token</dt><dd>USDC <span class=\"mono muted\">" + esc(short(o.pay.token_mint)) + "</span></dd></dl>" +
      '<p class="small muted">Scan the code with Phantom, Solflare or any Solana Pay wallet. On a phone, open your wallet app with the button. On a computer with Phantom, pay from the browser.</p>' +
      '<div class="actions">' + (onPhone() ? '<a class="btn" href="' + esc(o.pay.url) + '">Open in wallet app</a>' : "") + '<button class="btn' + (onPhone() ? " ghost" : "") + '" id="phantom" type="button">Pay with Phantom</button><button class="btn ghost" id="copylink" type="button">Copy report link</button></div>' +
      '<div class="wait" id="waitline"><span class="dot"></span><span>Waiting for the payment on Solana…</span></div><p class="small muted" id="paynote"></p>' +
      "</div></div></div>";
    $("phantom").addEventListener("click", () => payPhantom(o));
    $("copylink").addEventListener("click", () => { navigator.clipboard.writeText(o.report_url).then(() => { $("copylink").textContent = "Link copied"; }); });
    clearInterval(polling); let n = 0;
    polling = setInterval(async () => {
      n++;
      const r = await api("/orders/" + encodeURIComponent(o.order) + (n % 4 === 0 ? "?scan=1" : ""));
      if (r.status === 200 && r.body.status === "paid") { clearInterval(polling); $("waitline").innerHTML = '<span class="ok">Payment confirmed on the chain: ' + txl(r.body.paid.signature) + "</span>"; setTimeout(() => { $("paybox").innerHTML = ""; if (r.body.pass) passReady(r.body); else load(r.body); }, 900); }
      else if (r.status === 200 && Date.now() > Date.parse(r.body.pay.look_until)) { clearInterval(polling); $("waitline").innerHTML = '<span class="err">No payment arrived within 24 hours. Start a new order; if you did pay, write to us with this link.</span>'; }
    }, 4000);
  }
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-copy]"); if (b) navigator.clipboard.writeText(b.dataset.copy).then(() => { b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1400); }); });

  async function payPhantom(o) {
    const note = $("paynote");
    const provider = (window.phantom && window.phantom.solana) || (window.solana && window.solana.isPhantom ? window.solana : null);
    if (!provider) {
      if (onPhone()) { location.href = "https://phantom.app/ul/browse/" + encodeURIComponent(location.href) + "?ref=" + encodeURIComponent(location.origin); return; }
      note.textContent = "Phantom was not found in this browser. Scan the QR code with your phone instead."; return;
    }
    const W = window.solanaWeb3; if (!W) { note.textContent = "The wallet library is still loading; try again in a moment."; return; }
    try {
      note.textContent = "Connecting to Phantom…";
      const res = await provider.connect(), payer = res.publicKey || provider.publicKey;
      const TOKEN = new W.PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), ATA = new W.PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
      const MINT = new W.PublicKey(o.pay.token_mint), TO = new W.PublicKey(o.pay.recipient), REF = new W.PublicKey(o.pay.reference);
      const ata = (owner) => W.PublicKey.findProgramAddressSync([owner.toBuffer(), TOKEN.toBuffer(), MINT.toBuffer()], ATA)[0];
      const from = ata(payer), to = ata(TO), raw = BigInt(Math.round(Number(o.pay.amount) * 1e6));
      const data = new Uint8Array(10); data[0] = 12; new DataView(data.buffer).setBigUint64(1, raw, true); data[9] = 6;
      const create = new W.TransactionInstruction({ programId: ATA, data: Uint8Array.from([1]), keys: [
        { pubkey: payer, isSigner: true, isWritable: true }, { pubkey: to, isSigner: false, isWritable: true }, { pubkey: TO, isSigner: false, isWritable: false },
        { pubkey: MINT, isSigner: false, isWritable: false }, { pubkey: W.SystemProgram.programId, isSigner: false, isWritable: false }, { pubkey: TOKEN, isSigner: false, isWritable: false }] });
      const transfer = new W.TransactionInstruction({ programId: TOKEN, data, keys: [
        { pubkey: from, isSigner: false, isWritable: true }, { pubkey: MINT, isSigner: false, isWritable: false }, { pubkey: to, isSigner: false, isWritable: true },
        { pubkey: payer, isSigner: true, isWritable: false }, { pubkey: REF, isSigner: false, isWritable: false }] });
      const bh = await api("/orders/blockhash"); if (bh.status !== 200) throw new Error("Solana could not be read just now");
      const tx = new W.Transaction({ feePayer: payer, recentBlockhash: bh.body.blockhash }).add(create, transfer);
      note.textContent = "Approve the payment in Phantom…";
      const sent = await provider.signAndSendTransaction(tx);
      note.innerHTML = "Sent: " + txl(sent.signature || sent) + ". Waiting for confirmation…";
    } catch (e) {
      note.textContent = /reject|cancel/i.test(String(e && e.message)) ? "The payment was cancelled in Phantom." : "Phantom could not send the payment: " + String((e && e.message) || e).slice(0, 140) + ". Check that you hold " + o.pay.amount + " USDC and a little SOL for the fee.";
    }
  }

  // ---------- step 3: the report ----------
  // sections in the order of the PoEF Visual Identity (pages 1–47); modes: b beginner, p professional, q quantitative, i institutional
  const SECTIONS = [["summary", "Score", "", "bpqi"],
    ["command", "Complete command center", "All metrics, the MCIS score and the six score bars", "bpqi"],
    ["flow", "Trading summary: last 6 and 12 hours", "Who brought the money in: new holders, or wallets that buy and sell to catch 5, 10 and 20% moves", "bpqi"],
    ["price", "Price timeframe selector", "1H / 24H / 7D / 30D small multiples and the candlestick chart", "pqi"],
    ["plain", "In plain words", "The questions a first-time buyer asks, answered from the evidence below", "b"],
    ["dna", "Token digital DNA", "Identity, authorities and historical state in a single token profile", "pi"],
    ["contract", "Contract", "Every control the token program gives its owner", "bpi"],
    ["rug", "Contract security & rug risk", "Security matrix: all seven checks, and the five rug signals", "bpqi"],
    ["holders", "The 100 largest holders", "Who holds the supply today", "bpi"],
    ["forensics", "Wallet forensics & cluster explorer", "Graph relationships are hypotheses, not proof of shared control", "pi"],
    ["launch", "The launch", "Bundles, snipers and insiders in the first blocks", "pi"],
    ["cohorts", "Developer, smart money & insiders", "Historical outcomes, realized profits, funding and launch advantages", "pi"],
    ["creator", "The creator's past tokens", "Every token from the same wallet", "pi"],
    ["before", "Before you buy", "Liquidity, activity, links and look-alike tokens", "bp"],
    ["exit", "Liquidity & executable exit", "Router quotes and the exit liquidity simulator", "bpqi"],
    ["liquidity", "Liquidity added and withdrawn", "Every move of liquidity in the main pool", "pi"],
    ["market", "Market and price history", "Price, volume and the all-time high", "bpq"],
    ["trading", "Trading patterns", "What the recent volume is made of", "pi"],
    ["manipulation", "Manipulation & organic volume", "Eight detection indicators and the organic volume simulator", "pqi"],
    ["pumps", "Pumps: when, how much money, and who", "Each pump, the money behind it and whether its buyers still hold", "bpi"],
    ["pnl", "Who is making money: profit and loss, smart money", "Realised and open profit of the wallets that matter", "pi"],
    ["wallets", "Linked and fresh wallets", "Shared funders and wallets created for this token", "pi"],
    ["community", "Community, narrative & influencers", "Social momentum and the fourteen behavioral indicators", "i"],
    ["quant", "Quantitative risk & expected value", "Historical risk and the probability and expected value calculator", "qi"],
    ["mc", "Monte Carlo laboratory", "7, 30 and 90-day path explorer; synthetic, not calibrated forecasts", "qi"],
    ["outcomes", "Outcome probability explorer", "7D / 30D / 90D loss, neutral and profit shares", "qi"],
    ["survival", "Survival & market regime", "Economic survival means usable liquidity and ongoing trading", "pqi"],
    ["regime", "Market lifecycle", "Conceptual stages and a non-monotonic price path", "pqi"],
    ["fairness", "POEF fairness center", "Ownership and profit concentration, separate from price performance", "pqi"],
    ["compare", "Comparison terminal", "Sort, filter, search and export tokens side by side", "pqi"],
    ["mcis", "Universal scoring model", "Ten adjustable weights; hard risk gates override composite scores", "qi"],
    ["stress", "Stress testing & position sizing", "Scenario losses are assumptions, not predictions", "bqi"],
    ["sentinel", "Sentinel & data integrity", "Timestamped events and the six confidence indicators", "pqi"],
    ["modes", "Final report: Beginner / Professional / Quantitative", "Mode-specific fields on one shared token snapshot", "bpqi"],
    ["evidence", "Report & implementation map", "Architecture, design system, sources, methods and exports", "i"],
    ["tracker", "Implementation tracker", "The 25-item checklist, with what is really done", "i"],
    ["verdict", "Summary: what this report means", "A reading of the risk, not financial advice", "bpqi"]];
  const FULL_ONLY = { flow: 1, plain: 1, evidence: 1, creator: 1, trading: 1, wallets: 1, pumps: 1, pnl: 1, liquidity: 1, verdict: 1, cohorts: 1, manipulation: 1, sentinel: 1, modes: 1 };
  function sec(id) { return $("s-" + id); }
  async function part(o, p) {
    for (let i = 0; i < 3; i++) {
      const r = PREVIEW ? await api("/report?address=" + encodeURIComponent(o.address) + "&part=" + p, { headers: { "x-poef-preview": PREVIEW } })
        : await api("/report?address=" + encodeURIComponent(o.address) + "&order=" + encodeURIComponent(o.order) + "&part=" + p);
      if (r.status === 200) return r.body;
      if (r.status !== 503 && r.status !== 429) throw new Error(r.body.detail || "HTTP " + r.status);
      await new Promise((ok) => setTimeout(ok, 3000 + i * 3000));
    }
    throw new Error("the networks could not be read just now; reload the page to try again");
  }
  async function load(o) {
    const full = o.tier === "full";
    if (o.trial) document.body.classList.add("trial");
    $("report").innerHTML = '<div class="hero" id="hero"><div><div class="muted small">PoEF ' + esc(o.tier_name) + "</div><div class=\"name\">" + tok(o.address) + '</div><p class="muted small" style="margin-top:6px">Reading the token from the chain…</p></div><div></div></div>' +
      '<div class="modes noprint" role="tablist" aria-label="Report view">' + [["all", "Everything"], ["b", "Beginner"], ["p", "Professional"], ["q", "Quantitative"], ["i", "Institutional"]].map((m, i) => '<button type="button" role="tab" data-mode="' + m[0] + '" aria-selected="' + (i ? "false" : "true") + '">' + m[1] + "</button>").join("") + '<span class="sep"></span><button type="button" class="demo" id="demoBtn" aria-pressed="false" title="Show the illustrative values of the PoEF Visual Identity PDF">Visual reference (PDF values)</button>' + (o.trial ? "" : '<span class="sep"></span><span class="exp"><button type="button" data-exp="pdf" title="Alt+Shift+P">PDF <kbd>⇧⌥P</kbd></button><button type="button" data-exp="excel" title="Alt+Shift+E">Excel <kbd>⇧⌥E</kbd></button><button type="button" data-exp="word" title="Alt+Shift+W">Word <kbd>⇧⌥W</kbd></button></span>') + "</div>" +
      SECTIONS.filter(([id]) => id !== "summary").map(([id, title, sub, modes], i) => '<section class="part" id="s-' + id + '" data-modes="' + modes + '"><header><div class="eyebrow">POEF / INTELLIGENCE</div><h2><span class="no">' + String(i + 1).padStart(2, "0") + "</span> / " + esc(title) + "</h2>" + (sub ? '<p class="sub">' + esc(sub) + "</p>" : "") + "</header>" + (FULL_ONLY[id] && !full ? '<div class="locked">In the full investigation.</div>' : '<div class="loading">Reading…</div>') + '<footer class="pfoot"><span>LANDINGPAD.FUN × POEF.IO &nbsp;|&nbsp; MCIR 1.0 &nbsp;|&nbsp; ' + esc(short(o.address)) + "</span><b>" + String(i + 1).padStart(2, "0") + "</b></footer></section>").join("");
    // the bar moves the page: a view jumps to its first section, the reference toggle to the command center
    const goTo = (el) => { if (!el) return; const top = el.getBoundingClientRect().top + window.scrollY - (document.querySelector(".lp-top") ? document.querySelector(".lp-top").offsetHeight : 0) - document.querySelector(".modes").offsetHeight - 12; window.scrollTo({ top: Math.max(0, top), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
    $("demoBtn").addEventListener("click", () => { const on = $("demoBtn").getAttribute("aria-pressed") !== "true"; $("demoBtn").setAttribute("aria-pressed", on ? "true" : "false"); setDemo(on); goTo(sec("command")); });
    const doExport = (k) => { const c0 = (LAST && LAST.R && LAST.R.core) || {}, sym = ((c0.token && c0.token.symbol) || short(o.address)).replace(/[^\w-]/g, ""), base = "PoEF-report-" + sym + "-" + new Date().toISOString().slice(0, 10), meta = { title: ((c0.token && c0.token.name) || o.address) + " — PoEF token intelligence report", subtitle: o.address + " · read " + new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC · MCIR 1.0" };
      if (k === "pdf") window.print(); else if (window.POEF_EXPORT) window.POEF_EXPORT[k](base, meta); };
    document.querySelectorAll(".modes [data-exp]").forEach((b) => b.addEventListener("click", () => doExport(b.dataset.exp)));
    if (!o.trial) document.addEventListener("keydown", (e) => { if (!e.altKey || !e.shiftKey) return; const k = { KeyP: "pdf", KeyE: "excel", KeyW: "word" }[e.code]; if (k) { e.preventDefault(); doExport(k); } });
    document.querySelectorAll(".modes button[data-mode]").forEach((b) => b.addEventListener("click", () => { const m = b.dataset.mode; document.querySelectorAll(".modes button[data-mode]").forEach((x) => x.setAttribute("aria-selected", x === b ? "true" : "false")); document.querySelectorAll("section.part").forEach((sx) => { sx.hidden = m !== "all" && !sx.dataset.modes.includes(m); }); goTo(m === "all" ? $("report") : document.querySelector("section.part:not([hidden])")); }));
    let core;
    try { core = await part(o, "core"); } catch (e) { $("hero").querySelector("p").innerHTML = '<span class="err">' + esc(e.message) + "</span>"; return; }
    hero(o, core, null); before(core); contract(core); market(core); holders(core); launch(core);
    const I = window.POEF_INTEL; if (I) atlasAll(o, { core }, null);
    if (!full) return;
    const R = { core };
    const fill = (id, fn) => part(o, id).then((d) => { R[id] = d; return fn(d); }).catch((e) => { sec(id).querySelector(".loading").outerHTML = '<p class="err">' + esc(e.message) + "</p>"; });
    // one part after another: the data provider allows a few requests a second
    await fill("flow", (d) => flowView(d.flow, o));
    await fill("creator", (d) => creator(d.creator, core)); await fill("pumps", async (d) => { let who = null; try { who = (await part(o, "pumpers")).pumpers; } catch (e) { /* shown without profiles */ } pumpsView(d.pumps, who); });
    await fill("pnl", (d) => pnlView(d.pnl)); await fill("liquidity", (d) => liquidityView(d.liquidity));
    await fill("trading", (d) => trading(d.trading)); await fill("wallets", (d) => wallets(d.wallets));
    let rule = null; try { const s = await part(o, "score"); rule = s.score; hero(o, core, s.score); verdict(R, s.score); } catch (e) { verdict(R, null); }
    if (I) { atlasAll(o, R, rule); try { const sc = I.scorecard(R), g = I.gates(R); plainView(R, sc, g); evidenceView(o, R, sc, g, rule); } catch (e) { console.error(e); } }
  }
  function body(id, html) { const s = sec(id); s.querySelectorAll(".loading,.err,.content").forEach((x) => x.remove()); const ft = s.querySelector(".pfoot"); (ft || s).insertAdjacentHTML(ft ? "beforebegin" : "beforeend", '<div class="content">' + html + "</div>"); }
  function unavailable(x) { return '<p class="muted">Not available: ' + esc((x && x.why) || "no data") + ".</p>"; }

  function hero(o, c, s) {
    const t = c.token || {}, name = t.name ? esc(t.name) + (t.symbol ? ' <span class="muted" style="font-size:20px">' + esc(t.symbol) + "</span>" : "") : tok(o.address);
    const ring = s ? (() => { const a = Math.max(0, Math.min(100, s.score)) / 100, r = 70, L = 2 * Math.PI * r;
      return '<div class="seal"><svg viewBox="0 0 168 168" aria-hidden="true"><circle cx="84" cy="84" r="' + r + '" fill="none" stroke="#243047" stroke-width="10"/><circle cx="84" cy="84" r="' + r + '" fill="none" stroke="#D4B46E" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + (L * a).toFixed(1) + " " + L.toFixed(1) + '" transform="rotate(-90 84 84)"/></svg><div class="n">' + s.score + "<small>OF 100</small></div></div>"; })()
      : (o.tier === "full" ? '<div class="seal"><div class="n" style="font-size:16px;color:var(--muted)">Scoring…</div></div>' : "");
    $("hero").innerHTML = "<div><div class=\"muted small\">PoEF " + esc(o.tier_name) + " · rule set " + esc(c.rule_set) + '</div><div class="name">' + name + '</div><div class="mono muted" style="margin-top:4px">' + esc(o.address) + "</div>" +
      '<p class="small muted" style="margin:8px 0 0">Read ' + date(c.read_at && c.read_at.time ? c.read_at.time : (o.paid && o.paid.at) || o.created_at) + (c.read_at && c.read_at.slot ? " · slot " + num(c.read_at.slot) : "") + (o.paid ? " · paid in " + txl(o.paid.signature) : "") + "</p>" +
      (s ? '<p style="margin:10px 0 0"><span class="tag gold">' + esc(s.band) + "</span></p>" + (s.deductions.length ? '<div style="margin-top:10px">' + s.deductions.map((d) => '<div class="row"><span class="tag fail">' + d.points + "</span><div>" + esc(d.why) + "</div></div>").join("") + "</div>" : '<p class="small muted" style="margin-top:8px">No rule took points off.</p>') : "") +
      (o.trial ? '<p class="small muted noprint" style="margin-top:12px">Free report: shown on this site only, until ' + date(o.expires_at) + '. The $10 full investigation adds a PDF and a link kept for 90 days.</p>'
        : '<div class="actions noprint"><button class="btn sm" type="button" onclick="window.print()">Save as PDF</button><button class="btn ghost sm" type="button" id="share">Copy report link</button></div>') + "</div>" + ring;
    const sh = $("share"); if (sh) sh.addEventListener("click", () => navigator.clipboard.writeText(o.report_url).then(() => { sh.textContent = "Link copied"; }));
  }
  function before(c) {
    const d = c.diligence, l = c.launch || {};
    if (!d) { body("before", '<p class="muted">Not in this report: it was read before these checks were added.</p>'); return; }
    const row = (t, title, small) => '<div class="row"><span class="tag ' + t + '">' + ({ pass: "fine", warn: "watch", fail: "risk", gold: "note" }[t]) + "</span><div><b>" + title + "</b><small>" + small + "</small></div></div>";
    let h = "";
    if (d.exit) { const e = d.exit, t = e.sell_1k_impact_pct >= 10 ? "fail" : e.sell_10k_impact_pct >= 10 ? "warn" : "pass";
      h += row(t, "Getting out: selling $1,000 moves the price about " + e.sell_1k_impact_pct + "%, $10,000 about " + e.sell_10k_impact_pct + "%, $50,000 about " + e.sell_50k_impact_pct + "%",
        "The deepest pool holds " + usd(e.main_pool_liquidity_usd) + "; all pools " + usd(e.all_pools_liquidity_usd) + (e.liquidity_to_market_value_pct != null ? ", which is " + e.liquidity_to_market_value_pct + "% of the market value" : "") + ". " + esc(e.rule.charAt(0).toUpperCase() + e.rule.slice(1)) + "."); }
    if (d.links && !d.links.error) { const k = d.links, t = k.count === 0 ? "fail" : k.x_kind && k.x_kind !== "an account" ? "warn" : "pass";
      const lk = (u, n) => (u ? '<a href="' + esc(u) + '" target="_blank" rel="noopener nofollow">' + n + "</a>" : '<span class="muted">no ' + n + "</span>");
      h += row(t, k.count ? "Published links: " + k.count + " of 3" : "No website, X account or Telegram published", lk(k.website, "website") + " · " + lk(k.x, "X") + (k.x_kind && k.x_kind !== "an account" ? " (points to " + k.x_kind + ", not to an account)" : "") + " · " + lk(k.telegram, "Telegram") + ". Open them before you buy: a link only shows what the creator chose to publish."); }
    if (d.exit) h = hbars([{ label: "Sell $1,000", value: d.exit.sell_1k_impact_pct, text: d.exit.sell_1k_impact_pct + "%", color: d.exit.sell_1k_impact_pct >= 10 ? C.red : C.green }, { label: "Sell $10,000", value: d.exit.sell_10k_impact_pct, text: d.exit.sell_10k_impact_pct + "%", color: d.exit.sell_10k_impact_pct >= 10 ? C.red : d.exit.sell_10k_impact_pct >= 3 ? C.amber : C.green }, { label: "Sell $50,000", value: d.exit.sell_50k_impact_pct, text: d.exit.sell_50k_impact_pct + "%", color: d.exit.sell_50k_impact_pct >= 10 ? C.red : C.amber }], { title: "Cost of getting out", caption: "How much one sale moves the price on the deepest pool.", labelWidth: 140 }) + h;
    if (d.copycats && !d.copycats.error) { const cc = d.copycats, t = cc.older && cc.deeper ? "fail" : cc.others ? "warn" : "pass";
      h += row(t, cc.others ? cc.others + " other Solana token" + (cc.others > 1 ? "s" : "") + " use the ticker " + esc(cc.symbol) : "No other Solana token found with the ticker " + esc(cc.symbol),
        cc.others ? (cc.older || 0) + " of them started trading before this token and " + (cc.others - (cc.older || 0)) + " after it, which is how copies of a rising coin appear; " + (cc.deeper || 0) + " show deeper liquidity. Buy by the address, never by the name: " + cc.list.slice(0, 5).map((o) => tok(o.mint) + " " + usd(o.liquidity_usd)).join(", ") : "Searched by ticker in public pool data."); }
    if (d.copycats && d.copycats.list && d.copycats.list.length && "market_cap_usd" in d.copycats.list[0]) { const cc = d.copycats, me = cc.this_token || {};
      const rowsCC = [{ me: true, mint: c.address, name: (c.token && c.token.name) || "This token", launched: me.launched, mc: me.market_cap_usd, holders: me.holders, liq: (c.market && c.market.liquidity_usd) || 0 }].concat(cc.list.map((o) => ({ mint: o.mint, name: o.name, launched: o.first_pool, mc: o.market_cap_usd, holders: o.holders, liq: o.liquidity_usd, image: o.image })));
      h += '<h3 style="margin-top:16px">Tokens with the ticker ' + esc(cc.symbol) + "</h3>" + hbars(rowsCC.slice(0, 10).map((r) => ({ label: (r.me ? "★ " : "") + (r.name || short(r.mint)).slice(0, 22), value: r.mc || 0, text: usd(r.mc) + (r.holders != null ? " · " + num(r.holders) + " holders" : ""), color: r.me ? C.gold : C.gray })), { title: "Same ticker: market value", caption: "Market value of each token with this ticker; ★ is the token in this report.", labelWidth: 220 }) +
        (rowsCC.some((r) => !r.me && r.holders != null && r.holders < 20 && r.mc > 50000) ? '<p class="small" style="color:#FF6B6B">Some copies show a large market value with only a handful of holders: that value is set by their creators, not by buyers.</p>' : "") +
        '<div class="scroll" style="max-height:340px"><table><thead><tr><th>Token</th><th>Launched</th><th class="r">Market value</th><th class="r">Holders</th><th class="r">Liquidity</th></tr></thead><tbody>' +
        rowsCC.map((r) => "<tr" + (r.me ? ' style="background:rgba(212,175,55,.08)"' : "") + '><td><span class="coin">' + (r.image ? '<img src="' + API + "/img?u=" + encodeURIComponent(r.image) + '" width="24" height="24" alt="" loading="lazy" onerror="this.remove()">' : "") + "<span>" + (r.name ? "<b>" + esc(r.name) + "</b>" + (r.me ? ' <span class="tag gold">this token</span>' : "") + "<br>" : "") + tok(r.mint) + "</span></span></td><td>" + (r.launched ? date(r.launched) : "–") + '</td><td class="r">' + usd(r.mc) + '</td><td class="r">' + (r.holders != null ? num(r.holders) : "–") + (!r.me && r.holders != null && r.holders < 20 && r.mc > 50000 ? ' <span class="tag fail">value not real</span>' : "") + '</td><td class="r">' + usd(r.liq) + "</td></tr>").join("") + "</tbody></table></div>";
    }
    if (l.first_buyers && l.first_buyers.read) { const f = l.first_buyers, t = f.sold_all / f.read >= 0.9 ? "warn" : "gold";
      h += row(t, "The first " + f.read + " buyers: " + f.holds + " still hold, " + f.bought_more + " bought more, " + f.sold_part + " sold part, " + f.sold_all + " sold all",
        "Together they hold " + pct(f.still_hold_pct) + " of the supply now. Early buyers who all sold leave the price to newer holders."); }
    if (d.age_days != null) h += row("gold", "Launched " + num(d.age_days, 1) + " days ago" + (d.graduated === true ? ", graduated from the bonding curve" : d.graduated === false ? ", still on the bonding curve" : ""),
      (d.dev_sold_pct != null ? "The creator has sold " + d.dev_sold_pct + "% of the coins it bought at launch. " : "") + "Created " + date(l.created_at) + ".");
    if (d.activity) { const a = d.activity, ratio = a.volume_to_market_value_pct;
      h += row(ratio != null && ratio > 300 ? "warn" : "gold", "Last 24 hours: volume " + (ratio != null ? ratio + "% of the market value" : "–") + ", " + num(a.buys) + " buys and " + num(a.sells) + " sells" + (a.buyers ? ", by " + num(a.buyers) + " buyers and " + num(a.sellers) + " sellers" : ""),
        "Volume far above the market value often means bots trading back and forth; the trading section measures how much of it is real."); }
    body("before", h || '<p class="muted">Nothing could be read for these checks just now.</p>');
  }
  function contract(c) {
    const f = (c.contract && c.contract.findings) || [];
    body("contract", f.map((x) => { const t = x.severity === "fail" ? "fail" : x.severity === "caution" ? "warn" : "pass";
      return '<div class="row"><span class="tag ' + t + '">' + esc(x.severity) + "</span><div><b>" + esc(x.title) + "</b><small>" + esc(x.detail) + (x.evidence ? ' · <a href="' + esc(x.evidence) + '" target="_blank" rel="noopener">evidence</a>' : "") + "</small></div></div>"; }).join("") || '<p class="muted">No findings.</p>');
  }
  function spark(daily) {
    if (!daily || daily.length < 2) return "";
    const W = 900, H = 180, P = 8, cs = daily.map((d) => d[1]), lo = Math.min(...cs), hi = Math.max(...cs), vmax = Math.max(...daily.map((d) => d[2])) || 1;
    const x = (i) => P + (i * (W - 2 * P)) / (daily.length - 1), y = (v) => H - 30 - ((v - lo) / (hi - lo || 1)) * (H - 50);
    const bars = daily.map((d, i) => '<rect x="' + (x(i) - 3).toFixed(1) + '" y="' + (H - (d[2] / vmax) * 26).toFixed(1) + '" width="6" height="' + ((d[2] / vmax) * 26).toFixed(1) + '" fill="#243047"/>').join("");
    const line = daily.map((d, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(d[1]).toFixed(1)).join(" ");
    return '<div class="chart"><svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="Daily closing price and volume, last ' + daily.length + ' days">' + bars + '<path d="' + line + '" fill="none" stroke="#D4B46E" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="small muted" style="display:flex;justify-content:space-between"><span>' + esc(daily[0][0]) + "</span><span>Daily close (gold) and volume (bars), " + daily.length + " days · high " + usd(hi) + " · low " + usd(lo) + "</span><span>" + esc(daily[daily.length - 1][0]) + "</span></div></div>";
  }
  function market(c) {
    const m = c.market || {};
    if (!m.available) { body("market", unavailable(m)); return; }
    const h = m.history && m.history.days ? m.history : null;
    body("market", '<div class="stats">' + stat(usd(c.price_usd || m.price_usd), "price") + stat(usd(m.market_cap), "market value") + stat(usd(m.liquidity_usd), "liquidity in " + m.pools + " pools") + stat(usd(m.volume_24h), "volume, 24 hours") +
      stat(num(m.buys_24h) + " / " + num(m.sells_24h), "buys / sells, 24 hours") + stat(num(m.new_pools_24h), "new pools, 24 hours") + (h ? stat(usd(h.ath_price), "highest price, " + h.ath_day) + stat(pct(h.from_ath_pct), "from the high") + stat(usd(h.avg_daily_volume), "average daily volume") : "") + "</div>" +
      (h ? lineChart(h.daily.map((d) => [d[0], d[1], d[2]]), { fmt: usd, title: "Daily closing price and volume", caption: "Daily close (gold line) and volume (bars), " + h.daily.length + " days. Hover a day for its numbers." }) : "") + '<p class="small muted" style="margin-top:10px">Main pool: ' + esc(m.main_pool.dex) + " " + acct(m.main_pool.address) + " (" + esc(m.main_pool.quote) + ", " + usd(m.main_pool.liquidity_usd) + "). Source: " + esc(m.source) + ".</p>");
  }
  function holders(c) {
    const h = c.holders || {};
    if (!h.rows) { body("holders", unavailable(h)); return; }
    const creator = c.launch && c.launch.creator;
    const top10 = h.people_top10_pct || 0, top100 = Math.max(0, (h.people_top100_pct || 0) - top10), pools = h.pools_pct || 0, rest = Math.max(0, 100 - top10 - top100 - pools);
    const hchart = donut([{ label: "Ten largest wallets", value: top10, text: pct(top10), color: C.red }, { label: "Wallets 11 to 100", value: top100, text: pct(top100), color: C.amber }, { label: "Pools and programs", value: pools, text: pct(pools), color: C.blue }, { label: "Everyone else", value: rest, text: pct(rest), color: C.green }], [num(h.holders), "holders"], { title: "Who holds the supply" }) +
      hbars(h.rows.filter((r) => r.kind === "wallet").slice(0, 15).map((r) => ({ label: short(r.owner) + (r.owner === creator ? " (creator)" : ""), value: r.pct, text: pct(r.pct), color: r.owner === creator ? C.amber : C.gold })), { title: "The 15 largest wallets", caption: "The 15 largest wallets (pools left out), as a share of the supply." });
    body("holders", hchart + '<div class="stats">' + stat(num(h.holders), "holders") + stat(pct(h.people_top10_pct), "ten largest wallets") + stat(pct(h.people_top100_pct), "largest wallets in the top 100") + stat(pct(h.pools_pct), "held by pools and programs") + (c.launch && c.launch.available ? stat(pct(c.launch.creator_holds_pct), "held by the creator") : "") + "</div>" +
      '<p class="small muted" style="margin:10px 0">Wallet shares leave out pools, bonding curves and other program accounts.</p><div class="scroll"><table><thead><tr><th>#</th><th>Owner</th><th>Kind</th><th class="r">Tokens</th><th class="r">Share</th></tr></thead><tbody>' +
      h.rows.map((r) => "<tr><td>" + r.rank + "</td><td>" + acct(r.owner) + (r.owner === creator ? ' <span class="tag warn">creator</span>' : "") + "</td><td>" + esc(r.kind) + '</td><td class="r">' + num(r.amount) + '</td><td class="r">' + pct(r.pct) + "</td></tr>").join("") + "</tbody></table></div>");
  }
  function walletList(list) {
    if (!list || !list.length) return "";
    return '<div class="scroll" style="max-height:260px;margin-top:8px"><table><thead><tr><th>Wallet</th><th class="r">Received</th><th class="r">Holds now</th><th>Transaction</th></tr></thead><tbody>' +
      list.map((x) => "<tr><td>" + acct(x.wallet) + '</td><td class="r">' + num(x.received) + '</td><td class="r">' + num(x.holds_now) + "</td><td>" + (x.signature ? txl(x.signature) : "transfer") + "</td></tr>").join("") + "</tbody></table></div>";
  }
  function launch(c) {
    const l = c.launch || {};
    if (!l.available) { body("launch", unavailable(l)); return; }
    const fb = l.first_buyers;
    const lchart = hbars([{ label: "Bundle took", value: l.bundle.took_pct, text: pct(l.bundle.took_pct), color: C.red }, { label: "Bundle holds now", value: l.bundle.still_hold_pct, text: pct(l.bundle.still_hold_pct), color: C.red }, { label: "Snipers took", value: l.snipers.took_pct, text: pct(l.snipers.took_pct), color: C.amber }, { label: "Snipers hold now", value: l.snipers.still_hold_pct, text: pct(l.snipers.still_hold_pct), color: C.amber }].concat(l.insiders ? [{ label: "Insiders got", value: l.insiders.received_pct, text: pct(l.insiders.received_pct), color: C.violet }, { label: "Insiders hold now", value: l.insiders.still_hold_pct, text: pct(l.insiders.still_hold_pct), color: C.violet }] : []), { title: "Launch: taken and still held", caption: "Share of the supply taken at launch, and what is still held today." }) +
      (fb && fb.read ? stack([{ label: "Still hold", value: fb.holds, text: String(fb.holds), color: C.green }, { label: "Bought more", value: fb.bought_more, text: String(fb.bought_more), color: C.blue }, { label: "Sold part", value: fb.sold_part, text: String(fb.sold_part), color: C.amber }, { label: "Sold all", value: fb.sold_all, text: String(fb.sold_all), color: C.red }], { title: "The first buyers", caption: "What the first " + fb.read + " buyers did since." }) : "");
    body("launch", lchart + '<dl class="kv"><dt>Created</dt><dd>' + date(l.created_at) + " · slot " + num(l.created_slot) + " · " + txl(l.creation_tx) + "</dd><dt>Creator</dt><dd>" + acct(l.creator) + (l.creator_first_buy ? " · bought " + num(l.creator_first_buy.received) + " at launch" : "") + "</dd></dl>" +
      '<div class="stats">' + stat(num(l.bundle.wallets), "wallets in the creation block (bundle)") + stat(pct(l.bundle.took_pct), "taken by the bundle") + stat(pct(l.bundle.still_hold_pct), "the bundle still holds") +
      stat(num(l.snipers.wallets), "snipers in the next 3 blocks") + stat(pct(l.snipers.took_pct), "taken by snipers") + stat(pct(l.snipers.still_hold_pct), "snipers still hold") + "</div>" +
      (l.insiders ? '<div class="stats" style="margin-top:10px">' + stat(num(l.insiders.wallets), "insiders: wallets that got the token straight from the creator") + stat(pct(l.insiders.received_pct), "given to insiders") + stat(pct(l.insiders.still_hold_pct), "insiders still hold") + "</div>" : "") +
      (l.bundle.list.length ? '<h3 style="margin-top:16px">Bundle wallets</h3>' + walletList(l.bundle.list) : "") + (l.insiders && l.insiders.list.length ? '<h3 style="margin-top:16px">Insiders</h3>' + walletList(l.insiders.list.map((x) => Object.assign({ signature: "" }, x))) : "") + (l.snipers.list.length ? '<h3 style="margin-top:16px">Snipers</h3>' + walletList(l.snipers.list) : ""));
  }
  function creator(cr, core) {
    if (!cr || !cr.available) { body("creator", unavailable(cr)); return; }
    const t0 = core.launch && core.launch.created_at ? Date.parse(core.launch.created_at) : null;
    const after = t0 ? cr.coins.filter((x) => Date.parse(x.created) > t0).length : null;
    const byDay = {}; cr.coins.forEach((x) => { const d = String(x.created).slice(0, 10); byDay[d] = (byDay[d] || 0) + 1; });
    const days = Object.keys(byDay).sort();
    const cchart = donut([{ label: "Graduated", value: cr.graduated, text: String(cr.graduated), color: C.green }, { label: "Did not graduate", value: cr.checked - cr.graduated, text: String(cr.checked - cr.graduated), color: C.red }], [pct(cr.graduated_pct), "graduated"], { title: "The creator's tokens that graduated" }) +
      hbars(days.slice(-12).map((d) => ({ label: d, value: byDay[d], text: byDay[d] + " token" + (byDay[d] > 1 ? "s" : ""), color: C.amber })), { title: "Tokens launched per day", caption: "Tokens this wallet launched per day, among the " + cr.coins.length + " read.", labelWidth: 150 });
    body("creator", cchart + '<div class="stats">' + stat(num(cr.launched), "tokens launched from this wallet (" + num(cr.transactions_read) + " transactions read)") + stat(num(cr.graduated) + " of " + num(cr.checked), "graduated from the bonding curve (" + pct(cr.graduated_pct) + ")") +
      stat(num(cr.lived_over_a_day) + " of " + num(cr.lived_checked), "still traded a day after launch") + (after != null ? stat(num(after), "launched after this token (in the list read)") : "") + "</div>" +
      '<div class="scroll" style="margin-top:12px"><table><thead><tr><th>Token</th><th>Created</th><th>Graduated</th><th>Last activity</th></tr></thead><tbody>' +
      cr.coins.map((x) => '<tr><td><span class="coin">' + (x.image ? '<img src="' + API + "/img?u=" + encodeURIComponent(x.image) + '" width="28" height="28" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">' : '<i class="noimg"></i>') +
        "<span>" + (x.name ? "<b>" + esc(x.name) + "</b>" + (x.symbol ? ' <span class="muted">' + esc(x.symbol) + "</span>" : "") + "<br>" : "") + tok(x.mint) + "</span></span>" + (x.mint === core.address ? ' <span class="tag gold">this token</span>' : "") + "</td><td>" + date(x.created) + "</td><td>" + (x.graduated === true ? '<span class="ok">yes</span>' : x.graduated === false ? "no" : "–") + "</td><td>" + (x.last_activity ? date(x.last_activity) : "–") + "</td></tr>").join("") + "</tbody></table></div>");
  }
  function pumpsView(p, who) {
    if (!p || !p.available) { body("pumps", unavailable(p)); return; }
    if (!p.pumps.length) { body("pumps", '<p class="muted">No pump found in the ' + num(p.hours_read) + " hours of hourly prices read (since " + date(p.from) + "): the price never doubled within 48 hours.</p>"); return; }
    const m = p.main, prof = {}; if (who && who.available) who.rows.forEach((r) => { prof[r.wallet] = r; });
    const tag = (k) => (k === "hot money" ? '<span class="tag fail">hot money</span>' : k === "holder" ? '<span class="tag pass">holder</span>' : k === "took profit" ? '<span class="tag warn">took profit</span>' : '<span class="tag gold">partly sold</span>');
    let h = hbars(p.pumps.map((x) => ({ label: date(x.start).slice(0, 10), value: x.gain_pct, text: "+" + num(x.gain_pct) + "% in " + x.hours + " h, " + usd(x.volume_usd) + " traded", color: C.red })), { title: "Pumps", caption: "Each pump: how far the price rose, in how many hours, and how much was traded.", labelWidth: 130 }) +
      (who && who.available ? stack(who.kinds.map((k) => ({ label: k.kind, value: k.bought_pct, text: k.bought_pct + "% (" + k.wallets + " wallets)", color: { "hot money": C.red, holder: C.green, "took profit": C.amber, "partly sold": C.gold }[k.kind] })), { title: "Who bought the biggest pump", caption: "Share of the money the largest buyers put into the biggest pump, by kind of trader." }) : "") +
      '<p class="small muted">A pump here is a rise where the price at least doubled within 48 hours, found in ' + num(p.hours_read) + " hours of hourly prices (since " + date(p.from) + ").</p>" +
      '<table><thead><tr><th>Started</th><th>Peak</th><th class="r">Rise</th><th class="r">Hours</th><th class="r">Traded in it</th><th class="r">24 hours after the peak</th></tr></thead><tbody>' +
      p.pumps.map((x) => "<tr><td>" + date(x.start) + "</td><td>" + date(x.peak) + '</td><td class="r">+' + num(x.gain_pct) + '%</td><td class="r">' + x.hours + '</td><td class="r">' + usd(x.volume_usd) + '</td><td class="r">' + (x.after_24h_pct == null ? "not yet" : x.after_24h_pct + "%") + "</td></tr>").join("") + "</tbody></table>";
    if (m) {
      const lt = m.large_trades;
      h += '<h3 style="margin-top:18px">The biggest pump: +' + num(m.gain_pct) + "% from " + date(m.start) + " to " + date(m.peak) + "</h3>" +
        '<div class="stats" style="margin-top:10px">' + stat(usd(m.volume_usd), "traded during the pump (all pools)") +
        (lt ? stat(usd(lt.buy_usd), "bought in trades over $300") + stat(usd(lt.sell_usd), "sold in trades over $300") + stat((lt.net_usd >= 0 ? "+" : "−") + usd(Math.abs(lt.net_usd)), "net money in (+) or out (−)") : stat(usd(m.sampled_buy_usd), "bought in the swaps read")) +
        stat(num(m.buyers), "wallets that bought") + (m.top_buyers_still_hold ? stat(m.top_buyers_still_hold.held + " / " + m.top_buyers_still_hold.partly + " / " + m.top_buyers_still_hold.all_sold, "largest buyers: still hold / partly sold / sold all") : "") + "</div>";
      if (who && who.available) {
        h += '<div class="stats" style="margin-top:10px">' + who.kinds.map((k) => stat(k.bought_pct + "%", k.kind + ": " + k.wallets + " wallets, share of the money the largest buyers put in")).join("") + (who.new_wallets.wallets ? stat(num(who.new_wallets.wallets), "wallets created in the last 3 days, buying " + usd(who.new_wallets.bought_usd)) : "") + "</div>" +
          '<p class="small muted" style="margin-top:8px">' + esc(who.rule) + ".</p>";
      }
      h += '<div class="scroll" style="margin-top:12px"><table><thead><tr><th>Wallet</th><th class="r">Bought</th><th class="r">Sold</th><th class="r">Still holds</th><th>Trader</th><th class="r">Tokens in last 100 tx</th><th class="r">Wallet age</th></tr></thead><tbody>' +
        m.top_buyers.map((b) => { const r = prof[b.wallet]; return "<tr><td>" + acct(b.wallet) + '</td><td class="r">' + usd(b.bought_usd) + '</td><td class="r">' + (b.sold_usd != null ? usd(b.sold_usd) : "–") + '</td><td class="r">' + (b.kept_pct == null ? "–" : b.kept_pct + "%") + "</td><td>" + (r ? tag(r.kind) + (r.new_wallet ? ' <span class="tag warn">new wallet</span>' : "") : "–") + '</td><td class="r">' + (r ? num(r.tokens_traded_recently) : "–") + '</td><td class="r">' + (r && r.wallet_age_days != null ? num(r.wallet_age_days) + " days" : "–") + "</td></tr>"; }).join("") + "</tbody></table></div>" +
        '<p class="small muted" style="margin-top:8px">Read from: ' + esc(m.source) + ". " + esc(m.note) + "</p>";
    }
    body("pumps", h);
  }
  // the summary: the score, the strongest signs each way, and what they mean for a buyer. A reading of risk, not advice.
  function verdict(R, sc) {
    const c = R.core || {}, d = c.diligence || {}, good = [], bad = (sc && sc.deductions ? sc.deductions.slice().sort((a, b) => a.points - b.points).slice(0, 5).map((x) => x.why) : []);
    const f = (c.contract && c.contract.findings) || []; if (f.length && !f.some((x) => x.severity === "fail")) good.push("The contract passed every check: no new tokens can be created and no one can freeze holders");
    if (d.exit && d.exit.sell_10k_impact_pct < 3) good.push("Deep liquidity: a $10,000 sale moves the price about " + d.exit.sell_10k_impact_pct + "%");
    if (c.holders && c.holders.people_top10_pct != null && c.holders.people_top10_pct < 20) good.push("Spread holding: the ten largest wallets hold " + pct(c.holders.people_top10_pct));
    if (d.links && d.links.count === 3 && d.links.x_kind === "an account") good.push("A website, an X account and a Telegram are published");
    if (c.launch && c.launch.bundle && c.launch.bundle.still_hold_pct < 1 && c.launch.snipers.still_hold_pct < 1) good.push("Launch bundles and snipers no longer hold meaningful amounts");
    const pn = R.pnl && R.pnl.pnl; if (pn && pn.available && pn.smart_money && pn.smart_money.length) good.push(pn.smart_money.length + " smart-money wallets hold it, bought far lower");
    const lq = R.liquidity && R.liquidity.liquidity; if (lq && lq.available && !lq.removed) good.push("No liquidity was withdrawn from the main pool");
    const score = sc ? sc.score : null;
    const level = score == null ? null : score >= 80 ? ["Low risk signals", C.green, "Few warning signs were found. A meme coin can still lose most of its value quickly: if you buy, size it so a total loss would not hurt you."]
      : score >= 60 ? ["Moderate risk", C.amber, "Some warning signs. If you trade it, keep the size small, read the points below, and decide before you buy at what price you would sell."]
      : score >= 40 ? ["High risk", C.red, "Many warning signs point the same way. Buying here means betting on others still coming in after you. Most careful traders would stay out or treat it as a short gamble with money they can lose."]
      : ["Very high risk", C.red, "Severe warning signs. The pattern matches tokens that usually lose most of their value. Careful traders stay out."];
    const pnlAvg = pn && pn.holders_avg_buy_price && pn.price_now ? Math.round(pn.price_now / pn.holders_avg_buy_price * 10) / 10 : null;
    const extra = [];
    if (pnlAvg && pnlAvg >= 3) extra.push("The largest holders bought on average at about a " + pnlAvg + "th of today's price: they are sitting on large profits they can take at any time.");
    const pm = R.pumps && R.pumps.pumps; if (pm && pm.main && Date.now() - Date.parse(pm.main.peak) < 3 * 86400000) extra.push("The price just went through a pump of +" + num(pm.main.gain_pct) + "%. Prices after a pump often give much of it back.");
    if (d.copycats && d.copycats.others) extra.push(d.copycats.others + " other tokens use the same ticker: always buy by the address " + short(c.address) + ".");
    body("verdict", (score != null ? '<div class="verdict" style="border-color:' + level[1] + '"><div class="vscore" style="color:' + level[1] + '">' + score + '<small>of 100</small></div><div><b style="color:' + level[1] + '">' + level[0] + "</b><p>" + level[2] + "</p></div></div>" : "") +
      '<div class="two"><div><h3>Against</h3><ul class="vl bad">' + (bad.length ? bad.map((x) => "<li>" + esc(x) + "</li>").join("") : "<li>No rule took points off.</li>") + '</ul></div><div><h3>In favour</h3><ul class="vl good">' + (good.length ? good.map((x) => "<li>" + esc(x) + "</li>").join("") : "<li>Nothing stood out in its favour.</li>") + "</ul></div></div>" +
      (extra.length ? "<h3>Worth knowing</h3><ul class=\"vl\">" + extra.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>" : "") +
      '<p class="small muted" style="margin-top:12px">This summary reads the risk in what the chain shows today. It is not financial advice and says nothing certain about the price: decide with your own judgement, and never put in more than you can lose.</p>');
  }
  function pnlView(p) {
    if (!p || !p.available) { body("pnl", unavailable(p)); return; }
    const sm = new Set(p.smart_money || []);
    const money = (n) => (n == null ? "–" : (n >= 0 ? "+" : "−") + usd(Math.abs(n)));
    const pchart = hbars(p.rows.filter((r) => r.pnl_usd != null).map((r) => ({ label: short(r.wallet) + (sm.has(r.wallet) ? " ★" : ""), value: r.pnl_usd, text: money(r.pnl_usd), color: r.pnl_usd >= 0 ? C.green : C.red })), { signed: true, title: "Profit and loss", caption: "Profit (green) or loss (red) of each wallet followed; ★ marks smart money." });
    body("pnl", pchart + '<div class="stats">' + stat(p.in_profit + " / " + p.in_loss, "wallets in profit / in loss on this token") + stat(num((p.smart_money || []).length), "smart money: made over $1,000 here, bought at a third of today's price or less") +
      (p.holders_avg_buy_price ? stat(usd(p.holders_avg_buy_price), "average buy price of the largest holders (today " + usd(p.price_now) + ")") : "") + stat(num(p.by_transfer), "large holders that got their coins by transfer, not by buying") + "</div>" +
      '<div class="scroll" style="margin-top:12px"><table><thead><tr><th>Wallet</th><th>Why followed</th><th class="r">Paid</th><th class="r">Sold for</th><th class="r">Holds now</th><th class="r">Profit or loss</th><th class="r">Return</th><th>First trade</th></tr></thead><tbody>' +
      p.rows.map((r) => "<tr><td>" + acct(r.wallet) + (sm.has(r.wallet) ? ' <span class="tag pass">smart money</span>' : "") + "</td><td>" + esc(r.why) + '</td><td class="r">' + (r.cost_usd ? usd(r.cost_usd) : r.received ? "by transfer" : "–") + '</td><td class="r">' + (r.proceeds_usd ? usd(r.proceeds_usd) : "–") + '</td><td class="r">' + (r.value_now_usd ? usd(r.value_now_usd) : r.note ? "nothing" : "–") +
        '</td><td class="r">' + money(r.pnl_usd) + '</td><td class="r">' + (r.roi_pct == null ? "–" : (r.roi_pct >= 0 ? "+" : "") + num(r.roi_pct) + "%") + "</td><td>" + (r.first ? date(r.first) : "–") + "</td></tr>").join("") + "</tbody></table></div>" +
      '<p class="small muted" style="margin-top:8px">' + esc(p.rule.charAt(0).toUpperCase() + p.rule.slice(1)) + ". Large holders sitting on big profits can sell into new buyers; the average buy price shows how far the price can fall before they are in loss.</p>");
  }
  function liquidityView(l) {
    if (!l || !l.available) { body("liquidity", unavailable(l)); return; }
    if (!l.events) { body("liquidity", '<p class="muted">No liquidity added or withdrawn was found in the main pool ' + acct(l.pool) + ". Pools created when a pump.fun coin graduates hold their liquidity from the start.</p>"); return; }
    body("liquidity", '<div class="stats">' + stat(num(l.added) + " · " + usd(l.added_usd), "times liquidity was added, and its value") + stat(num(l.removed) + " · " + usd(l.removed_usd), "times it was withdrawn, and its value") + stat(num(l.by_creator), "moves by the creator's wallet") + "</div>" +
      '<div class="scroll" style="margin-top:12px;max-height:300px"><table><thead><tr><th>When</th><th></th><th>By</th><th class="r">Value</th><th>Transaction</th></tr></thead><tbody>' +
      l.list.map((e) => "<tr><td>" + date(e.at) + "</td><td>" + (e.kind === "removed" ? '<span class="tag fail">withdrawn</span>' : '<span class="tag pass">added</span>') + "</td><td>" + acct(e.by) + (e.by_creator ? ' <span class="tag warn">creator</span>' : "") + '</td><td class="r">' + usd(e.value_usd) + "</td><td>" + txl(e.signature) + "</td></tr>").join("") + "</tbody></table></div>" +
      '<p class="small muted" style="margin-top:8px">' + esc(l.note) + "</p>");
  }
  function trading(t) {
    if (!t || !t.available) { body("trading", unavailable(t)); return; }
    const a = t.same_tx_round_trips || { transactions: 0, wallets: 0, volume_pct: 0 };
    const real = t.real_volume_pct != null ? t.real_volume_pct : Math.max(0, 100 - (t.wash.volume_pct || 0) - (t.bots.volume_pct || 0));
    const span = t.hours_covered >= 2 ? num(t.hours_covered, 1) + " hours" : num(t.minutes_covered != null ? t.minutes_covered : t.hours_covered * 60) + " minutes";
    const tchart = stack([{ label: "None of these patterns", value: real, text: pct(real), color: C.green }, { label: "Sell and buy back", value: t.wash.volume_pct, text: pct(t.wash.volume_pct), color: C.red }, { label: "Bots, one size", value: t.bots.volume_pct, text: pct(t.bots.volume_pct), color: C.amber }, { label: "Bought and sold in one transaction", value: a.volume_pct, text: pct(a.volume_pct), color: C.violet }], { title: "What the volume is made of", caption: "What the recent volume is made of." });
    body("trading", tchart + '<p class="small muted">The latest ' + num(t.swaps_read) + " transactions in the main pool " + acct(t.pool) + ", covering the last " + span + ". Busy pools are read over a shorter window; the 24-hour totals are in the market section." +
      (t.routed_through_programs != null ? " Of these, " + num(t.trades + a.transactions) + " moved the token to or from the wallet that sent them, " + num(t.routed_through_programs) + " moved it through other programs (aggregators or arbitrage bots), and " + num(t.did_not_move_token) + " did not move it. The shares below are of the first group." : "") + "</p>" +
      '<div class="stats">' + stat(num(t.traders), "traders") + stat(num(t.buys) + " / " + num(t.sells), "buys / sells") + stat(usd(t.avg_trade_usd), "average trade") + stat(usd(t.median_trade_usd), "median trade") +
      stat(pct(t.wash.volume_pct), "volume from wallets that sell and buy back (" + t.wash.wallets + " wallets)") + stat(pct(t.bots.volume_pct), "volume from bots trading one size (" + t.bots.wallets + " wallets)") + stat(pct(a.volume_pct), "bought and sold back in one transaction (" + num(a.transactions) + " transactions, " + num(a.wallets) + " wallets)") + stat(pct(real), "volume from none of these patterns") + stat(pct(t.top_traders_volume_pct), "volume from the ten busiest wallets") + "</div>" +
      (t.wash.examples.length ? '<h3 style="margin-top:16px">Wallets that sell and buy back</h3><table><thead><tr><th>Wallet</th><th class="r">Buys</th><th class="r">Sells</th><th class="r">Net tokens</th></tr></thead><tbody>' + t.wash.examples.map((x) => "<tr><td>" + acct(x.wallet) + '</td><td class="r">' + x.buys + '</td><td class="r">' + x.sells + '</td><td class="r">' + num(x.net_tokens) + "</td></tr>").join("") + "</tbody></table>" : "") +
      (t.bots.examples.length ? '<h3 style="margin-top:16px">Bots</h3><table><thead><tr><th>Wallet</th><th class="r">Trades of about one size</th></tr></thead><tbody>' + t.bots.examples.map((x) => "<tr><td>" + acct(x.wallet) + '</td><td class="r">' + x.trades + "</td></tr>").join("") + "</tbody></table>" : ""));
  }
  function wallets(w) {
    if (!w || !w.available) { body("wallets", unavailable(w)); return; }
    const wchart = hbars([{ label: "Shared funders", value: w.clusters.hold_pct, text: pct(w.clusters.hold_pct) + " (" + w.clusters.count + " groups)", color: C.red }, { label: "Fresh wallets", value: w.fresh.hold_pct, text: pct(w.fresh.hold_pct) + " (" + w.fresh.wallets + " wallets)", color: C.amber }], { title: "Linked and fresh wallets", caption: "Share of the supply held by largest wallets that share a funder, and by fresh wallets." });
    body("wallets", wchart + '<p class="small muted">The ' + w.checked + " largest wallets" + (w.creator_left_out ? " other than the creator" : "") + ": when each first appeared on the chain, and who sent it its first SOL. " + w.read + " could be read; " + w.from_exchanges + " were first funded from a known exchange.</p>" +
      '<div class="stats">' + stat(num(w.clusters.count), "groups sharing a funder") + stat(pct(w.clusters.hold_pct), "held by those groups") + stat(num(w.fresh.wallets), "fresh wallets") + stat(pct(w.fresh.hold_pct), "held by fresh wallets") + "</div>" +
      '<p class="small muted" style="margin-top:8px">Fresh: ' + esc(w.fresh.rule) + ". A shared funder can also be a service that pays many people; open it before drawing a conclusion.</p>" +
      (w.clusters.list.length ? '<table style="margin-top:8px"><thead><tr><th>Funder</th><th>Wallets it funded</th><th class="r">They hold</th></tr></thead><tbody>' + w.clusters.list.map((c) => "<tr><td>" + acct(c.funder) + (c.by_creator ? ' <span class="tag warn">creator</span>' : "") + "</td><td>" + c.wallets.map(acct).join(" ") + '</td><td class="r">' + pct(c.hold_pct) + "</td></tr>").join("") + "</tbody></table>" : '<p class="muted">No two of these wallets share a funder.</p>') +
      '<div class="scroll" style="margin-top:12px;max-height:300px"><table><thead><tr><th>Wallet</th><th class="r">Share</th><th>First seen</th><th>First funded by</th></tr></thead><tbody>' +
      w.rows.map((r) => "<tr><td>" + acct(r.wallet) + '</td><td class="r">' + pct(r.pct) + "</td><td>" + (r.read ? date(r.first_seen) : "not read") + "</td><td>" + (r.funder ? acct(r.funder) + (r.exchange ? " " + esc(r.exchange) : "") : "–") + "</td></tr>").join("") + "</tbody></table></div>");
  }

  // ---------- PoEF Intelligence, drawn to the PoEF Visual Identity (atlas pages 1–47) ----------
  // Two strictly separate datasets feed the same components: production (this token, verified data and stated
  // methods) and visual reference (the PDF's illustrative values, for design checks). The reference set is never
  // shown as live intelligence: every section carries a banner while it is on.
  const A = window.POEF_ATLAS;
  const GATE_TAG = { CLEAR: "pass", CAUTION: "warn", CRITICAL: "fail", BLOCKED: "fail", UNKNOWN: "gold" };
  const STATE_TAG = { Verified: "pass", Confirmed: "pass", Observed: "gold", Estimated: "warn", Inferred: "warn", Research: "gold", Incomplete: "fail", Unavailable: "fail", Conflicting: "fail", "Not measured": "fail", Illustrative: "gold" };
  const stateTag = (s) => '<span class="tag ' + (STATE_TAG[s] || "gold") + '">' + esc(s) + "</span>";
  const gateTag = (s) => '<span class="tag ' + (GATE_TAG[s] || "gold") + '">' + esc(s) + "</span>";
  const clamp100 = (x) => Math.max(0, Math.min(100, Math.round(x)));
  const two = (a, b, cls) => '<div class="a-two' + (cls ? " " + cls : "") + '"><div>' + a + "</div><div>" + b + "</div></div>";
  const cap = (t) => '<p class="a-note">' + t + "</p>";
  const DEMO_NOTE = '<div class="demo-flag">Visual reference mode: the illustrative values of the PoEF Visual Identity PDF, for design checks. They describe no real token.</div>';
  const ring = (v, label, color) => { const a = v == null ? 0 : Math.max(0, Math.min(100, v)) / 100, r = 44, L = 2 * Math.PI * r;
    return '<div class="ringbox"><svg viewBox="0 0 110 110" width="110" height="110" aria-label="' + esc(label + " " + v) + '"><circle cx="55" cy="55" r="' + r + '" fill="none" stroke="#243047" stroke-width="9"/><circle cx="55" cy="55" r="' + r + '" fill="none" stroke="' + (color || C.gold) + '" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + (L * a).toFixed(1) + " " + L.toFixed(1) + '" transform="rotate(-90 55 55)"/><text x="55" y="63" text-anchor="middle" style="font:700 26px Inter,sans-serif;fill:#EAF0F8">' + (v == null ? "–" : Math.round(v)) + '</text></svg><span>' + esc(label) + "</span></div>"; };
  let DEMO = false, LAST = null; // LAST = {o, R, rule}
  function pct0(x) { return x == null ? "–" : pct(Math.round(x * 10) / 10); }

  // ---------- visual reference fixtures (PDF pages 4–47, values as printed) ----------
  const FIX = {
    token: { name: "Example token", symbol: "EXAMPLE TOKEN", chain: "solana", address: "illustrative" }, price: 0.0024, change24: 18.42, mcap: 2.4e6, liq: 340000, vol24: 1.82e6, holders: 8426, organic: 82, mcis: 76, conf: 88, gate: "BLOCKED",
    scores: { security: 92, liquidity: 78, developer: 85, ownership: 65, trading: 80, quant: 51, community: 82, narrative: 75, smart: 60, regime: 74 },
    cc: [["Contract Security", 92], ["Liquidity Quality", 78], ["Developer Reputation", 85], ["Ownership Fairness", 65], ["Community Strength", 82], ["Quantitative Risk Quality", 51]],
    series: { "1H": [20, 21, 20.6, 22, 21.7, 22.4], "24H": [14, 18, 16, 22, 20, 23], "7D": [8, 10, 9, 19, 16, 24], "30D": [3, 7, 6, 13, 18, 24] },
    security: [["Mint Authority", "Disabled"], ["Freeze Authority", "Disabled"], ["Honeypot Simulation", "Sell succeeded"], ["Liquidity Withdrawal", "Elevated risk"], ["Linked Developer Wallets", "Detected"], ["Upgrade Authority", "Unverified"], ["Transfer Restrictions", "None detected"]],
    signals: [["Liquidity rug signal", 78], ["Developer dump signal", 65], ["Wallet manipulation", 84], ["Mint risk signal", 15], ["Honeypot signal", 5]],
    nodes: [["D1", "dev", 8], ["D2", "dev", 5], ["D3", "dev", 7], ["W1", "whale", 12], ["W2", "whale", 10], ["Retail", "retail", 43], ["LP", "lp", 15]],
    cohorts: [["Developer cluster", "20%", "$82K", "Inferred"], ["Whales", "22%", "$120K", "Observed"], ["Early buyers", "12%", "$45K", "Estimated"], ["Snipers", "5%", "$18K", "Estimated"], ["Retail", "43%", "Unknown", "Incomplete"]],
    flows: [[5, 8], [-11, 15], [-8, -4], [3, 10], [-20, -5]],
    exit: { pool: 340000, position: 10000, fee: 0.3 },
    manip: [["Wash Trading", 82], ["Sybil Wallet Activity", 73], ["Coordinated Buying", 64], ["Artificial Volume", 91], ["Insider Distribution", 77], ["Social Bot Activity", 56], ["Liquidity Manipulation", 42], ["MEV Exploitation", 35]],
    volume: { reported: 2000000, suspicious: 65 },
    social: { labels: ["D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9"], attention: [10, 20, 40, 75, 95, 85, 60, 35, 20], price: [10, 15, 25, 45, 80, 100, 65, 30, 15], organic: [10, 18, 22, 30, 35, 32, 29, 25, 23], metrics: [["Bot ratio", "35%", "Estimated"], ["Influencer dependency", "High", "Review sponsorship evidence"]] },
    ev: [[-90, 25], [-50, 30], [0, 15], [100, 20], [400, 8], [900, 2]], evInvest: 1000,
    mc: { vol: 0.12, drift: 0.005, jumpP: 0.03, jumpS: -0.5, liq: 0.01, fail: 0.004 },
    survival: { x: [0, 1, 7, 30, 90, 180], curves: [["Lower risk", C.green, [100, 97, 90, 78, 60, 45]], ["Medium risk", C.amber, [100, 85, 65, 40, 22, 10]], ["Higher risk", C.red, [100, 65, 32, 12, 4, 1]]], unit: "days" },
    regimes: [["Discovery", "5%"], ["Accumulation", "15%"], ["Expansion", "40%"], ["Euphoria", "20%"], ["Distribution", "15%"], ["Collapse", "5%"]], regime: { label: "Expansion", why: "illustrative" },
    fair: { groups: [["Top 1%", 30, 65], ["Next 9%", 25, 25], ["Other 90%", 45, 10]], pfi: 42, lorenz: [[0, 0], [0.25, 0.04], [0.5, 0.12], [0.75, 0.3], [1, 1]] },
    compare: [["Token A", 2e6, 300000, 80, 20, 84], ["Token B", 5e6, 100000, 25, 85, 39], ["Token C", 1e6, 200000, 70, 35, 73], ["Token D", 8e6, 900000, 60, 40, 69]],
    stress: [["Whale liquidation", 38], ["Liquidity withdrawal", 65], ["Market crash", 45], ["Narrative collapse", 52], ["Complete rug pull", 100]], stressInit: 10000,
    sentinel: [["T-00:02", "Developer wallet transfer", "Critical"], ["T-00:05", "Liquidity deterioration", "Critical"], ["T-00:12", "Coordinated whale activity", "Caution"], ["T-00:20", "Organic volume decline", "Caution"], ["T-00:35", "Contract authority unchanged", "Observed"]],
    integrity: [["Blockchain Data Coverage", 98], ["Market Data Completeness", 94], ["Wallet Attribution Confidence", 72], ["Social Data Reliability", 65], ["Historical Data Availability", 83], ["Model Calibration Quality", 76]],
    beginner: [["Security", "No critical issue in demo test"], ["Ownership", "Concentration requires review"], ["Capital", "Severe or total loss possible"]],
    professional: [["Organic volume", "82%"], ["Developer cluster", "20%"], ["Whale concentration", "22%"], ["Liquidity / market cap", "14.17%"], ["Unique buyers 24H", "3,482"], ["Market regime", "Expansion - uncertain"]],
    quantitative: [["Daily volatility", "18.4%"], ["Maximum drawdown", "-64.2%"], ["Expected return 30D", "+32.5%"], ["Median return 30D", "-50%"], ["Expected shortfall 95%", "90% loss"], ["Model validation", "Not validated - demo"]],
    outcomes: { "7D": [42, 43, 15], "30D": [55, 15, 30], "90D": [68, 7, 25] }, pfi: 65
  };

  // ---------- production view model, from the report parts ----------
  function vm(R, rule) {
    const I = window.POEF_INTEL, c = R.core || {}, m = c.market || {}, d = c.diligence || {}, h = c.holders || {}, l = c.launch || {}, f = (c.contract && c.contract.findings) || [];
    const sc = I.scorecard(R), g = I.gates(R), t = R.trading && R.trading.trading, w = R.wallets && R.wallets.wallets, pn = R.pnl && R.pnl.pnl, lq = R.liquidity && R.liquidity.liquidity, pm = R.pumps && R.pumps.pumps, cr = R.creator && R.creator.creator;
    const comp = (k) => (sc.rows.find((r) => r.key === k) || {}).value;
    const cd = m.candles || {}, hr = cd.hour || [];
    const change24 = hr.length > 24 ? (hr[hr.length - 1][4] / hr[hr.length - 25][4] - 1) * 100 : null;
    const fx = (id) => f.find((x) => x.id === id), gl = (lab) => g.list.find((x) => x.label === lab) || {};
    const q1 = d.executable_exit && d.executable_exit.quotes && d.executable_exit.quotes[0];
    const st = (x, yes, no) => (x ? (x.severity === "pass" ? no : x.severity === "fail" ? yes : x.title) : "Unknown");
    const devLinked = w && w.available ? (w.clusters.list.some((x) => x.by_creator) ? "Detected (shared funder with the creator)" : "None found among the " + w.checked + " largest") : "Not read";
    return { real: true, sc, g, rule, R,
      token: { name: (c.token && c.token.name) || short(c.address), symbol: (c.token && c.token.symbol) || "", chain: c.chain || "solana", address: c.address },
      price: m.price_usd, change24, mcap: m.market_cap, liq: m.liquidity_usd, vol24: m.volume_24h, holders: h.holders, organic: t && t.available ? t.real_volume_pct : null, mcis: sc.mcis, conf: sc.data_confidence, gate: g.overall,
      scores: { security: comp("security"), liquidity: comp("liquidity"), developer: comp("developer"), ownership: comp("ownership"), trading: comp("trading"), quant: comp("quant"), community: comp("community"), narrative: comp("narrative"), smart: comp("smart"), regime: comp("regime") },
      cc: [["Contract Security", comp("security")], ["Liquidity Quality", comp("liquidity")], ["Developer Reputation", comp("developer")], ["Ownership Fairness", comp("ownership")], ["Community Strength", comp("community")], ["Quantitative Risk Quality", comp("quant")]],
      candles: cd,
      security: [["Mint Authority", st(fx("supply.mint"), "Active", "Disabled")], ["Freeze Authority", st(fx("control.freeze"), "Active", "Disabled")], ["Honeypot Simulation", !d.executable_exit ? "Not run" : q1 && q1.route ? "Sell route found (router quote)" : "No sell route"], ["Liquidity Withdrawal", gl("Liquidity withdrawal").state === "CLEAR" ? "None found" : gl("Liquidity withdrawal").state === "CRITICAL" ? "By the creator" : gl("Liquidity withdrawal").state === "CAUTION" ? "Elevated risk" : "Unknown"], ["Linked Developer Wallets", devLinked], ["Upgrade Authority", "Not applicable: " + ((c.token && c.token.program) || "SPL token") + " program, owned by Solana"], ["Transfer Restrictions", ["Permanent delegate", "Transfer pause", "Transfer fee"].every((x) => gl(x).state === "CLEAR") ? "None detected" : "Present or unknown"]],
      signals: [["Liquidity rug signal", lq && lq.available ? (lq.by_creator && lq.removed ? 10 : lq.removed ? 60 : 95) : d.graduated ? 80 : null], ["Developer dump signal", d.dev_sold_pct == null ? null : clamp100(100 - d.dev_sold_pct * 0.6 - (l.creator_holds_pct || 0) * 3)], ["Wallet manipulation", w && w.available ? clamp100(100 - (w.clusters.hold_pct || 0) * 3 - (w.fresh.hold_pct || 0) * 2) : t && t.available ? clamp100(t.real_volume_pct) : null], ["Mint risk signal", fx("supply.mint") ? (fx("supply.mint").severity === "pass" ? 100 : 5) : null], ["Honeypot signal", !d.executable_exit ? null : q1 && q1.route ? 100 : 5]],
      exit: { pool: (d.exit && d.exit.main_pool_liquidity_usd) || m.liquidity_usd || 100000, position: 10000, fee: 0.3, quotes: d.executable_exit },
      manip: t && t.available ? [["Wash Trading", clamp100(100 - t.wash.volume_pct * 2), t.wash.wallets + " wallets, " + pct(t.wash.volume_pct) + " of volume"], ["Sybil Wallet Activity", w && w.available ? clamp100(100 - w.fresh.hold_pct * 3) : null, w && w.available ? w.fresh.wallets + " fresh wallets hold " + pct(w.fresh.hold_pct) : "not read"], ["Coordinated Buying", w && w.available ? clamp100(100 - w.clusters.hold_pct * 3) : null, w && w.available ? w.clusters.count + " funder groups hold " + pct(w.clusters.hold_pct) : "not read"], ["Artificial Volume", clamp100(t.real_volume_pct), pct(t.real_volume_pct) + " of volume shows none of the patterns"], ["Insider Distribution", l.insiders || l.bundle ? clamp100(100 - 4 * (((l.insiders && l.insiders.still_hold_pct) || 0) + ((l.bundle && l.bundle.still_hold_pct) || 0))) : null, "bundle and insiders still hold " + pct(((l.insiders && l.insiders.still_hold_pct) || 0) + ((l.bundle && l.bundle.still_hold_pct) || 0))], ["Social Bot Activity", null, "not measured: no social data source"], ["Liquidity Manipulation", lq && lq.available ? (lq.removed ? clamp100(100 - lq.removed * 15) : 100) : null, lq && lq.available ? (lq.removed || 0) + " withdrawals in the main pool" : "not read"], ["MEV Exploitation", t.same_tx_round_trips ? clamp100(100 - t.same_tx_round_trips.volume_pct * 2) : null, t.same_tx_round_trips ? pct(t.same_tx_round_trips.volume_pct) + " bought and sold in one transaction" : "not read"]] : null,
      volume: { reported: m.volume_24h || 0, suspicious: t && t.available ? Math.round(100 - t.real_volume_pct) : 50, estimated: !(t && t.available) },
      social: null,
      daily: (m.history && m.history.daily) || [],
      creatorCoins: cr && cr.available ? cr.coins : null,
      regime: sc.regime, quant: sc.quant, conc: sc.conc,
      pfi: null, fairRaw: { h, l, pn },
      sentinelRaw: { lq, pm, t, w, d, c },
      integrityRaw: { R, m, w, days: ((m.history && m.history.daily) || []).length },
      pnl: pn, wallets: w, launch: l, holdersRaw: h
    };
  }
  const V = () => (DEMO ? null : LAST && LAST.vm);

  // ---------- 01 cover / atlas ----------
  function atlasCover(o, c, R) {
    const t = c.token || {}, old = document.getElementById("pcover"); if (old) old.remove();
    const on = { wallets: !!R.wallets, quant: !!(c.market && c.market.history), liquidity: !!(c.diligence && (c.diligence.exit || c.diligence.executable_exit)), security: !!(c.contract && c.contract.findings), risk: true, social: false, survival: !!(R.creator && R.creator.creator && R.creator.creator.available), fairness: !!(c.holders && c.holders.rows) };
    const dims = [["Wallets", "wallets"], ["Liquidity", "liquidity"], ["Security", "security"], ["Risk", "risk"], ["Social", "social"], ["Survival", "survival"], ["Fairness", "fairness"], ["Quant", "quant"]].map(([lb, k]) => ({ label: lb, on: on[k], text: k === "social" ? "not measured: no licensed social data yet" : "" }));
    $("report").insertAdjacentHTML("afterbegin", '<div class="pcover" id="pcover"><div class="pc-left"><div class="eyebrow">POEF / INTELLIGENCE</div><h1 class="pc-title">' + esc(t.name || short(c.address)) + (t.symbol ? " <span>" + esc(t.symbol) + "</span>" : "") + '</h1><p class="pc-sub">Token intelligence report · ' + esc(c.chain || "solana") + " · " + esc(o.tier_name || "Full investigation") + '</p><div class="pc-big"><span>EVIDENCE.</span><span>SCIENCE.</span><span>FAIRNESS.</span></div><p class="pc-tag">Know the risk. See beyond the price.</p><p class="pc-meta mono">' + esc(c.address) + "<br>Read " + date(new Date().toISOString()) + (c.read_at && c.read_at.slot ? " · slot " + num(c.read_at.slot) : "") + " · MCIR 1.0</p></div><div class=\"pc-right\">" + A.atlas(dims) + '</div><footer class="pfoot"><span>LANDINGPAD.FUN × POEF.IO &nbsp;|&nbsp; VISUAL SYSTEM V2.0 &nbsp;|&nbsp; ' + (DEMO ? "STATIC DESIGN REFERENCE" : "LIVE DATA") + "</span><b>01</b></footer></div>");
  }
  function cover() { /* the atlas cover replaces the plain one */ }

  // ---------- 04 + 20 command center ----------
  function command() {
    const v = DEMO ? FIX : V(); if (!v) return;
    const s30 = DEMO ? null : (v.daily || []).slice(-30);
    body("command", DEMO_NOTE + '<div class="cc-top"><div class="kpis k4">' + [["Price", usd(v.price)], ["Market cap", usd(v.mcap)], ["Liquidity", usd(v.liq)], ["24H volume", usd(v.vol24)], ["Holders", num(v.holders)], ["Organic volume", v.organic == null ? "n/m" : pct0(v.organic)], ["Data confidence", (v.conf == null ? "–" : v.conf) + "/100"], ["Hard risk gate", gateTag(v.gate)]].map(([k, x]) => '<div class="kpi"><span>' + esc(k) + "</span><b>" + x + "</b></div>").join("") + "</div>" + ring(v.mcis, "MCIS SCORE") + "</div>" +
      two(DEMO ? A.lines(["D1", "D2", "D3", "D4", "D5", "D6", "D7"], [{ name: "MCIS", color: C.green, values: [40, 55, 48, 76, 65, 92, 100] }], { min: 40, max: 100 }) : s30 && s30.length > 1 ? A.lines(s30.map((x) => x[0].slice(5)), [{ name: "Price (USD)", color: C.green, values: s30.map((x) => x[1]) }], { title: "Price, last 30 days", fy: (x) => usd(x) }) : '<div class="a-panel"><p class="muted">Not enough daily prices.</p></div>',
        A.track(v.cc.map(([lb, x]) => ({ label: lb, value: x, text: x == null ? "not measured" : Math.round(x) + "/100", tip: lb + ": " + (x == null ? "not measured, left out of MCIS" : x + "/100 · method in the scoring model below") })), {}), "cc") +
      cap(DEMO ? "Illustrative data only. Production values require verified sources and validation." : "Scores are PoEF engineering scores from this report's data, not validated probabilities. Prices: CoinGecko on-chain; holders: Solana token accounts; organic volume: share of recent trades showing none of the manipulation patterns."));
  }
  // ---------- 21 price timeframe selector: four small multiples and an interactive candlestick chart ----------
  function priceView() {
    const v = DEMO ? FIX : V(); if (!v) return;
    if (DEMO) { body("price", DEMO_NOTE + '<div class="a-two even">' + Object.entries(FIX.series).map(([k, s]) => A.lines(["1", "2", "3", "4", "5", "6"], [{ name: k, color: C.green, values: s }], { min: 0, max: 26, h: 200, caption: k })).join("") + "</div>" + cap("Price axis in units of $0.0001. Illustrative data only.")); return; }
    const cd = v.candles || {};
    const sets = { "1H": (cd.minute5 || []).slice(-12), "24H": (cd.hour || []).slice(-24), "7D": (cd.hour || []).slice(-168), "30D": (cd.day || []).slice(-30) };
    if (!Object.values(sets).some((x) => x.length > 1)) { body("price", '<p class="muted">Candles were not read for this report' + (cd.why ? ": " + esc(cd.why) : "") + ". The daily history is in the market section.</p>"); return; }
    const lab = (k, ts) => { const dt = new Date(ts * 1000).toISOString(); return k === "30D" ? dt.slice(5, 10) : k === "7D" ? dt.slice(5, 13).replace("T", " ") + "h" : dt.slice(11, 16); };
    const small = Object.entries(sets).map(([k, s]) => s.length > 1 ? A.lines(s.map((x) => lab(k, x[0])), [{ name: k, color: C.green, values: s.map((x) => x[4]) }], { h: 200, fy: (x) => usd(x), caption: k + " · " + s.length + " candles" }) : '<div class="a-panel"><p class="muted">' + k + ": no candles</p></div>").join("");
    body("price", '<div class="a-two even">' + small + "</div>" +
      '<h3 class="a-h3">Candlestick chart</h3><div class="lab tf"><div class="btns">' + Object.keys(sets).map((k, i) => '<button type="button" class="chip" data-tf="' + k + '" aria-pressed="' + (k === "24H" ? "true" : "false") + '">' + k + "</button>").join("") + '<button type="button" class="chip" data-act="full">Full screen</button><button type="button" class="chip" data-act="png">Export SVG</button></div><label>Candles shown<output id="tfn"></output><input type="range" id="tfz" min="6" max="168" value="24"></label><div id="candle"></div></div>' +
      cap(esc(cd.source || "CoinGecko on-chain OHLCV") + ". Hover a candle for open, high, low, close and volume; the slider zooms; markers show pumps and liquidity withdrawals found in this report."));
    let tf = "24H";
    const draw = () => { const all = sets[tf] || [], n = Math.min(all.length, +$("tfz").value), s = all.slice(-n); $("tfz").max = Math.max(6, all.length); $("tfn").textContent = s.length; $("candle").innerHTML = candles(s, tf, lab); };
    document.querySelectorAll(".tf [data-tf]").forEach((b) => b.addEventListener("click", () => { tf = b.dataset.tf; document.querySelectorAll(".tf [data-tf]").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false")); $("tfz").value = sets[tf].length; draw(); }));
    $("tfz").addEventListener("input", draw);
    document.querySelector('.tf [data-act="full"]').addEventListener("click", () => { const el = $("candle"); (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el); });
    document.querySelector('.tf [data-act="png"]').addEventListener("click", () => { const svg = $("candle").querySelector("svg"); if (!svg) return; const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([svg.outerHTML], { type: "image/svg+xml" })); a.download = "PoEF-" + tf + "-candles.svg"; a.click(); });
    draw();
  }
  function candles(s, tf, lab) {
    if (s.length < 2) return '<p class="muted">Not enough candles.</p>';
    const W = 900, H = 340, L = 70, Rr = 14, T = 14, VB = 60, B = 30, lo = Math.min(...s.map((x) => x[3])), hi = Math.max(...s.map((x) => x[2])), vmax = Math.max(...s.map((x) => x[5])) || 1;
    const Y = (p) => T + (1 - (p - lo) / (hi - lo || 1)) * (H - T - B - VB), cw = (W - L - Rr) / s.length, X = (i) => L + cw * (i + 0.5);
    let g = ""; const ticks = 5; for (let i = 0; i <= ticks; i++) { const p = lo + ((hi - lo) * i) / ticks; g += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + Y(p).toFixed(1) + '" y2="' + Y(p).toFixed(1) + '" stroke="#243047" stroke-width=".7"/><text x="' + (L - 6) + '" y="' + (Y(p) + 4).toFixed(1) + '" text-anchor="end" class="ax">' + esc(usd(p)) + "</text>"; }
    const ev = []; const pm = LAST && LAST.R && LAST.R.pumps && LAST.R.pumps.pumps; if (pm && pm.pumps) pm.pumps.forEach((p) => ev.push([Date.parse(p.peak) / 1000, "Pump +" + num(p.gain_pct) + "% peak", C.red]));
    const lq = LAST && LAST.R && LAST.R.liquidity && LAST.R.liquidity.liquidity; if (lq && lq.list) lq.list.filter((e) => e.kind === "removed").forEach((e) => ev.push([Date.parse(e.at) / 1000, "Liquidity withdrawn " + usd(e.value_usd), C.amber]));
    s.forEach((k, i) => { const up = k[4] >= k[1], col = up ? C.green : C.red, x = X(i), bw = Math.max(1, cw * 0.62);
      g += '<g class="mark"' + ' data-tip="' + esc(lab(tf, k[0]) + " · O " + usd(k[1]) + " H " + usd(k[2]) + " L " + usd(k[3]) + " C " + usd(k[4]) + " · vol " + usd(k[5])) + '"><rect x="' + (x - cw / 2).toFixed(1) + '" y="' + T + '" width="' + cw.toFixed(1) + '" height="' + (H - T - B) + '" fill="transparent"/><line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + Y(k[2]).toFixed(1) + '" y2="' + Y(k[3]).toFixed(1) + '" stroke="' + col + '"/><rect x="' + (x - bw / 2).toFixed(1) + '" y="' + Math.min(Y(k[1]), Y(k[4])).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1, Math.abs(Y(k[1]) - Y(k[4]))).toFixed(1) + '" fill="' + col + '"/><rect x="' + (x - bw / 2).toFixed(1) + '" y="' + (H - B - (k[5] / vmax) * (VB - 8)).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + ((k[5] / vmax) * (VB - 8)).toFixed(1) + '" fill="' + C.blue + '" opacity=".55"/></g>'; });
    const step = (s[s.length - 1][0] - s[0][0]) / Math.max(1, s.length - 1);
    ev.forEach(([ts, txt, col]) => { if (ts < s[0][0] - step / 2 || ts > s[s.length - 1][0] + step / 2) return; const i = Math.round((ts - s[0][0]) / step), x = X(Math.max(0, Math.min(s.length - 1, i))); g += '<g class="mark" data-tip="' + esc(txt) + '"><line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + col + '" stroke-dasharray="4 4"/><circle cx="' + x.toFixed(1) + '" cy="' + (T + 6) + '" r="5" fill="' + col + '"/></g>'; });
    const every = Math.ceil(s.length / 8); s.forEach((k, i) => { if (i % every) return; g += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" class="ax">' + esc(lab(tf, k[0])) + "</text>"; });
    return '<div class="a-panel"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="candlestick chart ' + tf + '" xmlns="http://www.w3.org/2000/svg" style="background:#101827">' + g + "</svg></div>";
  }
  // ---------- 05 token digital DNA: helix with nodes that open the matching section ----------
  function dna(c) {
    const t = c.token || {}, l = c.launch || {}, d = c.diligence || {}, m = c.market || {}, h = c.holders || {}, f = (c.contract && c.contract.findings) || [], fx = (id) => f.find((x) => x.id === id);
    const rows = DEMO ? [["Identity", "Chain + mint", "illustrative", "Verified", "price"], ["Security", "Mint authority", "Disabled", "Verified", "rug"], ["Ownership", "Holder snapshot", "8,426 holders", "Estimated", "forensics"], ["Liquidity", "Pool reserves", "$340K", "Observed", "exit"], ["Behavior", "Wallet links", "clusters", "Inferred", "manipulation"], ["Fairness", "PFI", "65", "Research", "fairness"], ["Survival", "Economic activity", "active", "Research", "survival"]] : [
      ["Identity", "Chain + mint", esc((c.chain || "solana") + " · ") + tok(c.address), "Verified", "command"],
      ["Identity", "Name / symbol", esc((t.name || "–") + (t.symbol ? " · " + t.symbol : "")), "Verified", "command"],
      ["Security", "Mint authority", esc(fx("supply.mint") ? (fx("supply.mint").severity === "pass" ? "Disabled" : "Active") : "not read"), fx("supply.mint") ? "Verified" : "Unavailable", "rug"],
      ["Security", "Freeze authority", esc(fx("control.freeze") ? (fx("control.freeze").severity === "pass" ? "Disabled" : "Active") : "not read"), fx("control.freeze") ? "Verified" : "Unavailable", "rug"],
      ["Security", "Upgrade authority", "not applicable: " + esc(t.program || "SPL token") + " program", "Verified", "rug"],
      ["Supply", "Total supply", num(t.supply), "Verified", "holders"],
      ["Ownership", "Holder snapshot", num(h.holders) + " holders · top 10 hold " + pct(h.people_top10_pct), h.complete === false ? "Estimated" : "Verified", "forensics"],
      ["Developer", "Creator", l.creator ? acct(l.creator) : "–", l.creator ? "Verified" : "Unavailable", "cohorts"],
      ["Liquidity", "Pool reserves", usd(m.liquidity_usd) + " in " + num(m.pools) + " pools", "Observed", "exit"],
      ["Behavior", "Wallet links", "shared funders and fresh wallets", "Inferred", "manipulation"],
      ["History", "Launch", esc((l.creation_block && l.creation_block[0] && l.creation_block[0].source) || "–") + " · " + (l.created_at ? date(l.created_at) : "–"), l.created_at ? "Verified" : "Unavailable", "launch"],
      ["Fairness", "PFI", "see the fairness center", "Research", "fairness"],
      ["Survival", "Economic activity", d.activity ? num(d.activity.buyers) + " buyers, " + num(d.activity.sellers) + " sellers in 24 h" : "–", "Observed", "survival"],
      ["Social", "Community, narrative", "not measured", "Not measured", "community"]];
    body("dna", DEMO_NOTE + '<div class="dna">' + A.helix(rows.length) + A.table(["Dimension", "Field", "Value", "State", ""], rows.map((r) => [esc(r[0]), esc(r[1]), r[2], stateTag(r[3]), '<a href="#s-' + r[4] + '" class="small">open</a>'])) + "</div>" +
      cap("Identity is the chain and the contract address, never the name. Verified: read from the chain. Observed: from a data provider. Estimated: computed with a stated method. Inferred: a pattern, not proof. Research: method under validation."));
  }
  // ---------- 06 + 22 security matrix and rug risk ----------
  function rug() {
    const v = DEMO ? FIX : V(); if (!v) return;
    body("rug", DEMO_NOTE + two(A.table(["Check", "Status"], v.security.map((r) => [esc(r[0]), esc(r[1])])), A.track(v.signals.map(([lb, x]) => ({ label: lb, value: x, text: x == null ? "not measured" : String(x) })), { caption: "0–100; 100 means no sign of that risk was found." }) + '<p class="a-cap">Gate: ' + gateTag(v.gate) + " · CLEAR / CAUTION / CRITICAL / BLOCKED / UNKNOWN. BLOCKED is an assessment state, never a freeze of anyone's assets.</p>") +
      cap("Signal severity is not a calibrated fraud probability. A successful sell quote does not guarantee future sellability."));
  }
  // ---------- 07 + 23 wallet forensics and the cluster explorer ----------
  function forensics() {
    const v = DEMO ? FIX : V(); let nodes = [], links = [];
    if (DEMO) { nodes = FIX.nodes.map(([id, kind, p]) => ({ id, label: id, kind, pct: p })); }
    else if (V()) {
      const x = V(), h = x.holdersRaw || {}, l = x.launch || {}, w = x.wallets, pn = x.pnl, sm = new Set((pn && pn.smart_money) || []), kindOf = {};
      (l.bundle && l.bundle.list || []).forEach((b) => { kindOf[b.wallet] = "bundler"; }); (l.snipers && l.snipers.list || []).forEach((b) => { kindOf[b.wallet] = kindOf[b.wallet] || "sniper"; }); (l.insiders && l.insiders.list || []).forEach((b) => { kindOf[b.wallet] = kindOf[b.wallet] || "insider"; });
      (h.rows || []).slice(0, 14).forEach((r, i) => { const k = r.kind !== "wallet" ? "lp" : r.owner === l.creator ? "dev" : sm.has(r.owner) ? "smart" : kindOf[r.owner] || (i < 12 ? "whale" : "retail"); nodes.push({ id: r.owner, label: k === "lp" ? "LP" : k === "dev" ? "DEV" : (k === "smart" ? "S" : "W") + (i + 1), kind: k, pct: r.pct, wallet: r.owner, why: r.kind }); });
      if (l.creator && !nodes.some((n) => n.id === l.creator)) nodes.push({ id: l.creator, label: "DEV", kind: "dev", pct: l.creator_holds_pct || 0, wallet: l.creator });
      const rest = Math.max(0, 100 - (h.people_top100_pct || 0) - (h.pools_pct || 0)); nodes.push({ id: "retail", label: "Retail", kind: "retail", pct: rest, why: (num(h.holders) || "") + " holders outside the top 100" });
      if (w && w.available) w.clusters.list.forEach((cl) => { for (let i = 1; i < cl.wallets.length; i++) links.push([cl.wallets[0], cl.wallets[i], "shared funder " + short(cl.funder)]); });
    } else return;
    const kinds = [["all", "All"], ["dev", "Developer"], ["whale", "Whales"], ["retail", "Retail"], ["lp", "Liquidity"], ["smart", "Smart money"], ["sniper", "Snipers"], ["insider", "Insiders"], ["bundler", "Bundlers"]];
    const col = { dev: C.red, whale: C.gold, retail: C.blue, lp: C.green, smart: C.violet, sniper: C.amber, insider: C.amber, bundler: C.red };
    const grp = (k) => nodes.filter((n) => n.kind === k).reduce((a, n) => a + (n.pct || 0), 0);
    const donutSegs = [["Developer", "dev"], ["Whales", "whale"], ["Liquidity", "lp"], ["Retail", "retail"], ["Smart money", "smart"], ["Launch cohorts", "sniper"]].map(([lb, k]) => ({ label: lb, value: k === "sniper" ? grp("sniper") + grp("insider") + grp("bundler") : grp(k), color: col[k] })).filter((s) => s.value > 0).map((s) => Object.assign(s, { text: pct0(s.value) }));
    body("forensics", DEMO_NOTE + '<div class="lab"><div class="btns" id="wfilt">' + kinds.map((k, i) => '<button type="button" class="chip" data-k="' + k[0] + '" aria-pressed="' + (i ? "false" : "true") + '">' + k[1] + "</button>").join("") + "</div>" + two('<div class="a-panel graphbox" id="wgraph"></div><div class="wallet-detail" id="wdet">Select a wallet. Drag nodes to rearrange; links are inferred, not proof of shared ownership.</div>', A.donut(donutSegs, { title: "Supply by group", caption: "Share of the supply by group." })) + "</div>" +
      '<p class="a-cap">' + donutSegs.map((s) => s.label + " " + s.text).join(" &nbsp;|&nbsp; ") + "</p>" + cap("Inferred links do not prove common ownership. Groups come from the holder snapshot, the launch blocks and the profit section."));
    const W = 640, H = 470, cx = W / 2, cy = H / 2; let filt = "all";
    nodes.forEach((n, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / nodes.length, r = n.kind === "retail" ? 105 : 150 + (i % 2) * 42; n.x = cx + r * Math.cos(a); n.y = cy + r * Math.sin(a) * 0.86; });
    const svgNS = "http://www.w3.org/2000/svg", box = $("wgraph");
    const draw = () => {
      const on = (n) => filt === "all" || n.kind === filt;
      box.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" xmlns="' + svgNS + '"><g id="wl">' + nodes.map((n) => '<line x1="' + cx + '" y1="' + cy + '" x2="' + n.x.toFixed(1) + '" y2="' + n.y.toFixed(1) + '" stroke="' + (on(n) ? col[n.kind] : "#2B3647") + '" stroke-width="1"/>').join("") +
        links.map(([a, b, why]) => { const A1 = nodes.find((n) => n.id === a), B1 = nodes.find((n) => n.id === b); return A1 && B1 ? '<line x1="' + A1.x.toFixed(1) + '" y1="' + A1.y.toFixed(1) + '" x2="' + B1.x.toFixed(1) + '" y2="' + B1.y.toFixed(1) + '" stroke="' + C.amber + '" stroke-dasharray="5 4" stroke-width="1.4"><title>' + esc(why) + "</title></line>" : ""; }).join("") +
        '</g><rect x="' + (cx - 42) + '" y="' + (cy - 18) + '" width="84" height="36" rx="18" fill="#172233"/><text x="' + cx + '" y="' + (cy + 5) + '" text-anchor="middle" class="gt">TOKEN</text>' +
        nodes.map((n, i) => { const r = 15 + Math.min(16, Math.sqrt(n.pct || 0) * 4.5); return '<g class="node" data-i="' + i + '" transform="translate(' + n.x.toFixed(1) + "," + n.y.toFixed(1) + ')"><circle r="' + r.toFixed(1) + '" fill="' + (on(n) ? col[n.kind] : "#2B3647") + '"/><text y="-1" text-anchor="middle" class="gn"' + (on(n) ? "" : ' style="fill:#9AA8BB"') + ">" + esc(n.label) + '</text><text y="11" text-anchor="middle" class="gs"' + (on(n) ? "" : ' style="fill:#9AA8BB"') + ">" + esc(pct0(n.pct)) + "</text></g>"; }).join("") + "</svg>";
      let drag = null; const svg = box.querySelector("svg"), pt = (e) => { const r = svg.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H]; };
      svg.querySelectorAll(".node").forEach((g) => { g.addEventListener("pointerdown", (e) => { drag = +g.dataset.i; g.setPointerCapture(e.pointerId); select(nodes[drag]); }); g.addEventListener("pointermove", (e) => { if (drag == null) return; const [x, y] = pt(e); nodes[drag].x = Math.max(20, Math.min(W - 20, x)); nodes[drag].y = Math.max(20, Math.min(H - 20, y)); g.setAttribute("transform", "translate(" + nodes[drag].x.toFixed(1) + "," + nodes[drag].y.toFixed(1) + ")"); }); g.addEventListener("pointerup", () => { if (drag != null) { drag = null; draw(); } }); });
    };
    const select = (n) => { const x = V(), pr = x && x.pnl && x.pnl.rows && x.pnl.rows.find((r) => r.wallet === n.wallet), fr = x && x.wallets && x.wallets.rows && x.wallets.rows.find((r) => r.wallet === n.wallet);
      $("wdet").innerHTML = "<b>" + esc(n.label) + "</b> · " + esc(n.kind) + " · " + pct0(n.pct) + " of the supply" + (n.wallet ? " · " + acct(n.wallet) : "") + (fr ? " · first funded by " + (fr.funder ? acct(fr.funder) : "–") + (fr.first_seen ? ", first seen " + date(fr.first_seen) : "") : "") + (pr ? " · P/L " + (pr.pnl_usd == null ? "unknown" : usd(pr.pnl_usd)) + ", holds " + usd(pr.value_now_usd) : "") + (n.why ? " · " + esc(n.why) : ""); };
    document.querySelectorAll("#wfilt .chip").forEach((b) => b.addEventListener("click", () => { filt = b.dataset.k; document.querySelectorAll("#wfilt .chip").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false")); draw(); }));
    draw();
  }
  // ---------- 08 developer, smart money and insiders ----------
  function cohorts() {
    if (DEMO) { body("cohorts", DEMO_NOTE + A.table(["Wallet cohort", "Supply", "Realized P/L", "Evidence state"], FIX.cohorts.map((r) => [esc(r[0]), r[1], r[2], stateTag(r[3])])) + A.bars(FIX.flows.map((x, i) => ({ label: "D" + (i + 1), values: x })), [{ name: "Developer net flow", color: C.green }, { name: "Smart money net flow", color: C.blue }], { fy: (x) => num(x) }) + cap("Cohorts can overlap; do not sum them. Flow units: illustrative $K.")); return; }
    const x = V(); if (!x) return; const R = x.R, c = R.core || {}, l = c.launch || {}, h = c.holders || {}, pn = R.pnl && R.pnl.pnl, sm = new Set((pn && pn.smart_money) || []);
    const pl = (pred) => { if (!pn || !pn.rows) return null; const r = pn.rows.filter(pred).filter((y) => y.pnl_usd != null); return r.length ? r.reduce((a, y) => a + y.pnl_usd, 0) : null; };
    const money = (n) => (n == null ? "Unknown" : (n >= 0 ? "+" : "−") + usd(Math.abs(n)));
    const rows = [["Developer", pct(l.creator_holds_pct), c.diligence && c.diligence.dev_sold_pct != null ? "sold " + pct(c.diligence.dev_sold_pct) + " of launch buy" : "–", money(pl((r) => r.wallet === l.creator)), "Verified"], ["Launch bundle", l.bundle ? pct(l.bundle.still_hold_pct) : "–", l.bundle ? "took " + pct(l.bundle.took_pct) : "–", "Unknown", "Inferred"], ["Snipers", l.snipers ? pct(l.snipers.still_hold_pct) : "–", l.snipers ? "took " + pct(l.snipers.took_pct) : "–", "Unknown", "Inferred"], ["Insiders", l.insiders ? pct(l.insiders.still_hold_pct) : "–", l.insiders ? "got " + pct(l.insiders.received_pct) : "–", "Unknown", "Inferred"], ["Whales (top 10)", pct(h.people_top10_pct), "–", money(pl((r) => /top holder/.test(r.why || ""))), "Observed"], ["Smart money", "–", (pn && pn.smart_money ? pn.smart_money.length : 0) + " wallets", money(pl((r) => sm.has(r.wallet))), "Estimated"], ["Retail", pct(Math.max(0, 100 - (h.people_top100_pct || 0) - (h.pools_pct || 0))), "–", "Unknown", "Incomplete"]];
    const pm = R.pumps && R.pumps.pumps, flows = pm && pm.pumps ? pm.pumps.slice(0, 6).map((p) => ({ label: date(p.start).slice(5, 10), values: [p.large_trades ? Math.round(p.large_trades.net_usd / 1000) : null, p.large_trades ? Math.round((p.large_trades.buy_usd) / 1000) : null] })) : [];
    body("cohorts", A.table(["Wallet cohort", "Supply now", "At launch", "Realized P/L", "Evidence state"], rows.map((r) => r.slice(0, 4).map(esc).concat([stateTag(r[4])]))) +
      (flows.length && flows.some((f) => f.values[0] != null) ? A.bars(flows, [{ name: "Net flow of large trades ($K)", color: C.green }, { name: "Large buys ($K)", color: C.blue }], { title: "Flows by pump", fy: (v) => num(v) }) : "") +
      cap("Cohorts can overlap; do not sum them. P/L covers the wallets followed in the profit section only. Flows: trades over $300 during each pump."));
  }
  // ---------- 09 + 24 liquidity, executable exit and the exit simulator ----------
  function exitView() {
    const v = DEMO ? FIX : V(); if (!v) return; const ee = !DEMO && v.exit.quotes;
    let quoted = "";
    if (ee && ee.quotes) { const q = ee.quotes.filter((x) => x.route), lab = (n) => (n >= 1000 ? n / 1000 + "K" : String(n));
      quoted = two(A.lines(q.map((x) => lab(x.position_usd)), [{ name: "Marked value", color: C.green, values: q.map((x) => x.position_usd) }, { name: "Executable proceeds", color: C.blue, values: q.map((x) => x.net_usd) }], { fy: (y) => usd(y), min: 0 }), A.table(["Position", "Net exit", "Loss %"], ee.quotes.map((x) => [usd(x.position_usd), x.route ? usd(x.net_usd) : "no route", x.route ? pct(x.loss_pct) : "–"]), { right: [1, 2] })) + '<p class="a-cap">' + esc(ee.source) + (ee.read_at ? ", read " + date(ee.read_at) : "") + ". Routes: " + esc([...new Set(ee.quotes.flatMap((x) => x.venues || []))].join(", ")) + ".</p>"; }
    const e = v.exit;
    body("exit", DEMO_NOTE + quoted + '<h3 class="a-h3">Exit liquidity simulator</h3><div class="a-two"><div class="lab" id="xsim"><label>Pool liquidity (both sides)<output data-o="pool"></output><input type="range" data-k="pool" min="20000" max="1000000" step="5000" value="' + Math.min(1000000, Math.max(20000, Math.round(e.pool / 5000) * 5000)) + '"></label><label>Position value<output data-o="position"></output><input type="range" data-k="position" min="1000" max="100000" step="500" value="' + e.position + '"></label><label>Trading fee<output data-o="fee"></output><input type="range" data-k="fee" min="0" max="5" step="0.05" value="' + e.fee + '"></label></div><div id="xout"></div></div>' +
      cap("Constant product x × y = k on a balanced pool: effective input = input × (1 − fee); output = y × effective input ÷ (x + effective input). Excludes MEV, taxes, network fees, reserve changes and multi-route execution." + (DEMO ? "" : " The default pool is this token's main pool; the router quotes above are the production figures, and pools that are not constant-product will differ.")));
    const box = $("xsim"), run = () => { const k = {}; box.querySelectorAll("input").forEach((i) => { k[i.dataset.k] = +i.value; });
      box.querySelector('[data-o="pool"]').textContent = usd(k.pool); box.querySelector('[data-o="position"]').textContent = usd(k.position); box.querySelector('[data-o="fee"]').textContent = k.fee + "%";
      const x = k.pool / 2, y = k.pool / 2, ein = k.position * (1 - k.fee / 100), out = (y * ein) / (x + ein), loss = (1 - out / k.position) * 100, impact = (1 - (x / (x + ein)) ** 2) * 100;
      const maxPos = (() => { let lo = 0, hi = k.pool * 5; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2, ei = m * (1 - k.fee / 100), o = (y * ei) / (x + ei); if (1 - o / m <= 0.1) lo = m; else hi = m; } return lo; })();
      $("xout").innerHTML = '<div class="xbig"><b style="color:' + C.green + '">Executable proceeds ' + usd(out) + '</b><span style="color:' + C.red + '">Loss versus marked value ' + pct(Math.round(loss * 100) / 100) + '</span></div><div class="pbar" style="margin:12px 0"><i style="width:' + (100 - loss).toFixed(2) + "%;background:" + C.green + '"></i><i style="width:' + loss.toFixed(2) + "%;background:" + C.red + '"></i></div>' +
        A.table(["Output", "Value"], [["Trading fee paid", usd(k.position * k.fee / 100)], ["Price impact", pct(Math.round(impact * 100) / 100)], ["Effective exit price vs marked", pct(Math.round((out / k.position) * 10000) / 100)], ["Exit efficiency", pct(Math.round((out / k.position) * 10000) / 100)], ["Pool liquidity left (quote side)", usd(y - out)], ["Largest position losing ≤10%", usd(maxPos)], ["Liquidity-adjusted value", usd(out)]].map((r) => [esc(r[0]), esc(r[1])]), { right: [1] }) + '<p class="a-cap" style="color:' + C.gold + '">Output = y × effective input ÷ (x + effective input)</p>'; };
    box.querySelectorAll("input").forEach((i) => i.addEventListener("input", run)); run();
  }
  // ---------- 10 + 35 + 36 manipulation matrix and organic volume simulator ----------
  function manipulation() {
    const v = DEMO ? FIX : V(); if (!v) return;
    if (!v.manip) { body("manipulation", unavailable({ why: "the trading part was not read" })); return; }
    const m = v.manip.map((r) => ({ label: r[0], value: r[1], text: r[1] == null ? "not measured" : r[1] + "/100", tip: r[0] + ": " + (r[2] || (r[1] == null ? "not measured" : r[1] + "/100")) }));
    const vol = v.volume;
    body("manipulation", DEMO_NOTE + two(A.track(m, { caption: DEMO ? "Severity bars as printed." : "0–100; 100 = no sign of the pattern in the trades read. Hover a bar for its evidence." }), '<div id="ovr"></div>') +
      '<h3 class="a-h3">Organic trading volume simulator</h3><div class="a-two"><div class="lab" id="osim"><label>Reported volume<output data-o="v"></output><input type="range" data-k="v" min="100000" max="10000000" step="50000" value="' + Math.min(10000000, Math.max(100000, Math.round(vol.reported / 50000) * 50000)) + '"></label><label>Suspicious share<output data-o="s"></output><input type="range" data-k="s" min="0" max="100" step="1" value="' + vol.suspicious + '"></label></div><div id="oout"></div></div>' +
      cap("OVR = estimated organic volume ÷ reported volume. " + (DEMO ? "Illustrative data only." : "Defaults: this token's 24-hour volume and the share of recent trades that showed a pattern. Organic volume is an estimate; it cannot be verified directly. Suspicious is not confirmed abuse.")));
    const box = $("osim"), run = () => { const v2 = +box.querySelector('[data-k="v"]').value, s = +box.querySelector('[data-k="s"]').value, org = v2 * (1 - s / 100);
      box.querySelector('[data-o="v"]').textContent = usd(v2); box.querySelector('[data-o="s"]').textContent = s + "%";
      $("oout").innerHTML = '<div class="xbig"><b>Reported volume: ' + usd(v2) + '</b><span style="color:' + C.gold + '">Assumed suspicious share: ' + s + '%</span></div><div class="pbar" style="margin:12px 0"><i style="width:' + (100 - s) + "%;background:" + C.green + '"></i><i style="width:' + s + "%;background:" + C.red + '"></i></div><div class="xbig"><b style="color:' + C.green + '">Estimated organic: ' + usd(org) + '</b><b style="color:' + C.red + '">Assumed suspicious: ' + usd(v2 - org) + "</b><span>OVR " + pct(100 - s) + "</span></div>";
      $("ovr").innerHTML = A.donut([{ label: "Organic", value: org, text: usd(org), color: C.green }, { label: "Suspicious", value: v2 - org, text: usd(v2 - org), color: C.red }], {}); };
    box.querySelectorAll("input").forEach((i) => i.addEventListener("input", run)); run();
  }
  // ---------- 11 + 33 + 34 community, narrative and influencers ----------
  const SOCIAL14 = ["Organic Community Growth", "Social Velocity", "Social Acceleration", "Engagement Authenticity", "Bot Detection", "Sentiment Index", "Narrative Momentum", "Narrative Saturation", "Influencer Dependency", "Community Retention", "Social-to-Buy Conversion", "FOMO Intensity", "Panic Selling Index", "Community Resilience"];
  function community() {
    const list = '<div class="ind14">' + SOCIAL14.map((n, i) => '<div><span>' + String(i + 1).padStart(2, "0") + "</span>" + esc(n) + (DEMO ? "" : '<em>not measured</em>') + "</div>").join("") + "</div>";
    if (DEMO) { body("community", DEMO_NOTE + A.lines(FIX.social.labels, [{ name: "Social attention", color: C.blue, values: FIX.social.attention }, { name: "Price index", color: C.gold, values: FIX.social.price }, { name: "Organic engagement", color: C.green, values: FIX.social.organic }], { min: 0, max: 100 }) + A.table(["Metric", "Example", "Interpretation"], FIX.social.metrics.map((r) => r.map(esc))) + '<h3 class="a-h3">Social and behavioral indicators</h3>' + list + cap("Illustrative data only.")); return; }
    const c = LAST && LAST.R && LAST.R.core, d = c && c.diligence, links = d && d.links;
    body("community", '<div class="a-two"><div class="a-panel" style="padding:24px"><p class="muted" style="margin:0">Social momentum, price index and organic engagement: <b style="color:#EAF0F8">not measured</b>. PoEF has no licensed source of social data connected; a chart here would be invented.</p></div>' + A.table(["Metric", "Value", "State"], [["Published links", links ? links.count + " of 3" : "–", links ? "Observed" : "Unavailable"], ["X link points to", links && links.x_kind ? links.x_kind : "–", links ? "Observed" : "Unavailable"], ["Bot ratio of followers", "–", "Not measured"], ["Influencer dependency", "–", "Not measured"]].map((r) => [esc(r[0]), esc(r[1]), stateTag(r[2])])) + "</div>" +
      '<h3 class="a-h3">Social and behavioral indicators</h3>' + list + cap("These fourteen dimensions are left out of every score rather than guessed. Verified social activity and inferred sentiment will be labelled separately once a source is connected."));
  }
  // ---------- 12 + 25 quantitative risk and the expected value calculator ----------
  function quantView(c, I) {
    const v = DEMO ? FIX : V();
    let left = "";
    if (!DEMO) { const d = c.market && c.market.history && c.market.history.daily, q = I.quant(d);
      if (q) { const px = d.map((x) => x[1]).filter((x) => x > 0), r = []; for (let i = 1; i < px.length; i++) r.push((px[i] / px[i - 1] - 1) * 100);
        const so = r.slice().sort((a, b) => a - b), med = so[Math.floor(so.length / 2)], mean = r.reduce((a, b) => a + b, 0) / r.length, p100 = (x) => (x == null ? "–" : pct(Math.round(x * 1000) / 10));
        left = two(A.hist(r, { caption: "Days by daily return, " + q.days + " daily closes." }), A.table(["Metric", "Value"], [["Average daily return", pct(mean)], ["Median daily return", pct(med)], ["Share of days with a loss", pct((r.filter((x) => x < 0).length / r.length) * 100)], ["Daily volatility", p100(q.sd)], ["Annualised volatility", p100(q.ann_vol)], ["Downside deviation", p100(q.downside)], ["Historical VaR 95, one day", p100(q.var95) + " loss"], ["Expected shortfall 95", p100(q.es95) + " loss"], ["Tail: worst day", p100(q.worst_day) + " loss"], ["Maximum drawdown", p100(q.mdd)], ["Sharpe / Sortino (daily)", num(q.sharpe, 2) + " / " + num(q.sortino, 2)], ["Liquidity-adjusted ($10K exit)", (() => { const ee = c.diligence && c.diligence.executable_exit, q10 = ee && ee.quotes && ee.quotes.find((x) => x.position_usd === 10000); return q10 && q10.route ? pct(q10.loss_pct) + " lost on exit" : "–"; })()], ["Returns in the sample", num(q.n) + (q.reliable ? "" : " (below 30: rough)")]].map((x) => [esc(x[0]), esc(x[1])]), { right: [1] })); } else left = '<p class="muted">Not enough daily prices to measure risk.</p>'; }
    // empirical 7-day outcomes from this token's own closes
    let emp = null; if (!DEMO) { const d = (c.market && c.market.history && c.market.history.daily) || [], px = d.map((x) => x[1]); if (px.length > 14) { const rr = []; for (let i = 7; i < px.length; i++) rr.push((px[i] / px[i - 7] - 1) * 100); const b = [[-Infinity, -70, -90], [-70, -25, -50], [-25, 25, 0], [25, 200, 100], [200, 650, 400], [650, Infinity, 900]]; emp = { n: rr.length, rows: b.map(([lo, hi, ret]) => [ret, Math.round((rr.filter((x) => x >= lo && x < hi).length / rr.length) * 1000) / 10]) }; } }
    body("quant", DEMO_NOTE + left + '<h3 class="a-h3">Probability and expected value calculator</h3><div class="lab" id="evlab"><div class="btns">' + (emp ? '<button type="button" class="chip" data-set="emp" aria-pressed="true">This token\'s past 7-day moves (' + emp.n + ' windows)</button>' : "") + '<button type="button" class="chip" data-set="ex" aria-pressed="' + (emp ? "false" : "true") + '">Illustrative example (PDF)</button></div><label>Investment<output data-o="inv"></output><input type="range" data-k="inv" min="100" max="20000" step="100" value="1000"></label><div id="evtab"></div><div id="evout"></div></div>' +
      cap("Expected return = Σ probability × return. The probabilities are inputs you can edit: either the illustrative example or the frequency of this token's own past 7-day moves. Neither is a validated forecast, and a positive expected value never guarantees a profit."));
    let rows = (emp ? emp.rows : FIX.ev).map((r) => r.slice());
    const box = $("evlab"), tab = () => { $("evtab").innerHTML = '<div class="a-tbl-wrap"><table class="a-tbl"><thead><tr><th>Return</th><th class="r">Probability %</th><th class="r">Terminal value</th></tr></thead><tbody>' + rows.map((r, i) => "<tr><td>" + (r[0] > 0 ? "+" : "") + r[0] + '%</td><td class="r"><input type="number" min="0" max="100" step="0.5" value="' + r[1] + '" data-i="' + i + '"></td><td class="r" data-tv="' + i + '"></td></tr>').join("") + "</tbody></table></div>"; $("evtab").querySelectorAll("input").forEach((x) => x.addEventListener("input", () => { rows[+x.dataset.i][1] = Math.max(0, +x.value || 0); run(); })); run(); };
    const run = () => { const inv = +box.querySelector('[data-k="inv"]').value, tot = rows.reduce((a, r) => a + r[1], 0) || 1, P = rows.map((r) => r[1] / tot);
      box.querySelector('[data-o="inv"]').textContent = usd(inv); rows.forEach((r, i) => { const el = box.querySelector('[data-tv="' + i + '"]'); if (el) el.textContent = usd(inv * (1 + r[0] / 100)); });
      const er = rows.reduce((a, r, i) => a + P[i] * r[0], 0), pl = rows.reduce((a, r, i) => a + (r[0] < 0 ? P[i] : 0), 0) * 100;
      let cum = 0, med = rows[0][0]; for (let i = 0; i < rows.length; i++) { cum += P[i]; if (cum >= 0.5) { med = rows[i][0]; break; } }
      $("evout").innerHTML = '<div class="xbig"><b style="color:' + C.gold + '">EV ' + (er >= 0 ? "+" : "") + num(er, 1) + "% &nbsp;|&nbsp; Loss probability " + num(pl, 1) + "% &nbsp;|&nbsp; Expected value " + usd(inv * (1 + er / 100)) + "</b><span>Expected profit " + usd(inv * er / 100) + " · median return " + (med > 0 ? "+" : "") + med + "%" + (Math.abs(tot - 100) > 0.01 ? " · probabilities entered sum to " + num(tot, 1) + "%, normalised to 100%" : "") + "</span><span>Worst displayed loss " + usd(inv * Math.min(...rows.map((r) => r[0])) / -100) + "; an actual loss can reach 100%.</span></div>"; };
    box.querySelector('[data-k="inv"]').addEventListener("input", run);
    box.querySelectorAll("[data-set]").forEach((b) => b.addEventListener("click", () => { rows = (b.dataset.set === "emp" ? emp.rows : FIX.ev).map((r) => r.slice()); box.querySelectorAll("[data-set]").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false")); tab(); }));
    tab();
  }
  // ---------- 13 + 26 + 27 + 28 Monte Carlo laboratory ----------
  function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
  function simulate(p) { // daily log-returns: normal(drift, vol) + Poisson-style jumps + an absorbing failure state and liquidity decay on exit
    const R0 = rng(p.seed), gauss = () => { let u = 0, v = 0; while (!u) u = R0(); v = R0(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
    const paths = [], term = [], dd = []; let failed = 0;
    for (let k = 0; k < p.n; k++) { let x = p.inv, peak = x, mdd = 0, dead = false; const path = [x];
      for (let t = 1; t <= p.days; t++) { if (!dead) { if (R0() < p.fail) { dead = true; x = 0; } else { let r = p.drift + p.vol * gauss(); if (R0() < p.jumpP) r += Math.log(Math.max(0.01, 1 + p.jumpS)); x *= Math.exp(r); x = Math.min(x, p.inv * 1000); } } peak = Math.max(peak, x); mdd = Math.max(mdd, peak ? 1 - x / peak : 0); path.push(x); }
      if (dead) failed++; const exitV = x * Math.max(0, 1 - p.liq * p.days); term.push(exitV); dd.push(mdd); if (k < 50) paths.push(path); }
    const s = term.slice().sort((a, b) => a - b), q = (f) => s[Math.min(s.length - 1, Math.floor(f * s.length))], mean = term.reduce((a, b) => a + b, 0) / term.length, tail = s.slice(0, Math.max(1, Math.floor(s.length * 0.05)));
    const band = []; for (let t = 0; t <= p.days; t++) { const col = paths.map((pp) => pp[t]).sort((a, b) => a - b); band.push([col[Math.floor(col.length * 0.05)], col[Math.floor(col.length / 2)], col[Math.min(col.length - 1, Math.floor(col.length * 0.95))]]); }
    return { paths, term, band, p5: q(0.05), p50: q(0.5), p95: q(0.95), mean, lossP: term.filter((x) => x < p.inv * 0.9).length / term.length, profitP: term.filter((x) => x > p.inv * 1.1).length / term.length, neutralP: term.filter((x) => x >= p.inv * 0.9 && x <= p.inv * 1.1).length / term.length, es: p.inv - tail.reduce((a, b) => a + b, 0) / tail.length, failP: failed / p.n, mdd50: dd.sort((a, b) => a - b)[Math.floor(dd.length / 2)] };
  }
  function mcPlot(res, p) {
    const W = 900, H = 330, L = 60, Rr = 14, T = 12, B = 28, cap0 = Math.max(p.inv * 5, ...res.band.map((b) => b[2])) , top = Math.min(cap0, p.inv * 5), Y = (v) => T + (1 - Math.min(v, top) / top) * (H - T - B), X = (t) => L + (t / p.days) * (W - L - Rr);
    let g = ""; [0, 0.25, 0.5, 0.75, 1].forEach((f) => { const v = top * f; g += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '" stroke="#243047" stroke-width=".7"/><text x="' + (L - 6) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end" class="ax">' + Math.round(v) + "</text>"; });
    res.paths.forEach((pp) => { const end = pp[pp.length - 1], col = end > p.inv * 1.1 ? C.green : end < p.inv * 0.9 ? C.red : "#8A94A6"; g += '<path d="M' + pp.map((v, t) => X(t).toFixed(1) + " " + Y(v).toFixed(1)).join(" L") + '" fill="none" stroke="' + col + '" stroke-width="1.1" opacity=".85"/>'; });
    [[0, C.red, "P5"], [1, "#EAF0F8", "P50"], [2, C.green, "P95"]].forEach(([k, col, nm]) => { g += '<path d="M' + res.band.map((b, t) => X(t).toFixed(1) + " " + Y(b[k]).toFixed(1)).join(" L") + '" fill="none" stroke="' + col + '" stroke-width="2.6"' + (k === 1 ? ' stroke-dasharray="6 4"' : "") + "><title>" + nm + "</title></path>"; });
    [0, Math.round(p.days / 3), Math.round((2 * p.days) / 3), p.days].forEach((t) => { g += '<text x="' + X(t).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" class="ax">' + t + "d</text>"; });
    return '<div class="a-panel"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Monte Carlo paths">' + g + "</svg></div>";
  }
  let MC = null;
  function monteCarlo() {
    const x = V(), q = x && x.quant;
    const def = DEMO || !q ? Object.assign({}, FIX.mc) : { vol: Math.min(0.6, Math.round(q.sd * 1000) / 1000), drift: -Math.round(Math.min(0.6, q.sd) ** 2 / 2 * 1000) / 1000, jumpP: 0.03, jumpS: -0.5, liq: 0.002, fail: 0.004 };
    const ctl = [["inv", "Initial investment ($)", 100, 20000, 100, 1000], ["vol", "Daily volatility", 0.01, 0.8, 0.005, def.vol], ["drift", "Daily drift (log)", -0.2, 0.05, 0.001, def.drift], ["jumpP", "Jump probability per day", 0, 0.3, 0.005, def.jumpP], ["jumpS", "Jump severity", -0.95, 1, 0.05, def.jumpS], ["liq", "Liquidity deterioration per day", 0, 0.02, 0.001, def.liq], ["fail", "Failure probability per day", 0, 0.05, 0.001, def.fail], ["n", "Simulations", 50, 5000, 50, 1000], ["seed", "Random seed", 1, 9999, 1, 42]];
    body("mc", DEMO_NOTE + '<div class="lab" id="mclab"><div class="btns">' + ["7", "30", "90"].map((d) => '<button type="button" class="chip" data-days="' + d + '" aria-pressed="' + (d === "30" ? "true" : "false") + '">' + d + " days</button>").join("") + '<button type="button" class="chip" data-reset="1">Reset</button></div><div class="mcgrid">' + ctl.map(([k, lb, mn, mx, st, v]) => '<label>' + esc(lb) + '<output data-o="' + k + '"></output><input type="range" data-k="' + k + '" min="' + mn + '" max="' + mx + '" step="' + st + '" value="' + v + '"></label>').join("") + '</div></div><div id="mcplot"></div><div id="mcout"></div>' +
      cap("Synthetic paths under the assumptions above: normal daily log-returns plus jumps, an absorbing failure state (value goes to zero) and liquidity decay applied on exit. Fifty paths are drawn; outputs use every simulation. " + (DEMO ? "Illustrative." : "Default volatility is this token's measured daily volatility; drift is set to −σ²/2 so the expected price, before jumps and failure, stays where it is (no trend assumed). ") + " This is not a calibrated forecast."));
    const box = $("mclab"); let days = 30;
    const run = () => { const p = { days }; box.querySelectorAll("input").forEach((i) => { p[i.dataset.k] = +i.value; box.querySelector('[data-o="' + i.dataset.k + '"]').textContent = i.dataset.k === "inv" ? usd(+i.value) : ["n", "seed"].includes(i.dataset.k) ? i.value : ["vol", "drift", "jumpP", "jumpS", "liq", "fail"].includes(i.dataset.k) ? num(+i.value * 100, 2) + "%" : i.value; });
      const res = simulate(p); MC = { res, p }; $("mcplot").innerHTML = mcPlot(res, p);
      const bins = 12, mx = Math.min(p.inv * 5, Math.max(...res.term)) || 1, cnt = Array(bins).fill(0); res.term.forEach((v) => { cnt[Math.min(bins - 1, Math.floor((Math.min(v, mx) / mx) * bins))]++; });
      $("mcout").innerHTML = two(A.bars(cnt.map((c0, i) => ({ label: i % 2 ? "" : usd((mx * i) / bins).replace(/\.\d+(?=[KM]?$)/, ""), values: [c0] })), [{ name: "simulations", color: C.violet }], { title: "Terminal value", caption: "Terminal value after exit costs, all " + p.n + " simulations.", h: 260 }),
        A.table(["Output", "Value"], [["Median trajectory end (P50)", usd(res.p50)], ["P5 / P95", usd(res.p5) + " / " + usd(res.p95)], ["Mean terminal value", usd(res.mean)], ["Expected return (simulated)", pct(Math.round((res.mean / p.inv - 1) * 1000) / 10)], ["Share of paths losing >10%", pct(Math.round(res.lossP * 1000) / 10)], ["Share of paths gaining >10%", pct(Math.round(res.profitP * 1000) / 10)], ["Expected shortfall, worst 5%", usd(res.es) + " loss"], ["Median maximum drawdown", pct(Math.round(res.mdd50 * 1000) / 10)], ["Paths that failed (absorbed at zero)", pct(Math.round(res.failP * 1000) / 10)]].map((r) => [esc(r[0]), esc(r[1])]), { right: [1] }));
      outcomes(); };
    box.querySelectorAll("input").forEach((i) => i.addEventListener("input", run));
    box.querySelectorAll("[data-days]").forEach((b) => b.addEventListener("click", () => { days = +b.dataset.days; box.querySelectorAll("[data-days]").forEach((y) => y.setAttribute("aria-pressed", y === b ? "true" : "false")); run(); }));
    box.querySelector("[data-reset]").addEventListener("click", () => { box.querySelectorAll("input").forEach((i) => { const c0 = ctl.find((y) => y[0] === i.dataset.k); i.value = c0[5]; }); run(); });
    run();
  }
  // ---------- 45 outcome probability explorer ----------
  function outcomes() {
    if (!sec("outcomes")) return;
    let rows;
    if (DEMO) rows = Object.entries(FIX.outcomes);
    else { if (!MC) return; rows = [7, 30, 90].map((d) => { const r = simulate(Object.assign({}, MC.p, { days: d, n: Math.min(MC.p.n, 1500) })); return [d + "D", [Math.round(r.lossP * 100), Math.round(r.neutralP * 100), 100 - Math.round(r.lossP * 100) - Math.round(r.neutralP * 100)]]; }); }
    body("outcomes", DEMO_NOTE + rows.map(([k, v]) => '<div class="prow"><span style="color:' + C.gold + ';font-weight:700">' + k + '</span><div class="pbar" style="height:30px">' + [[v[0], C.red, "loss"], [v[1], "#7A8496", "neutral"], [v[2], C.green, "profit"]].map(([x, col, nm]) => '<i style="width:' + x + "%;background:" + col + '"' + tip(k + " " + nm + ": " + x + "%") + ">" + (x >= 5 ? x + "%" : "") + "</i>").join("") + "</div></div>").join("") +
      '<p class="a-cap">Red: loss (worse than −10%) &nbsp;|&nbsp; Gray: neutral (±10%) &nbsp;|&nbsp; Green: profit (better than +10%). Each row sums to 100%.</p>' +
      cap(DEMO ? "Illustrative data only." : "Computed from the Monte Carlo laboratory with its current assumptions, for 7, 30 and 90 days. Change the assumptions there and these bars follow. Synthetic, not a calibrated forecast: PoEF publishes no validated outcome probabilities yet."));
  }
  // ---------- 14 + 29 + 37 survival, regime and market lifecycle ----------
  function survival() {
    if (DEMO) { body("survival", DEMO_NOTE + two(A.lines(FIX.survival.x.map(String), FIX.survival.curves.map(([n, col, v]) => ({ name: n, color: col, values: v })), { min: 0, max: 100 }), A.table(["Regime", "Example probability"], FIX.regimes.map((r) => r.map(esc)))) + cap("Illustrative data only.")); return; }
    const x = V(); const coins = x && x.creatorCoins;
    let km = "";
    if (coins && coins.length >= 5) {
      const now = Date.now(), H = 3600000, grid = [0, 1, 6, 24, 72, 168, 720];
      const obs = coins.filter((c0) => c0.created && c0.last_activity).map((c0) => { const t = (Date.parse(c0.last_activity) - Date.parse(c0.created)) / H, alive = now - Date.parse(c0.last_activity) < 24 * H; return { t: Math.max(0, t), event: !alive, grad: !!c0.graduated }; });
      const kmf = (o) => { const S = []; grid.forEach((g) => { let s = 1; const ts = [...new Set(o.filter((y) => y.event && y.t <= g).map((y) => y.t))].sort((a, b) => a - b); ts.forEach((tt) => { const atRisk = o.filter((y) => y.t >= tt).length, d = o.filter((y) => y.event && y.t === tt).length; if (atRisk) s *= 1 - d / atRisk; }); S.push(Math.round(s * 1000) / 10); }); return S; };
      const g1 = obs.filter((o) => o.grad), g0 = obs.filter((o) => !o.grad), series = [{ name: "All tokens from this creator (" + obs.length + ")", color: C.amber, values: kmf(obs) }];
      if (g1.length >= 3) series.push({ name: "Graduated (" + g1.length + ")", color: C.green, values: kmf(g1) }); if (g0.length >= 3) series.push({ name: "Not graduated (" + g0.length + ")", color: C.red, values: kmf(g0) });
      km = A.lines(["0", "1h", "6h", "1d", "3d", "7d", "30d"], series, { min: 0, max: 100, fv: (v) => v + "%" }) + '<p class="a-cap">Kaplan–Meier estimate over the creator\'s past tokens: survival = still traded; a token counts as dead after 24 hours without activity, and tokens active in the last 24 hours are censored.</p>';
    } else km = '<div class="a-panel" style="padding:20px"><p class="muted" style="margin:0">Fewer than five past tokens from this creator: no survival curve.</p></div>';
    const r = x ? x.regime : { label: "Unknown", why: "" }, all = [["Discovery", "first days after launch"], ["Accumulation", "flat price, steady buyers"], ["Expansion", "up more than 50% in 7 days"], ["Euphoria", "a pump peaked in the last 3 days, price near it"], ["Distribution", "recent pump, price 20% or more below the peak"], ["Decline", "down more than 30% in 7 days"], ["Collapse", "more than 90% below the high"], ["Range", "within ±30% over 7 days"]];
    body("survival", two(km, A.table(["Regime", "Rule", "Now"], all.map(([n, why]) => ({ hi: n === r.label, cells: [esc(n), esc(why), n === r.label ? '<span class="tag gold">NOW</span>' : ""] })))) +
      '<p style="margin:10px 0 0">Current regime: <b style="color:' + C.gold + '">' + esc(r.label) + "</b> · " + esc(r.why || "") + "</p>" + cap("Regimes come from fixed rules over prices and pumps, not a trained model; regime probabilities are not published until validated."));
  }
  function regimeView() { // 37 market lifecycle: the conceptual path, with this token's regime marked
    const labels = ["Discovery", "", "", "Accumulation", "", "", "Expansion", "", "", "Euphoria", "", "", "Distribution", "", "", "Collapse", "", "", "Survival"], path = [10, 12, 11, 18, 15, 24, 20, 35, 30, 48, 42, 70, 60, 90, 78, 100, 85, 92, 68, 75, 45, 52, 18, 25, 12, 20, 15, 23];
    const st = ["Discovery", "Accumulation", "Expansion", "Euphoria", "Distribution", "Collapse", "Survival"], lb = path.map((_, i) => (i % 4.5 < 1 ? st[Math.round(i / 4.5)] || "" : ""));
    const r = DEMO ? FIX.regime : V() ? V().regime : { label: "Unknown" };
    body("regime", DEMO_NOTE + A.lines(lb, [{ name: "Conceptual price", color: C.gold, values: path }], { min: 0, max: 100, title: "Market lifecycle", allLabels: true, h: 280 }) +
      '<div class="lifecycle">' + ["Discovery", "Accumulation", "Expansion", "Euphoria", "Distribution", "Collapse", "Survival or recovery"].map((n) => '<span class="' + (r.label === n || (n === "Collapse" && r.label === "Decline") ? "on" : "") + '">' + esc(n) + "</span>").join("") + "</div>" +
      cap("A conceptual path, not this token's prices. Not every token passes through these stages; recovery and economic death are separate outcomes. " + (DEMO ? "" : "This token's rule-based regime: " + esc(r.label) + ".")));
  }
  // ---------- 15 + 30 fairness center and fairness intelligence ----------
  function fairnessView(c, I) {
    if (DEMO) { body("fairness", DEMO_NOTE + '<div class="a-two">' + '<div>' + FIX.fair.groups.map(([g, o, p]) => '<div class="fg"><span>' + esc(g) + '</span><div><i style="width:' + o + "%;background:" + C.blue + '"></i><b>' + o + '%</b></div><div><i style="width:' + p + "%;background:" + C.gold + '"></i><b>' + p + "%</b></div></div>").join("") + '<p class="a-cap">Blue: ownership &nbsp;|&nbsp; Gold: share of positive profits</p></div>' + ring(FIX.fair.pfi, "PFI / 100") + "</div>" + two(A.bars(FIX.fair.groups.map(([g, o, p]) => ({ label: g, values: [o, p] })), [{ name: "Ownership %", color: C.blue }, { name: "Positive profits %", color: C.gold }], {}), A.lorenz(FIX.fair.lorenz)) + cap("Illustrative data only.")); return; }
    const k = I.concentration(c.holders && c.holders.rows), h = c.holders || {}, l = c.launch || {};
    if (!k) { body("fairness", '<p class="muted">Too few wallets were read to measure concentration.</p>'); return; }
    const comp = [["Spread of holdings (1 − HHI × 10)", clamp100(100 - k.hhi * 1000)], ["Equality among the largest wallets (1 − Gini)", clamp100(100 - k.gini * 100)], ["Ten largest wallets hold little", h.people_top10_pct == null ? null : clamp100(100 - h.people_top10_pct * 2)], ["Launch fairness (bundles and snipers now)", l.bundle ? clamp100(100 - 4 * ((l.bundle.still_hold_pct || 0) + ((l.snipers && l.snipers.still_hold_pct) || 0))) : null], ["Insider advantage (creator holding)", l.creator_holds_pct == null ? null : clamp100(100 - l.creator_holds_pct * 5)], ["Execution fairness", null], ["Information fairness", null], ["Exit fairness ($10K exit efficiency)", (() => { const ee = c.diligence && c.diligence.executable_exit, q10 = ee && ee.quotes && ee.quotes.find((x) => x.position_usd === 10000); return q10 && q10.route ? clamp100(100 - q10.loss_pct * 4) : null; })()]];
    const got = comp.filter((x) => x[1] != null), pfi = got.length ? Math.round(got.reduce((a, x) => a + x[1], 0) / got.length) : null;
    const n = h.holders || 0, top1n = Math.max(1, Math.round(n * 0.01)), rows = (h.rows || []).filter((r) => r.kind === "wallet"), sum = (a, b) => rows.slice(a, b).reduce((s, r) => s + r.pct, 0);
    const top1 = sum(0, Math.min(top1n, rows.length)), next9 = top1n < rows.length ? sum(top1n, Math.min(rows.length, Math.round(n * 0.1))) : null, partial = Math.round(n * 0.1) > rows.length;
    const pn = LAST && LAST.R && LAST.R.pnl && LAST.R.pnl.pnl, prof = pn && pn.available ? pn.in_profit / Math.max(1, pn.in_profit + pn.in_loss) * 100 : null;
    body("fairness", '<div class="a-two"><div>' + [["Top 1% of holders (" + top1n + " wallets)", top1], ["Next 9%" + (partial ? " (only the wallets read)" : ""), next9], ["Everyone else", next9 == null ? null : Math.max(0, 100 - top1 - next9 - (h.pools_pct || 0))]].map(([g, o]) => '<div class="fg"><span>' + esc(g) + '</span><div><i style="width:' + (o || 0) + "%;background:" + C.blue + '"></i><b>' + (o == null ? "n/m" : pct0(o)) + '</b></div><div><i style="width:0%;background:' + C.gold + '"></i><b>profit share: not measured</b></div></div>').join("") + '<p class="a-cap">Blue: ownership of the supply. Gold: share of positive profits needs every holder\'s trades and is not measured; of the ' + (pn && pn.available ? (pn.in_profit + pn.in_loss) : 0) + " largest wallets followed, " + (prof == null ? "–" : pct0(prof)) + " are in profit (profitable participant ratio).</p></div>" + ring(pfi, "PFI / 100 (research)") + "</div>" +
      A.kpis([{ label: "HHI", value: num(k.hhi, 4) }, { label: "GINI", value: num(k.gini, 2) }, { label: "WALLETS MEASURED", value: num(k.eligible) }, { label: "THEY HOLD", value: pct0(k.share_of_supply) }]) +
      two(A.track(comp.map((x) => ({ label: x[0], value: x[1], text: x[1] == null ? "not measured" : x[1] + "/100" })), { caption: "PFI components, 0–100, higher is fairer; PFI is the mean of those measured." }), A.lorenz(k.lorenz)) +
      cap(esc(I.VERSION.fairness) + ". Statistics describe wallets, not people: one person can hold many wallets. Pools are left out.")); }
  // ---------- 16 + 31 comparison terminal ----------
  const CMP_KEY = "poef-compare-v1";
  function rememberToken(x) { try { const L = JSON.parse(localStorage.getItem(CMP_KEY) || "[]").filter((r) => r.address !== x.token.address); L.unshift({ address: x.token.address, name: x.token.symbol || x.token.name, mcap: x.mcap, liq: x.liq, pfi: x.pfi, risk: x.rule ? 100 - x.rule.score : null, mcis: x.mcis, at: new Date().toISOString() }); localStorage.setItem(CMP_KEY, JSON.stringify(L.slice(0, 30))); } catch (e) { /* storage blocked */ } }
  function compare() {
    let rows;
    if (DEMO) rows = FIX.compare.map((r) => ({ name: r[0], mcap: r[1], liq: r[2], pfi: r[3], risk: r[4], mcis: r[5], src: "illustrative" }));
    else { const x = V(); if (!x) return; let saved = []; try { saved = JSON.parse(localStorage.getItem(CMP_KEY) || "[]"); } catch (e) { /* none */ }
      rows = [{ name: (x.token.symbol || x.token.name) + " ★", mcap: x.mcap, liq: x.liq, pfi: x.pfi, risk: x.rule ? 100 - x.rule.score : null, mcis: x.mcis, src: "this report", address: x.token.address }];
      saved.filter((r) => r.address !== x.token.address).forEach((r) => rows.push({ name: r.name, mcap: r.mcap, liq: r.liq, pfi: r.pfi, risk: r.risk, mcis: r.mcis, src: "your report of " + date(r.at).slice(0, 10), address: r.address }));
      const cc = LAST.R.core.diligence && LAST.R.core.diligence.copycats; ((cc && cc.list) || []).filter((r) => !r.this_token).slice(0, 10).forEach((r) => rows.push({ name: (r.symbol || "") + " look-alike", mcap: r.market_cap_usd, liq: null, pfi: null, risk: null, mcis: null, src: "same ticker, not investigated", address: r.mint })); }
    const cols = [["name", "Token"], ["mcap", "Market cap"], ["liq", "Liquidity"], ["pfi", "PFI"], ["risk", "Risk"], ["mcis", "MCIS"], ["src", "Source"]];
    body("compare", DEMO_NOTE + '<div class="lab" id="cmp"><div class="btns"><input type="search" placeholder="Search tokens" id="cmpq" style="background:#080D16;color:#EAF0F8;border:1px solid #243047;border-radius:8px;padding:6px 10px;font:14px Inter"><label style="display:flex;gap:6px;align-items:center;font-size:13px">Min liquidity <input type="number" id="cmpl" value="0" step="10000" style="width:110px"></label><button type="button" class="chip" id="cmpcsv">Export CSV</button><button type="button" class="chip" id="cmpjson">Export JSON</button></div><div id="cmpt"></div></div>' +
      '<p class="a-cap" style="color:' + C.gold + '">Sort by: score / liquidity / fairness / lower risk / market cap — click a column header.</p>' + cap(DEMO ? "Illustrative data only." : "Rows: this report, the reports you opened in this browser (saved here only), and same-ticker tokens with their market value. Missing values are shown as –, never filled in. Risk = 100 − rule score."));
    let sortK = "mcis", dir = -1;
    const draw = () => { const qq = $("cmpq").value.toLowerCase(), ml = +$("cmpl").value || 0; const list = rows.filter((r) => (!qq || String(r.name).toLowerCase().includes(qq)) && (!ml || (r.liq || 0) >= ml)).sort((a, b) => ((a[sortK] == null) - (b[sortK] == null)) || (a[sortK] > b[sortK] ? dir : a[sortK] < b[sortK] ? -dir : 0));
      $("cmpt").innerHTML = '<div class="a-tbl-wrap"><table class="a-tbl sortable"><thead><tr>' + cols.map(([k, n]) => '<th data-k="' + k + '"' + (["mcap", "liq", "pfi", "risk", "mcis"].includes(k) ? ' class="r"' : "") + ">" + esc(n) + (k === sortK ? (dir < 0 ? " ↓" : " ↑") : "") + "</th>").join("") + "</tr></thead><tbody>" +
        list.map((r) => "<tr" + (String(r.name).includes("★") ? ' class="hi"' : "") + "><td>" + (r.address && !DEMO ? '<a href="report.html?address=' + esc(r.address) + '">' + esc(r.name) + "</a>" : esc(r.name)) + '</td><td class="r">' + usd(r.mcap) + '</td><td class="r">' + usd(r.liq) + '</td><td class="r">' + (r.pfi == null ? "–" : r.pfi) + '</td><td class="r">' + (r.risk == null ? "–" : r.risk) + '</td><td class="r">' + (r.mcis == null ? "–" : r.mcis) + '</td><td class="small muted">' + esc(r.src) + "</td></tr>").join("") + "</tbody></table></div>";
      $("cmpt").querySelectorAll("th").forEach((th) => th.addEventListener("click", () => { const k = th.dataset.k; if (sortK === k) dir = -dir; else { sortK = k; dir = k === "risk" ? 1 : -1; } draw(); })); };
    $("cmpq").addEventListener("input", draw); $("cmpl").addEventListener("input", draw);
    const save = (n, t, ty) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([t], { type: ty })); a.download = n; a.click(); };
    $("cmpcsv").addEventListener("click", () => save("PoEF-comparison.csv", [cols.map((c0) => c0[1]).join(",")].concat(rows.map((r) => cols.map(([k]) => '"' + String(r[k] == null ? "" : r[k]).replace(/"/g, '""') + '"').join(","))).join("\n"), "text/csv"));
    $("cmpjson").addEventListener("click", () => save("PoEF-comparison.json", JSON.stringify(rows, null, 2), "application/json"));
    draw();
  }
  // ---------- 16 + 32 universal scoring model with adjustable weights ----------
  function mcisView() {
    const I = window.POEF_INTEL, v = DEMO ? FIX : V(); if (!v) return;
    const dims = [["security", "Contract Security", 20], ["liquidity", "Liquidity Quality", 15], ["ownership", "Ownership Fairness", 15], ["developer", "Developer History", 10], ["trading", "Organic Trading", 10], ["quant", "Quantitative Quality", 10], ["community", "Community", 5], ["narrative", "Narrative", 5], ["smart", "Smart Money", 5], ["regime", "Market Regime", 5]];
    const g = DEMO ? { overall: "BLOCKED", list: [] } : v.g;
    body("mcis", DEMO_NOTE + '<div class="a-two wide-left"><div><div class="a-tbl-wrap"><table class="a-tbl" id="wtab"><thead><tr><th>Dimension</th><th>Weight (0–30)</th><th class="r">Score</th><th class="r">Contribution</th></tr></thead><tbody>' +
      dims.map(([k, n, w]) => "<tr><td>" + esc(n) + '</td><td><input type="range" min="0" max="30" step="1" value="' + w + '" data-k="' + k + '" style="width:120px;accent-color:#D4B46E"> <b data-w="' + k + '" style="color:#D4B46E"></b></td><td class="r">' + (v.scores[k] == null ? "not measured" : v.scores[k]) + '</td><td class="r" data-c="' + k + '"></td></tr>').join("") + '</tbody></table></div><div class="btns"><button type="button" class="chip" id="wreset">Reset to default</button></div><p id="wout" style="font-weight:700;color:#D4B46E;margin:12px 0 0"></p><div id="wsens"></div></div><div>' +
      A.gateCard(g.overall, g.overall === "CRITICAL" || g.overall === "BLOCKED" ? ["Critical evidence: no score can override it.", "Read the gate table before anything else."] : g.overall === "UNKNOWN" ? ["Some critical evidence could not be read.", "Unknown critical data must remain unknown."] : ["No critical finding in the evidence read.", "A high score never overrides a critical gate."]) + "</div></div>" +
      (DEMO ? "" : '<h3 class="a-h3">Hard risk gates</h3>' + A.table(["Gate", "State", "Evidence"], g.list.map((x) => [esc(x.label), gateTag(x.state), esc(x.evidence)])) + A.table(["Token", "Market cap", "Liquidity", "PFI", "MCIS"], [[esc(v.token.symbol || v.token.name), usd(v.mcap), usd(v.liq), v.pfi == null ? "–" : v.pfi, v.mcis == null ? "–" : v.mcis]])) +
      cap("MCIS = Σ(weight × dimension score) ÷ Σ(weights), over the dimensions measured; unmeasured dimensions are left out, not counted as neutral. " + (DEMO ? (() => { let a = 0, b = 0; dims.forEach(([k, , w]) => { a += w * FIX.scores[k]; b += w; }); const v0 = (a / b).toFixed(2); return v0 === "76.00" ? "Computed from the printed weights and scores: " + v0 + ", matching the PDF." : "The PDF prints 76.00; computed: " + v0 + "."; })() : "Default weights " + I.WEIGHTS.map((w) => w[2]).join("/") + " are provisional.")));
    const tbl = $("wtab"), run = () => { let a = 0, b = 0, cov = 0, all = 0; const w = {}; tbl.querySelectorAll("input").forEach((i) => { w[i.dataset.k] = +i.value; tbl.querySelector('[data-w="' + i.dataset.k + '"]').textContent = i.value + "%"; all += +i.value; });
      dims.forEach(([k]) => { const s = v.scores[k]; if (s != null) { a += w[k] * s; b += w[k]; cov += w[k]; } }); const total = b ? a / b : null;
      dims.forEach(([k]) => { const s = v.scores[k]; tbl.querySelector('[data-c="' + k + '"]').textContent = s == null || !b ? "–" : num((w[k] * s) / b, 2); });
      $("wout").innerHTML = "Weighted score = " + (total == null ? "–" : total.toFixed(2)) + " / 100 &nbsp;|&nbsp; data coverage " + (all ? Math.round((cov / all) * 100) : 0) + "% of the weight &nbsp;|&nbsp; critical gate: " + esc(g.overall) + (g.overall === "CRITICAL" || g.overall === "BLOCKED" ? " overrides score" : "");
      const sens = dims.filter(([k]) => v.scores[k] != null).map(([k, n]) => { const w2 = Object.assign({}, w); w2[k] += 5; let a2 = 0, b2 = 0; dims.forEach(([kk]) => { const s = v.scores[kk]; if (s != null) { a2 += w2[kk] * s; b2 += w2[kk]; } }); return [n, a2 / b2 - total]; });
      $("wsens").innerHTML = '<p class="a-cap">Sensitivity: MCIS change when one weight rises by 5 points — ' + sens.map(([n, d0]) => esc(n) + " " + (d0 >= 0 ? "+" : "") + d0.toFixed(2)).join(" · ") + "</p>"; };
    tbl.querySelectorAll("input").forEach((i) => i.addEventListener("input", run));
    $("wreset").addEventListener("click", () => { tbl.querySelectorAll("input").forEach((i) => { i.value = dims.find((d) => d[0] === i.dataset.k)[2]; }); run(); });
    run();
  }
  // ---------- 17 + 38 + 39 stress testing and position sizing laboratories ----------
  function stress(c, sc) {
    let sc_;
    if (DEMO) sc_ = FIX.stress.map(([n, l]) => [n, l, "assumed"]);
    else { const d = c.diligence || {}, h = c.holders || {}, l = c.launch || {}, m = c.market || {}, mp = d.exit && d.exit.main_pool_liquidity_usd, q = sc.quant, cp = (val) => (mp ? (1 - Math.pow(mp / 2 / (mp / 2 + val), 2)) * 100 : null);
      sc_ = [["Whale liquidation", cp((h.people_top10_pct || 0) / 100 * (m.market_cap || 0)), "the ten largest wallets sell into the main pool (constant product, " + usd(mp) + ")"], ["Liquidity withdrawal", mp && d.exit && d.exit.all_pools_liquidity_usd ? Math.round((mp / d.exit.all_pools_liquidity_usd) * 1000) / 10 : null, "the main pool's liquidity leaves; loss assumed equal to its share of all liquidity"], ["Market crash", q ? q.mdd * 100 : null, "the largest fall from a peak this token has had"], ["Narrative collapse", q ? q.worst_day * 100 : null, "the worst single day this token has had"], ["Complete rug pull", 100, "total loss"]].filter((x) => x[1] != null).map((x) => [x[0], Math.round(x[1] * 10) / 10, x[2]]); }
    body("stress", DEMO_NOTE + '<div class="a-two"><div class="lab" id="slab"><label>Initial value<output data-o="init"></output><input type="range" data-k="init" min="1000" max="100000" step="500" value="10000"></label><div class="btns">' + sc_.map((s, i) => '<button type="button" class="chip" data-s="' + i + '" aria-pressed="' + (i ? "false" : "true") + '">' + esc(s[0]) + "</button>").join("") + '</div><div id="sout"></div></div><div id="stab"></div></div>' +
      '<h3 class="a-h3">Position sizing laboratory</h3><div class="a-two"><div class="lab" id="plab"><label>Portfolio capital<output data-o="cap"></output><input type="range" data-k="cap" min="1000" max="100000" step="500" value="20000"></label><label>Loss budget<output data-o="risk"></output><input type="range" data-k="risk" min="0.5" max="10" step="0.5" value="1"></label><label>Assumed position loss<output data-o="loss"></output><input type="range" data-k="loss" min="10" max="100" step="5" value="100"></label></div><div id="pout"></div></div>' +
      cap("Scenario values are " + (DEMO ? "assumptions, not calculated forecasts." : "computed from this token's data with the stated assumption; they are scenarios, not predictions.") + " Position sizing is educational: liquidity and concentration constraints also apply, and the modelled loss is not a guarantee of the actual loss."));
    const sb = $("slab"); let pick = 0; const srun = () => { const init = +sb.querySelector('[data-k="init"]').value, s = sc_[pick], lossV = (init * s[1]) / 100, rem = init - lossV; sb.querySelector('[data-o="init"]').textContent = usd(init);
      $("sout").innerHTML = A.table(["Output", "Value"], [["Initial investment", usd(init)], ["Estimated loss", usd(lossV)], ["Remaining capital", usd(rem)], ["Drawdown", pct(s[1])], ["Recovery needed", rem > 0 ? "+" + pct(Math.round((init / rem - 1) * 1000) / 10) : "not recoverable"], ["Assumption", esc(s[2])]].map((r) => [esc(r[0]), r[1]]), { right: [1] });
      $("stab").innerHTML = A.table(["Scenario", "Loss", "Remaining value"], sc_.map((x, i) => ({ hi: i === pick, cells: [esc(x[0]), pct(x[1]), usd(init * (1 - x[1] / 100))] }))) + A.bars(sc_.map((x) => ({ label: x[0].split(" ")[0], values: [x[1]] })), [{ name: "loss %", color: C.red }], { fy: (y) => num(y) + "%", h: 240 }); };
    sb.querySelector("input").addEventListener("input", srun); sb.querySelectorAll("[data-s]").forEach((b) => b.addEventListener("click", () => { pick = +b.dataset.s; sb.querySelectorAll("[data-s]").forEach((y) => y.setAttribute("aria-pressed", y === b ? "true" : "false")); srun(); })); srun();
    const pb = $("plab"), ee = !DEMO && c.diligence && c.diligence.executable_exit, prun = () => { const k = {}; pb.querySelectorAll("input").forEach((i) => { k[i.dataset.k] = +i.value; }); pb.querySelector('[data-o="cap"]').textContent = usd(k.cap); pb.querySelector('[data-o="risk"]').textContent = k.risk + "%"; pb.querySelector('[data-o="loss"]').textContent = k.loss + "%";
      const pos = k.loss > 0 ? (k.cap * k.risk / 100) / (k.loss / 100) : 0, budget = k.cap * k.risk / 100;
      let liqTxt = "–"; if (ee && ee.quotes) { const qq = ee.quotes.filter((x) => x.route); const near = qq.length ? qq.reduce((a, x) => (Math.abs(x.position_usd - pos) < Math.abs(a.position_usd - pos) ? x : a), qq[0]) : null; if (near) liqTxt = "selling it now would lose about " + pct(near.loss_pct) + " (quote for " + usd(near.position_usd) + ")"; }
      $("pout").innerHTML = '<div class="xbig"><b style="color:' + C.green + '">Theoretical position: ' + usd(pos) + '</b><b style="color:' + C.red + '">Loss budget: ' + usd(budget) + '</b><span style="color:' + C.gold + '">Position = portfolio value × risk budget ÷ assumed loss fraction</span></div>' + A.table(["Output", "Value"], [["Maximum modelled position", usd(pos)], ["Maximum modelled loss", usd(budget)], ["Portfolio exposure", pct(Math.round((pos / k.cap) * 1000) / 10)], ["Liquidity constraint", liqTxt], ["Concentration constraint", pos > k.cap * 0.1 ? "over 10% of the portfolio in one meme coin" : "within 10% of the portfolio"]].map((r) => [esc(r[0]), esc(r[1])]), { right: [1] }); };
    pb.querySelectorAll("input").forEach((i) => i.addEventListener("input", prun)); prun();
  }
  // ---------- 18 + 40 + 41 sentinel event feed and data integrity monitor ----------
  function sentinel() {
    let ev, cov;
    if (DEMO) { ev = FIX.sentinel.map((e) => ({ time: e[0], event: e[1], sev: e[2], evd: "illustrative" })); cov = FIX.integrity.map(([lb, v]) => ({ label: lb, value: v, tip: "illustrative" })); }
    else { const x = V(); if (!x) return; const { lq, pm, t, w, d, c } = x.sentinelRaw, g = x.g; ev = [];
      g.list.filter((y) => y.state === "CRITICAL").forEach((y) => ev.push({ time: c.read_at && c.read_at.slot ? "slot " + num(c.read_at.slot) : "read", event: y.label, sev: "Critical", evd: y.evidence }));
      if (lq && lq.available && lq.list) lq.list.filter((e) => e.kind === "removed").slice(0, 3).forEach((e) => ev.push({ time: date(e.at), event: "Liquidity withdrawal", sev: e.by_creator ? "Critical" : "Caution", evd: usd(e.value_usd) + " by " + short(e.by) }));
      if (d.dev_sold_pct != null && d.dev_sold_pct >= 90) ev.push({ time: c.launch && c.launch.created_at ? date(c.launch.created_at) + " onward" : "–", event: "Developer sold out", sev: "Caution", evd: "sold " + d.dev_sold_pct + "% of the launch buy" });
      if (pm && pm.pumps) pm.pumps.slice(0, 3).forEach((p) => ev.push({ time: date(p.peak), event: "Pump peak +" + num(p.gain_pct) + "%", sev: Date.now() - Date.parse(p.peak) < 3 * 86400000 ? "Caution" : "Observed", evd: usd(p.volume_usd) + " traded" }));
      if (t && t.available && t.real_volume_pct < 70) ev.push({ time: "last " + num(t.hours_covered, 1) + " h", event: "Organic volume decline", sev: "Caution", evd: pct(t.real_volume_pct) + " organic" });
      if (w && w.available && w.clusters.hold_pct > 5) ev.push({ time: "read", event: "Coordinated whale activity", sev: "Caution", evd: w.clusters.count + " funder groups hold " + pct(w.clusters.hold_pct) });
      ev.push({ time: c.read_at && c.read_at.slot ? "slot " + num(c.read_at.slot) : "read", event: "Contract authority unchanged", sev: "Observed", evd: "mint and freeze read from the chain" });
      const R = x.R, parts = ["core", "creator", "trading", "wallets", "pumps", "pnl", "liquidity"], m = c.market || {}, fields = [m.price_usd, m.market_cap, m.liquidity_usd, m.volume_24h, m.history && m.history.daily, m.candles && m.candles.hour];
      cov = [{ label: "Blockchain Data Coverage", value: Math.round((parts.filter((p) => R[p]).length / parts.length) * 100), tip: "report parts read ÷ parts requested" }, { label: "Market Data Completeness", value: Math.round((fields.filter((y) => y != null && (!Array.isArray(y) || y.length)).length / fields.length) * 100), tip: "price, market cap, liquidity, volume, daily history, hourly candles present" }, { label: "Wallet Attribution Confidence", value: w && w.available ? Math.round((w.read / w.checked) * 100) : null, tip: "largest wallets whose funding could be read" }, { label: "Social Data Reliability", value: null, text: "not measured", tip: "no social data source" }, { label: "Historical Data Availability", value: Math.min(100, Math.round((x.integrityRaw.days / 90) * 100)), tip: x.integrityRaw.days + " daily closes of 90" }, { label: "Model Calibration Quality", value: null, text: "not validated", tip: "no model has been backtested yet" }]; }
    const sev = { Critical: "critical", Caution: "caution", Observed: "observed" };
    body("sentinel", DEMO_NOTE + two(A.table(["Time", "Event", "Severity"], ev.map((e) => [esc(e.time), esc(e.event) + '<div class="small muted">' + esc(e.evd) + "</div>", '<span class="tag ' + ({ Critical: "fail", Caution: "warn", Observed: "gold" }[e.sev]) + '">' + e.sev + "</span>"])), '<div class="timeline">' + ev.map((e) => '<div class="ev ' + sev[e.sev] + '"><b>' + esc(e.event) + "</b><span>" + esc(e.time) + " · " + esc(e.evd) + "</span></div>").join("") + "</div>") +
      '<h3 class="a-h3">Data integrity monitor</h3>' + A.track(cov.map((y) => ({ label: y.label, value: y.value, text: y.value == null ? y.text : y.value + "/100", tip: y.label + ": " + (y.tip || "") }))) +
      cap(DEMO ? "Illustrative data only." : "Events come from this report's reads; nothing is generated to make the feed look active. Each confidence bar has the method shown on hover. Evidence classes: Confirmed, Observed, Inferred, Estimated, Unavailable, Conflicting."));
  }
  // ---------- 42 + 43 + 44 intelligence report modes ----------
  function reportModes() {
    let head, b, p, q, inst = null;
    if (DEMO) { head = "EXAMPLE TOKEN / SOL &nbsp; $0.002400 &nbsp; +18.42% &nbsp; MCIS 76"; b = FIX.beginner; p = FIX.professional; q = FIX.quantitative; }
    else { const x = V(); if (!x) return; const c = x.R.core, d = c.diligence || {}, h = c.holders || {}, qq = x.quant, ee = d.executable_exit, q10 = ee && ee.quotes && ee.quotes.find((y) => y.position_usd === 10000);
      head = esc((x.token.symbol || x.token.name) + " / SOL") + " &nbsp; " + usd(x.price) + " &nbsp; " + (x.change24 == null ? "" : (x.change24 >= 0 ? "+" : "") + num(x.change24, 2) + "% &nbsp; ") + "MCIS " + (x.mcis == null ? "–" : x.mcis);
      b = [["Overall risk", x.rule ? x.rule.band + " (rule score " + x.rule.score + ")" : "–"], ["Security", x.g.list.slice(0, 5).some((y) => y.state === "CRITICAL") ? "A critical control is active" : "No critical issue found"], ["Liquidity", q10 && q10.route ? "a $10,000 sale returns about " + usd(q10.net_usd) : "–"], ["Ownership", h.people_top10_pct > 30 ? "Concentrated: review" : "Top 10 hold " + pct(h.people_top10_pct)], ["Main warning", x.rule && x.rule.deductions && x.rule.deductions.length ? x.rule.deductions.slice().sort((a1, b1) => a1.points - b1.points)[0].why : "none"], ["Capital", "Severe or total loss possible"], ["Data confidence", x.conf + "/100"]];
      p = [["Organic volume", x.organic == null ? "–" : pct(x.organic)], ["Developer holding", pct(c.launch && c.launch.creator_holds_pct)], ["Whale concentration (top 10)", pct(h.people_top10_pct)], ["Liquidity / market cap", x.mcap ? pct(Math.round((x.liq / x.mcap) * 10000) / 100) : "–"], ["Unique buyers 24H", num(c.market && c.market.buyers_24h)], ["Market regime", x.regime.label + " - rule-based"], ["Manipulation signals", x.manip ? x.manip.filter((y) => y[1] != null && y[1] < 60).map((y) => y[0]).join(", ") || "none below 60" : "–"], ["Execution quality ($10K)", q10 && q10.route ? pct(100 - q10.loss_pct) + " efficiency" : "–"]];
      q = [["Daily volatility", qq ? pct(Math.round(qq.sd * 1000) / 10) : "–"], ["Maximum drawdown", qq ? "-" + pct(Math.round(qq.mdd * 1000) / 10) : "–"], ["Expected return 30D", MC ? pct(Math.round((simulate(Object.assign({}, MC.p, { days: 30 })).mean / MC.p.inv - 1) * 1000) / 10) + " (simulated, your assumptions)" : "–"], ["Median return 30D", MC ? pct(Math.round((simulate(Object.assign({}, MC.p, { days: 30 })).p50 / MC.p.inv - 1) * 1000) / 10) + " (simulated)" : "–"], ["Expected shortfall 95% (1 day)", qq ? pct(Math.round(qq.es95 * 1000) / 10) + " loss" : "–"], ["Confidence interval", qq ? "n = " + qq.n + " daily returns" : "–"], ["Model validation", "Not validated"]];
      inst = [["Evidence layer", "every section lists its source and read time"], ["Exports", "JSON and CSV in the evidence section"], ["Gates", x.g.overall], ["Versions", window.POEF_INTEL.VERSION.report + " · " + window.POEF_INTEL.VERSION.scoring]]; }
    const block = (t, rows) => '<h3 class="a-h3">Final report / ' + t + '</h3><p style="color:' + C.gold + ';font-weight:700;margin:0 0 10px">' + head + "</p>" + A.table(["Metric", "Assessment"], rows.map((r) => [esc(r[0]), esc(r[1])]));
    const foot = DEMO ? "Market cap $2.4M &nbsp;|&nbsp; Liquidity $340K &nbsp;|&nbsp; PFI 65 &nbsp;|&nbsp; Confidence 88" : "Market cap " + usd(V().mcap) + " &nbsp;|&nbsp; Liquidity " + usd(V().liq) + " &nbsp;|&nbsp; PFI " + (V().pfi == null ? "–" : V().pfi) + " &nbsp;|&nbsp; Confidence " + V().conf;
    body("modes", DEMO_NOTE + block("Beginner", b) + block("Professional", p) + block("Quantitative", q) + (inst ? block("Institutional", inst) : "") + '<p class="a-cap">' + foot + "</p>" + cap("All four views read the same dataset; they differ only in depth."));
  }
  // ---------- 46 + 47 implementation tracker (status backed by what this page actually does) ----------
  function tracker() {
    const items = [["Existing platform audit", "done", "report, check and pay flows kept; additions only"], ["Blockchain data integration", "done", "Helius RPC, DAS and parsed transactions"], ["Price and liquidity integration", "done", "CoinGecko on-chain pools, OHLCV, trades"], ["Smart contract security", "done", "authority and extension checks, sell route"], ["Developer analysis", "done", "creator history and launch blocks"], ["Wallet clustering", "part", "shared funders of the largest 30 wallets only"], ["Manipulation detection", "part", "trade patterns; no Sybil model"], ["Community and narrative", "todo", "needs a licensed social data source"], ["Quantitative mathematics", "done", "volatility, drawdown, VaR, ES, Sharpe, Sortino"], ["Probability engine", "part", "calculator and empirical frequencies; nothing validated"], ["Monte Carlo", "part", "working simulator; not calibrated"], ["Survival analysis", "part", "Kaplan–Meier over the creator's tokens"], ["POEF Fairness Index", "part", "research version, equal weights"], ["Stress testing", "done", "scenarios from this token's data"], ["Early warning", "part", "events from each read; no live push yet"], ["Interactive charts", "done", "hover, timeframe, zoom, drag, export"], ["Interactive tables", "part", "sorting, search and export on the comparison terminal"], ["AI assistant", "todo", "not built"], ["Reports and export", "done", "PDF, JSON, CSV"], ["Historical backtesting", "todo", "needs a labelled token history"], ["Model calibration", "todo", "after backtesting"], ["Security testing", "part", "worker tests; no external audit"], ["Performance and scalability", "part", "edge caching; free-plan request limits"], ["Scientific documentation", "part", "methods in the evidence section"], ["Deployment verification", "done", "checked on landingpad.fun after each release"]];
    const mark = { done: "✓", part: "~", todo: "" };
    body("tracker", '<div class="tracker">' + items.map(([n, s, why]) => '<div class="' + s + '"><i>' + mark[s] + "</i><span>" + esc(n) + "</span><small>" + esc(why) + "</small></div>").join("") + "</div>" +
      cap("✓ done and checked on the live site · ~ partly done · empty: not started. A box is ticked only when the code runs and has been checked, never because a screen exists."));
  }
  // ---------- 19 + 02 + 03 evidence, design system and architecture ----------
  function evidenceView(o, R, sc, g, rule) {
    const I = window.POEF_INTEL, can = !o.trial;
    const arch = [["DATA SOURCES", "Blockchain (Helius) / DEX (CoinGecko on-chain) / routes (Jupiter) / Social: not connected"], ["VALIDATION", "Normalize / reconcile / timestamp"], ["INTELLIGENCE", "Security / wallets / liquidity / behavior"], ["QUANT + FAIRNESS", "Risk / probability tools / survival / distribution"], ["DECISION CORE", "Hard gates / evidence / uncertainty"], ["USER INTERFACE", "Beginner / Pro / Quant / Institutional"]];
    const sw = [["Obsidian", "#080D16"], ["Surface", "#101827"], ["Gold", "#D4B46E"], ["Positive", "#35C69A"], ["Critical", "#E05260"], ["Warning", "#E4AD55"], ["Scientific", "#4D9DE0"], ["Predictive", "#A78BFA"]];
    body("evidence", '<h3 class="a-h3">Intelligence architecture</h3><div class="arch">' + arch.map((a) => '<div class="arch-row"><b>' + esc(a[0]) + "</b><span>" + esc(a[1]) + "</span></div>").join("") + "</div>" +
      '<h3 class="a-h3">Design system</h3><div class="swatches">' + sw.map(([n, h]) => '<div><i style="background:' + h + '"></i><span>' + n + " " + h + "</span></div>").join("") + '</div><p class="a-cap">Typography: Inter / Helvetica style · tabular numerals · clear hierarchy. <span style="color:' + C.gold + '">Risk states: CLEAR / CAUTION / CRITICAL / BLOCKED / UNKNOWN</span></p>' +
      A.table(["Data", "Source", "State"], [["Token accounts, authorities, parsed transactions", "Solana chain via Helius", "Verified"], ["Prices, pools, candles, trades, holder counts", "CoinGecko on-chain", "Observed"], ["Sale routes and quotes", "Jupiter", "Observed"], ["Wallet links, bundles, snipers, wash trading", "PoEF rules over chain data", "Inferred"], ["Scores, gates, PFI, regime, simulations", "PoEF methods below", "Estimated"], ["Social and narrative data", "none connected", "Unavailable"]].map((r) => [esc(r[0]), esc(r[1]), stateTag(r[2])])) +
      A.table(["Mode", "Primary visual", "Interaction"], [["Beginner", "Risk summary / exit value", "Explain / expand"], ["Professional", "Candles / wallet flows", "Filter / zoom"], ["Quantitative", "Simulation / survival", "Parameters / intervals"], ["Institutional", "Data grids / model cards", "Export / API"]].map((r) => r.map(esc))) +
      '<h3 class="a-h3">Methods</h3><ul class="vl"><li>MCIS: weighted mean of ten dimensions (default weights ' + I.WEIGHTS.map((w) => w[2]).join("/") + "), unmeasured dimensions excluded and the weights renormalised. Provisional.</li><li>Hard gates: evidence checks; a critical gate overrides any score.</li><li>Quantitative risk: daily log returns of closes; volatility, downside deviation, maximum drawdown, historical VaR and expected shortfall at 95%, Sharpe and Sortino at a zero risk-free rate.</li><li>Concentration: Herfindahl–Hirschman index and Gini over the largest wallets, pools left out; Lorenz curve.</li><li>Executable exit: router quotes for selling each position into USDC, 1% slippage limit; simulator: constant product with fee.</li><li>Monte Carlo: normal log-returns with jumps, an absorbing failure state and exit liquidity decay; seeded and reproducible; not calibrated.</li><li>Survival: Kaplan–Meier over the creator's tokens, 24 hours without activity = event, recent activity censored.</li><li>Rule score: PoEF rule set " + esc((R.core && R.core.rule_set) || "") + (rule && rule.deductions ? ", " + rule.deductions.length + " deductions" : "") + ".</li></ul>" +
      '<h3 class="a-h3">Limitations</h3><ul class="vl"><li>The chain is read at one moment; holdings, liquidity and prices change with every trade.</li><li>Wallet links and manipulation patterns are inferences: a shared funder can be an exchange or a payment service.</li><li>Only the largest wallets are followed for profit, funding and concentration.</li><li>No probability, simulation or survival figure here is a validated forecast.</li></ul>' +
      cap("Versions: " + esc(I.VERSION.report + " · " + I.VERSION.scoring + " · " + I.VERSION.fairness + " · " + I.VERSION.rules) + ". Data confidence " + sc.data_confidence + " / 100, " + g.list.filter((x) => x.state === "UNKNOWN").length + " gate(s) unknown.") +
      (can ? '<div class="actions noprint" style="margin-top:12px"><button class="btn ghost" id="exjson" type="button">Export the data (JSON)</button><button class="btn ghost" id="excsv" type="button">Export the tables (CSV)</button></div>' : '<p class="small muted noprint">Exports come with a paid report.</p>'));
    if (!can) return;
    const save = (name, text, type) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
    const base = "PoEF-" + ((R.core.token && R.core.token.symbol) || short(R.core.address)).replace(/[^\w-]/g, "") + "-MCIR";
    $("exjson").onclick = () => save(base + ".json", JSON.stringify({ version: I.VERSION, address: R.core.address, generated_at: new Date().toISOString(), scorecard: { mcis: sc.mcis, data_confidence: sc.data_confidence, components: sc.rows, regime: sc.regime, quant: sc.quant, concentration: sc.conc && { hhi: sc.conc.hhi, gini: sc.conc.gini, eligible: sc.conc.eligible } }, gates: g, rule_score: rule, monte_carlo_assumptions: MC && MC.p, parts: R }, null, 2), "application/json");
    $("excsv").onclick = () => {
      const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"', L = [["section", "key", "value", "detail"].join(",")];
      sc.rows.forEach((r) => L.push(["mcis", r.key, r.value == null ? "not measured" : r.value, "weight " + r.weight].map(q).join(",")));
      g.list.forEach((x) => L.push(["gate", x.label, x.state, x.evidence].map(q).join(",")));
      ((R.core.holders && R.core.holders.rows) || []).forEach((r) => L.push(["holder", r.owner, r.pct, r.kind].map(q).join(",")));
      ((R.core.diligence && R.core.diligence.executable_exit && R.core.diligence.executable_exit.quotes) || []).forEach((x) => L.push(["exit", x.position_usd, x.net_usd, x.route ? x.loss_pct + "% lost" : "no route"].map(q).join(",")));
      ((R.pnl && R.pnl.pnl && R.pnl.pnl.rows) || []).forEach((r) => L.push(["pnl", r.wallet, r.pnl_usd, r.why].map(q).join(",")));
      save(base + ".csv", L.join("\n"), "text/csv");
    };
  }
  function plainView(R, sc, g) {
    const c = R.core || {}, d = c.diligence || {}, ee = d.executable_exit, q10 = ee && ee.quotes && ee.quotes.find((x) => x.position_usd === 10000), h = c.holders || {}, pn = R.pnl && R.pnl.pnl, t = R.trading && R.trading.trading, cr = R.creator && R.creator.creator;
    const qa = [["Can the contract be used against holders?", g.list.slice(0, 5).some((x) => x.state === "CRITICAL") ? "Yes: at least one control is still active. See the gates." : g.list.slice(0, 5).every((x) => x.state === "CLEAR") ? "No: no new tokens can be made, no one can freeze holders, and there is no transfer fee, pause or permanent delegate." : "Partly unknown: some controls could not be read."], ["Can I sell, and what would it cost?", q10 && q10.route ? "A $10,000 sale would return about " + usd(q10.net_usd) + " today (" + pct(q10.loss_pct) + " lost)." : d.exit ? "A $10,000 sale would move the price about " + pct(d.exit.sell_10k_impact_pct) + " on the deepest pool." : "Not measured."], ["Do a few wallets hold most of it?", h.people_top10_pct == null ? "Not measured." : "The ten largest wallets hold " + pct(h.people_top10_pct) + " of the supply" + (sc.conc ? "; Gini among the largest is " + num(sc.conc.gini, 2) : "") + "."], ["Has the creator launched before, and how did it go?", cr && cr.available ? num(cr.coins_total || (cr.coins || []).length) + " tokens from this wallet; " + pct(cr.graduated_pct) + " left the curve." : "Not measured."], ["Is the volume real?", t && t.available && t.real_volume_pct != null ? pct(t.real_volume_pct) + " of the recent volume shows none of the manipulation patterns checked." : "Not measured."], ["Who is in profit right now?", pn && pn.available ? pn.in_profit + " of the wallets followed are in profit, " + pn.in_loss + " in loss." : "Not measured."], ["How violent is the price?", sc.quant ? "A typical day moves about " + pct(Math.round(sc.quant.sd * 1000) / 10) + "; it once fell " + pct(Math.round(sc.quant.mdd * 1000) / 10) + " from a peak." : "Not measured."], ["What phase is the market in?", sc.regime.label + ": " + sc.regime.why + "."]];
    body("plain", '<div class="plain">' + qa.map((x) => "<div><b>" + esc(x[0]) + "</b><p>" + esc(x[1]) + "</p></div>").join("") + "</div>" + cap("Short answers from the sections of this report; none of them is a buy or sell signal."));
  }
  function notPublished() { /* the Monte Carlo laboratory and the outcome explorer replace this section */ }
  // draw (or redraw) every atlas section from the current dataset
  function atlasAll(o, R, rule) {
    const I = window.POEF_INTEL, c = R.core;
    LAST = { o, R, rule, vm: vm(R, rule) };
    const k = I.concentration(c.holders && c.holders.rows); if (k) { const h = c.holders || {}, l = c.launch || {}, ee = c.diligence && c.diligence.executable_exit, q10 = ee && ee.quotes && ee.quotes.find((x) => x.position_usd === 10000);
      const comp = [clamp100(100 - k.hhi * 1000), clamp100(100 - k.gini * 100), h.people_top10_pct == null ? null : clamp100(100 - h.people_top10_pct * 2), l.bundle ? clamp100(100 - 4 * ((l.bundle.still_hold_pct || 0) + ((l.snipers && l.snipers.still_hold_pct) || 0))) : null, l.creator_holds_pct == null ? null : clamp100(100 - l.creator_holds_pct * 5), q10 && q10.route ? clamp100(100 - q10.loss_pct * 4) : null].filter((x) => x != null); LAST.vm.pfi = comp.length ? Math.round(comp.reduce((a, b) => a + b, 0) / comp.length) : null; }
    const run = (f) => { try { f(); } catch (e) { console.error(e); } };
    run(() => atlasCover(o, c, R)); run(command); run(priceView); run(() => dna(c)); run(rug); run(forensics); run(exitView); run(() => quantView(c, I)); run(monteCarlo); run(survival); run(regimeView); run(() => fairnessView(c, I)); run(compare); run(mcisView); run(() => stress(c, LAST.vm.sc)); run(community); run(tracker);
    if (R.trading || DEMO) run(manipulation); if (R.pnl || R.pumps || DEMO) run(cohorts); if (R.trading || DEMO) run(sentinel); if (o.tier === "full") run(reportModes);
    if (!DEMO && !o.trial && rule) rememberToken(LAST.vm);
  }
  function setDemo(on) { DEMO = on; document.body.classList.toggle("demo", on); if (LAST) atlasAll(LAST.o, LAST.R, LAST.rule); }

  // ---------- trading summary of the last 6 and 12 hours: who brought the money in ----------
  function flowView(f, o, win) {
    if (!f || !f.available) { body("flow", unavailable(f)); return; }
    win = win || "h6"; const w = f.windows[win]; if (!w) { body("flow", unavailable({ why: "no trades in the window" })); return; }
    const g = w.groups, pc = f.pool_counters || {}, cnt = win === "h6" ? pc.h6 : null;
    const share = [["New holders (bought, never sold, still hold)", g.new_buyers.share_of_buys_pct, C.green], ["Accumulators (only bought; traded before or sold out since)", g.accumulators.share_of_buys_pct, C.blue], ["Round-trip traders (bought and sold back)", g.round_trip.share_of_buys_pct, C.amber], ["Swing traders (sold 5%+ above their buy)", g.swing.share_of_buys_pct, C.red]];
    const realNew = g.new_buyers.share_of_buys_pct + g.accumulators.share_of_buys_pct, trade = g.round_trip.share_of_buys_pct + g.swing.share_of_buys_pct;
    const verdict = w.money.bought_usd < 1000 ? "Too few large trades in this window to say who is buying." : realNew >= 60 ? "Most of the money came from wallets that bought and kept: " + pct(realNew) + " of the large buys, " + pct(g.new_buyers.share_of_buys_pct) + " from wallets new to this token's recent trading." : trade >= 50 ? "Most of the money came from wallets that buy and sell back: " + pct(trade) + " of the large buys, with " + num(g.swing.wallets) + " wallets taking profits of 5% or more. Only " + pct(g.new_buyers.share_of_buys_pct) + " came from new holders." : "The money is mixed: " + pct(realNew) + " from wallets that kept what they bought, " + pct(trade) + " from wallets that bought and sold back.";
    const bands = [5, 10, 20].map((b) => [b, w.swings.filter((x) => x.gain_pct >= b).length]);
    body("flow", '<div class="lab" id="flowctl"><div class="btns"><button type="button" class="chip" data-w="h6" aria-pressed="' + (win === "h6") + '">Last 6 hours</button><button type="button" class="chip" data-w="h12" aria-pressed="' + (win === "h12") + '">Last 12 hours</button><button type="button" class="chip" id="flowRefresh">Read again</button><span class="small muted" style="align-self:center">read ' + date(f.read_at) + "</span></div></div>" +
      '<p class="flow-verdict">' + esc(verdict) + "</p>" +
      A.kpis([{ label: "MONEY IN (LARGE BUYS)", value: usd(w.money.bought_usd), color: C.green }, { label: "MONEY OUT (LARGE SELLS)", value: usd(w.money.sold_usd), color: C.red }, { label: "NET", value: (w.money.net_usd >= 0 ? "+" : "−") + usd(Math.abs(w.money.net_usd)), color: w.money.net_usd >= 0 ? C.green : C.red }, { label: "PRICE CHANGE", value: w.price_change_pct == null ? "–" : (w.price_change_pct >= 0 ? "+" : "") + w.price_change_pct + "%", color: C.gold }]) +
      '<h3 class="a-h3">Where the buying money came from</h3><div class="pbar" style="height:30px">' + share.map(([n, v, col]) => '<i style="width:' + v + "%;background:" + col + '"' + tip(n + ": " + pct(v)) + ">" + (v >= 7 ? pct(v) : "") + "</i>").join("") + '</div><div class="legend" style="margin-top:8px">' + share.map(([n, v, col]) => '<span><i style="background:' + col + '"></i>' + esc(n) + " <b>" + pct(v) + "</b></span>").join("") + "</div>" +
      two(A.table(["Group", "Wallets", "Bought", "Sold", "Share of buys"], [["New holders", num(g.new_buyers.wallets), usd(g.new_buyers.in_usd), "–", pct(g.new_buyers.share_of_buys_pct)], ["Accumulators", num(g.accumulators.wallets), usd(g.accumulators.in_usd), "–", pct(g.accumulators.share_of_buys_pct)], ["Round-trip traders", num(g.round_trip.wallets), usd(g.round_trip.in_usd), usd(g.round_trip.out_usd), pct(g.round_trip.share_of_buys_pct)], ["Swing traders", num(g.swing.wallets), usd(g.swing.in_usd), usd(g.swing.out_usd), pct(g.swing.share_of_buys_pct)], ["Sellers only", num(g.sellers.wallets), "–", usd(g.sellers.out_usd), "–"]].map((r) => r.map(esc)), { right: [1, 2, 3, 4] }),
        A.table(["Swing traders took", "Wallets"], [["5% or more", num(g.swing.took_5)], ["10% or more", num(g.swing.took_10)], ["20% or more", num(g.swing.took_20)], ["Their net cash in the window (sold − bought)", (g.swing.profit_usd >= 0 ? "+" : "−") + usd(Math.abs(g.swing.profit_usd))]].map((r) => r.map(esc)), { right: [1] }) +
        (cnt ? A.table(["All trades, last 6 h (pool counters)", "Value"], [["Buys / sells", num(cnt.buys) + " / " + num(cnt.sells)], ["Buyers / sellers", num(cnt.buyers) + " / " + num(cnt.sellers)], ["Volume", usd(cnt.volume_usd)]].map((r) => r.map(esc)), { right: [1] }) : A.table(["Main pool, last 12 h", "Value"], [["Volume", usd(w.main_pool_volume_usd)]], { right: [1] }))) +
      '<h3 class="a-h3">Price swings of 5, 10 and 20%</h3>' + A.kpis(bands.map(([b, n]) => ({ label: "SWINGS OF " + b + "%+", value: num(n), color: b === 20 ? C.red : b === 10 ? C.amber : C.gold }))) +
      (w.swings.length ? '<p class="a-cap">The ' + Math.min(12, w.swings.length) + " largest of " + w.swings.length + " rises, from the 5-minute candles of the main pool.</p>" + A.table(["From the low", "Peak", "Rise", "Bought near the low", "Sold into the peak", "Wallets that did both"], w.swings.slice().sort((a1, b1) => b1.gain_pct - a1.gain_pct).slice(0, 12).map((x) => [date(x.from).slice(5, 16), date(x.peak).slice(11, 16), "+" + x.gain_pct + "%", usd(x.bought_at_low_usd), usd(x.sold_into_peak_usd), num(x.wallets_bought_low_sold_high)]), { right: [2, 3, 4, 5] }) : '<p class="muted">No rise of 5% or more in this window.</p>') +
      '<h3 class="a-h3">The wallets that moved the most money</h3>' + A.table(["Wallet", "Type", "Buys / sells", "Bought", "Sold", "Sold above own buy", "Holds now"], w.top.slice(0, 15).map((r) => [acct(r.wallet), esc(r.kind), r.buys + " / " + r.sells, usd(r.in_usd), usd(r.out_usd), r.gain_pct == null ? "–" : (r.gain_pct >= 0 ? "+" : "") + r.gain_pct + "%", r.still_holds == null ? "–" : r.still_holds ? "yes" : "no"]), { right: [2, 3, 4, 5] }) +
      cap("Trades of $" + num(w.trades_floor_usd) + " or more in the three deepest pools (" + num(w.trades) + " trades, " + num(w.wallets) + " wallets), from CoinGecko on-chain; at this size the trades read cover the whole window. " + esc(f.rules) + " A wallet is new to the trades read, not proven new to the token; one person can use several wallets."));
    document.querySelectorAll("#flowctl [data-w]").forEach((b) => b.addEventListener("click", () => flowView(f, o, b.dataset.w)));
    $("flowRefresh").addEventListener("click", async () => { $("flowRefresh").textContent = "Reading…"; try { const r = PREVIEW ? await api("/report?address=" + encodeURIComponent(o.address) + "&part=flow&fresh=1", { headers: { "x-poef-preview": PREVIEW } }) : await api("/report?address=" + encodeURIComponent(o.address) + "&order=" + encodeURIComponent(o.order) + "&part=flow&refresh=1"); if (r.status === 200) { if (LAST && LAST.R) LAST.R.flow = r.body; flowView(r.body.flow, o, win); } else $("flowRefresh").textContent = "Try again"; } catch (e) { $("flowRefresh").textContent = "Try again"; } });
  }

  // ---------- start ----------
  drawWalletBar();
  const id = params.get("order"), ca = params.get("address");
  if (PREVIEW && ca) { $("start").style.display = "none"; load({ order: "preview", tier: "full", tier_name: "Full investigation (owner preview)", address: ca, report_url: location.href.split("#")[0] }); return; }
  if (ca) { $("ca").value = ca; $("form").requestSubmit(); }
  if (id) {
    $("start").style.display = "none";
    $("paybox").innerHTML = '<p class="loading">Opening your order…</p>';
    api("/orders/" + encodeURIComponent(id) + "?scan=1").then((r) => {
      if (r.status === 200) showOrder(r.body);
      else { $("start").style.display = ""; $("paybox").innerHTML = '<p class="err">This order was not found. Orders are kept 90 days.</p>'; }
    });
  }
})();
