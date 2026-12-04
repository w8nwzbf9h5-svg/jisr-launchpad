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
      (opt.signed ? '<line x1="' + zero + '" x2="' + zero + '" y1="0" y2="' + H + '" stroke="#2B3344"/>' : "") + "</svg>" + (opt.caption ? '<div class="small muted">' + opt.caption + "</div>" : "") + "</div>";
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
    const hits = points.map((p, i) => '<g class="mark"' + tip(p[0] + ": " + (opt.fmt || String)(p[1]) + (p[2] ? " · volume " + usd(p[2]) : "")) + '><rect x="' + (X(i) - (W / points.length) / 2).toFixed(1) + '" y="0" width="' + (W / points.length).toFixed(1) + '" height="' + H + '" fill="transparent"/>' + (p[2] ? '<rect x="' + (X(i) - 2).toFixed(1) + '" y="' + (H - (p[2] / vmax) * 28).toFixed(1) + '" width="4" height="' + ((p[2] / vmax) * 28).toFixed(1) + '" fill="#2B3344"/>' : "") + '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="3" class="dot" fill="' + C.gold + '"/></g>').join("");
    return '<div class="chart"><svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" style="height:220px" role="img" aria-label="' + esc(opt.title || "") + '">' + shade + '<path d="' + path + '" fill="none" stroke="' + C.gold + '" stroke-width="2" vector-effect="non-scaling-stroke"/>' + hits + '</svg><div class="small muted" style="display:flex;justify-content:space-between;gap:10px"><span>' + esc(points[0][0]) + "</span><span>" + (opt.caption || "") + "</span><span>" + esc(points[points.length - 1][0]) + "</span></div></div>";
  }
  // one tooltip for every chart
  const tipBox = document.createElement("div"); tipBox.className = "tipbox"; tipBox.hidden = true; document.body.appendChild(tipBox);
  const showTip = (e) => { const t = e.target.closest("[data-tip]"); if (!t) { tipBox.hidden = true; return; } tipBox.textContent = t.getAttribute("data-tip"); tipBox.hidden = false; const x = (e.touches ? e.touches[0].clientX : e.clientX), y = (e.touches ? e.touches[0].clientY : e.clientY); tipBox.style.left = Math.min(window.innerWidth - tipBox.offsetWidth - 8, x + 14) + "px"; tipBox.style.top = (y + 16) + "px"; };
  document.addEventListener("mousemove", showTip); document.addEventListener("touchstart", showTip, { passive: true });
  document.addEventListener("scroll", () => { tipBox.hidden = true; }, { passive: true });
  const isMint = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
  const onPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  async function api(path, init) {
    const r = await fetch(API + path, init); let j = null; try { j = await r.json(); } catch (e) { /* none */ }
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
      '<div class="passes"><b>Checking many tokens?</b><div class="actions"><button class="btn ghost sm" data-tier="pass">30-day pass · $100 for 100 reports</button><button class="btn ghost sm" data-tier="unlimited">Unlimited 30-day pass · $1,000</button></div>' +
      '<form class="passuse" id="passuse"><input id="passkey" placeholder="Have a pass? Paste its key" autocomplete="off" spellcheck="false"><button class="btn ghost sm" type="submit">Use my pass</button></form></div></div>' +
      "</div>";
    freeSummary(ca); trialOffer(ca); passOffer(ca);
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
  // the first full report each day is free for each visitor, on the site only
  async function trialOffer(ca) {
    const box = $("trialbox"), r = await api("/orders/trial");
    if (r.status !== 200) return;
    if (r.body.available) {
      box.innerHTML = '<p style="margin:4px 0 10px"><b class="ok">Your first full report today is free.</b> <span class="muted small">One a day for each visitor, shown on this site only.</span></p><button class="btn" data-trial="1" style="margin-bottom:8px">Open my free full report</button>';
      box.querySelector("button").addEventListener("click", (e) => order(ca, "trial", e.target));
    } else box.innerHTML = '<p class="muted small" style="margin:4px 0 10px">You have used today\'s free full report. The next one is free from ' + date(r.body.next_at) + ". To see the rest of the information now, the full report costs $10.</p>";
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
    if (r.status !== 201) { $("pick").insertAdjacentHTML("beforeend", '<p class="err">' + esc(r.body.error === "trial_used" ? "You have used today's free full report. To see the rest of the information now, the full report costs $10." : (r.body.detail || "The order could not be created just now. Try again in a minute.")) + "</p>"); return; }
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
  const SECTIONS = [["summary", "Score"], ["plain", "In plain words"], ["mcis", "Scorecard and hard risk gates"], ["dna", "Token digital DNA"], ["before", "Before you buy"], ["exit", "Executable exit: what a sale would really return"], ["contract", "Contract"], ["market", "Market and price history"], ["quant", "Quantitative risk"], ["holders", "The 100 largest holders"], ["fairness", "PoEF fairness index"], ["launch", "The launch"], ["creator", "The creator's past tokens"], ["pumps", "Pumps: when, how much money, and who"], ["pnl", "Who is making money: profit and loss, smart money"], ["liquidity", "Liquidity added and withdrawn"], ["trading", "Trading patterns"], ["wallets", "Linked and fresh wallets"], ["regime", "Market regime"], ["notpub", "Probabilities, simulations and survival: not published"], ["evidence", "Evidence, data quality and methodology"], ["verdict", "Summary: what this report means"]];
  const FULL_ONLY = { plain: 1, mcis: 1, regime: 1, evidence: 1, creator: 1, trading: 1, wallets: 1, pumps: 1, pnl: 1, liquidity: 1, verdict: 1 };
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
      SECTIONS.filter(([id]) => id !== "summary").map(([id, title]) => '<section class="part" id="s-' + id + '"><header><h2>' + esc(title) + "</h2></header>" + (FULL_ONLY[id] && !full ? '<div class="locked">In the full investigation.</div>' : '<div class="loading">Reading…</div>') + "</section>").join("");
    let core;
    try { core = await part(o, "core"); } catch (e) { $("hero").querySelector("p").innerHTML = '<span class="err">' + esc(e.message) + "</span>"; return; }
    hero(o, core, null); before(core); contract(core); market(core); holders(core); launch(core);
    cover(o, core); const I = window.POEF_INTEL; if (I) { try { dna(core); exitView(core); quantView(core, I); fairnessView(core, I); notPublished(); } catch (e) { console.error(e); } }
    if (!full) return;
    const R = { core };
    const fill = (id, fn) => part(o, id).then((d) => { R[id] = d; return fn(d); }).catch((e) => { sec(id).querySelector(".loading").outerHTML = '<p class="err">' + esc(e.message) + "</p>"; });
    // one part after another: the data provider allows a few requests a second
    await fill("creator", (d) => creator(d.creator, core)); await fill("pumps", async (d) => { let who = null; try { who = (await part(o, "pumpers")).pumpers; } catch (e) { /* shown without profiles */ } pumpsView(d.pumps, who); });
    await fill("pnl", (d) => pnlView(d.pnl)); await fill("liquidity", (d) => liquidityView(d.liquidity));
    await fill("trading", (d) => trading(d.trading)); await fill("wallets", (d) => wallets(d.wallets));
    let rule = null; try { const s = await part(o, "score"); rule = s.score; hero(o, core, s.score); verdict(R, s.score); } catch (e) { verdict(R, null); }
    if (I) { try { const sc = I.scorecard(R), g = I.gates(R); mcisView(sc, g, rule); plainView(R, sc, g); regimeView(sc.regime); evidenceView(o, R, sc, g, rule); } catch (e) { console.error(e); } }
  }
  function body(id, html) { const s = sec(id); s.querySelectorAll(".loading,.err,.content").forEach((x) => x.remove()); s.insertAdjacentHTML("beforeend", '<div class="content">' + html + "</div>"); }
  function unavailable(x) { return '<p class="muted">Not available: ' + esc((x && x.why) || "no data") + ".</p>"; }

  function hero(o, c, s) {
    const t = c.token || {}, name = t.name ? esc(t.name) + (t.symbol ? ' <span class="muted" style="font-size:20px">' + esc(t.symbol) + "</span>" : "") : tok(o.address);
    const ring = s ? (() => { const a = Math.max(0, Math.min(100, s.score)) / 100, r = 70, L = 2 * Math.PI * r;
      return '<div class="seal"><svg viewBox="0 0 168 168" aria-hidden="true"><circle cx="84" cy="84" r="' + r + '" fill="none" stroke="#232A38" stroke-width="10"/><circle cx="84" cy="84" r="' + r + '" fill="none" stroke="#D4AF37" stroke-width="10" stroke-linecap="round" stroke-dasharray="' + (L * a).toFixed(1) + " " + L.toFixed(1) + '" transform="rotate(-90 84 84)"/></svg><div class="n">' + s.score + "<small>OF 100</small></div></div>"; })()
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
    const bars = daily.map((d, i) => '<rect x="' + (x(i) - 3).toFixed(1) + '" y="' + (H - (d[2] / vmax) * 26).toFixed(1) + '" width="6" height="' + ((d[2] / vmax) * 26).toFixed(1) + '" fill="#2B3344"/>').join("");
    const line = daily.map((d, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(d[1]).toFixed(1)).join(" ");
    return '<div class="chart"><svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="Daily closing price and volume, last ' + daily.length + ' days">' + bars + '<path d="' + line + '" fill="none" stroke="#D4AF37" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="small muted" style="display:flex;justify-content:space-between"><span>' + esc(daily[0][0]) + "</span><span>Daily close (gold) and volume (bars), " + daily.length + " days · high " + usd(hi) + " · low " + usd(lo) + "</span><span>" + esc(daily[daily.length - 1][0]) + "</span></div></div>";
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

  // ---------- PoEF intelligence layer (MCIR 1.0): additions built on the parts above; see report-intel.js ----------
  const GATE_TAG = { CLEAR: "pass", CAUTION: "warn", CRITICAL: "fail", BLOCKED: "fail", UNKNOWN: "gold" };
  const STATE_TAG = { Verified: "pass", Observed: "gold", Estimated: "warn", Inferred: "warn", Research: "gold", "Not measured": "fail" };
  const stateTag = (s) => '<span class="tag ' + (STATE_TAG[s] || "gold") + '">' + esc(s) + "</span>";
  function cover(o, c) {
    const t = c.token || {}, old = document.getElementById("pcover"); if (old) old.remove();
    $("report").insertAdjacentHTML("afterbegin", '<div class="pcover" id="pcover"><div class="pc-brand">PoEF · Proof of Economic Fairness</div><h1>' + esc(t.name || short(c.address)) + (t.symbol ? " <span>" + esc(t.symbol) + "</span>" : "") + '</h1><p class="mono">' + esc(c.address) + "</p><table><tbody><tr><td>Report</td><td>" + esc(o.tier_name || "Full investigation") + "</td></tr><tr><td>Chain</td><td>" + esc(c.chain || "solana") + "</td></tr><tr><td>Read at</td><td>" + esc(c.read_at && c.read_at.slot ? "slot " + num(c.read_at.slot) : "") + " · " + date(new Date().toISOString()) + "</td></tr><tr><td>Version</td><td>" + esc(window.POEF_INTEL ? window.POEF_INTEL.VERSION.report + " · " + window.POEF_INTEL.VERSION.scoring : "MCIR 1.0") + '</td></tr></tbody></table><p class="pc-note">A reading of on-chain risk and evidence. Not financial advice, not a price prediction, not a guarantee of safety.</p></div>');
  }
  function dna(c) {
    const t = c.token || {}, l = c.launch || {}, d = c.diligence || {}, m = c.market || {}, h = c.holders || {};
    const rows = [
      ["Name / symbol", esc((t.name || "–") + (t.symbol ? " · " + t.symbol : "")), "Verified", "token metadata"],
      ["Contract address", tok(c.address), "Verified", "chain"],
      ["Token program", esc(t.program || "–"), "Verified", "chain"],
      ["Total supply", num(t.supply), "Verified", "chain"],
      ["Launch venue", esc((l.creation_block && l.creation_block[0] && l.creation_block[0].source) || "–"), l.creation_tx ? "Verified" : "Observed", "creation transaction"],
      ["Created", l.created_at ? date(l.created_at) + (d.age_days != null ? " (" + num(d.age_days) + " days)" : "") : "–", l.created_at ? "Verified" : "Observed", "creation transaction"],
      ["Creator", l.creator ? acct(l.creator) : "–", l.creator ? "Verified" : "Observed", "creation transaction"],
      ["Graduated from the curve", d.graduated == null ? "–" : d.graduated ? "Yes" : "No", "Observed", "pools found"],
      ["Holders", num(h.holders) + (h.complete === false ? " (partial count)" : ""), h.complete === false ? "Estimated" : "Verified", "token accounts"],
      ["Pools / main pool", num(m.pools) + (c.main_pool ? " · " + acct(c.main_pool) : ""), "Observed", "market data"],
      ["Price / market value", usd(m.price_usd) + " · " + usd(m.market_cap), "Observed", "market data"],
      ["Published links", d.links ? num(d.links.count) + " of 3" + (d.links.x_kind ? " (X: " + esc(d.links.x_kind) + ")" : "") : "–", "Observed", "token metadata"],
      ["Community, narrative, influencers", "not measured", "Not measured", "no licensed social data source yet"],
    ];
    body("dna", '<p class="small muted">Every fact carries its evidence state. Verified: read from the chain. Observed: read from a data provider. Estimated: computed with a stated method. Inferred: a pattern, not proof. Not measured: left out, never filled in.</p><div class="scroll"><table><thead><tr><th>Field</th><th>Value</th><th>State</th><th>Source</th></tr></thead><tbody>' +
      rows.map((r) => "<tr><td>" + r[0] + "</td><td>" + r[1] + "</td><td>" + stateTag(r[2]) + '</td><td class="small muted">' + esc(r[3]) + "</td></tr>").join("") + "</tbody></table></div>");
  }
  function exitView(c) {
    const ee = c.diligence && c.diligence.executable_exit, ex = c.diligence && c.diligence.exit;
    if (!ee || !ee.quotes || !ee.quotes.length) { body("exit", ex ? '<p class="muted">Routing quotes were not read for this report; the estimate from the deepest pool is in "Before you buy" (' + esc(ex.rule) + ").</p>" : unavailable(null)); return; }
    const q = ee.quotes;
    const chart = hbars(q.map((x) => ({ label: "Sell " + usd(x.position_usd), value: x.route ? x.loss_pct : 100, text: x.route ? pct(x.loss_pct) + " lost" : "no route", tip: "Sell " + usd(x.position_usd) + ": " + (x.route ? "receive " + usd(x.net_usd) + ", " + pct(x.loss_pct) + " lost" : "no route"), color: !x.route || x.loss_pct >= 10 ? C.red : x.loss_pct >= 3 ? C.amber : C.green })), { title: "Executable exit", caption: "Share of a position lost when it is sold into USDC along the route a router would take today.", labelWidth: 150 });
    body("exit", chart + '<div class="scroll"><table><thead><tr><th class="r">Position</th><th class="r">You would receive</th><th class="r">Lost</th><th class="r">Exit efficiency</th><th class="r">Price impact</th><th>Route</th></tr></thead><tbody>' +
      q.map((x) => '<tr><td class="r">' + usd(x.position_usd) + '</td><td class="r">' + (x.route ? usd(x.net_usd) : "–") + '</td><td class="r">' + (x.route ? pct(x.loss_pct) : "–") + '</td><td class="r">' + (x.route ? pct(Math.round((100 - x.loss_pct) * 10) / 10) : "–") + '</td><td class="r">' + (x.route ? pct(x.price_impact_pct) : "–") + "</td><td>" + (x.route ? num(x.hops) + " hop(s)" + (x.venues ? ": " + esc(x.venues.join(", ")) : "") : '<span class="tag fail">no route</span>') + "</td></tr>").join("") + "</tbody></table></div>" +
      '<p class="small muted" style="margin-top:8px">' + esc(ee.source) + (ee.read_at ? ", read " + date(ee.read_at) : "") + ". " + esc(ee.note || "A quote is what a router offers at that moment; it is not a guarantee, and it changes with every trade.") + "</p>");
  }
  function quantView(c, I) {
    const d = c.market && c.market.history && c.market.history.daily, q = I.quant(d);
    if (!q) { body("quant", '<p class="muted">Not enough daily prices to measure risk (at least 3 days are needed).</p>'); return; }
    const p100 = (x) => (x == null ? "–" : pct(Math.round(x * 1000) / 10)), r2 = (x) => (x == null ? "–" : num(x, 2));
    body("quant", hbars([{ label: "Typical daily move", value: q.sd * 100, text: p100(q.sd), color: C.blue }, { label: "Bad day, 1 in 20 (VaR 95)", value: q.var95 * 100, text: p100(q.var95) + " loss", color: C.amber }, { label: "Average of those bad days (ES 95)", value: q.es95 * 100, text: p100(q.es95) + " loss", color: C.red }, { label: "Worst day", value: q.worst_day * 100, text: p100(q.worst_day) + " loss", color: C.red }, { label: "Largest fall from a peak", value: q.mdd * 100, text: p100(q.mdd), color: C.red }], { title: "Quantitative risk", caption: "From " + q.days + " daily closing prices. Historical measures describe the past; they do not predict the next move.", labelWidth: 260 }) +
      '<div class="stats">' + stat(p100(q.sd), "daily volatility (standard deviation of log returns)") + stat(p100(q.ann_vol), "annualised volatility (×√365)") + stat(p100(q.downside), "downside deviation") + stat(p100(q.mdd), "maximum drawdown") + stat(p100(q.var95), "historical VaR 95, one day") + stat(p100(q.es95), "expected shortfall 95, one day") + stat(r2(q.sharpe), "Sharpe ratio, daily, risk-free 0") + stat(r2(q.sortino), "Sortino ratio, daily") + stat(num(q.n), "returns in the sample") + "</div>" +
      '<p class="small muted" style="margin-top:8px">' + (q.reliable ? "Sample of " + q.n + " daily returns: enough to describe, too few for confident statistics." : "Sample of only " + q.n + " daily returns: below the 30 needed, so read these as rough.") + " Meme coins have fat tails: losses larger than these figures happen more often than a normal distribution suggests.</p>");
  }
  function lorenz(pts, gini) {
    const W = 320, H = 220, P = 30, X = (x) => P + x * (W - 2 * P), Y = (y) => H - P - y * (H - 2 * P);
    const path = pts.map((p, i) => (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1)).join(" ");
    return '<div class="chart lorenz"><svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Lorenz curve"><rect x="' + P + '" y="' + P + '" width="' + (W - 2 * P) + '" height="' + (H - 2 * P) + '" fill="none" stroke="#243047"/><line x1="' + X(0) + '" y1="' + Y(0) + '" x2="' + X(1) + '" y2="' + Y(1) + '" stroke="#4A5568" stroke-dasharray="4 4"/><path d="' + path + ' L' + X(1) + " " + Y(0) + ' Z" fill="rgba(212,180,110,.14)"/><path d="' + path + '" fill="none" stroke="' + C.gold + '" stroke-width="2"/>' +
      pts.filter((_, i) => i % Math.max(1, Math.floor(pts.length / 20)) === 0).map((p) => '<circle class="mark" cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="5" fill="transparent"' + tip(Math.round(p[0] * 100) + "% of these wallets hold " + Math.round(p[1] * 100) + "% of their tokens") + "/>").join("") +
      '<text x="' + X(0.5) + '" y="' + (H - 8) + '" text-anchor="middle" class="cl" style="font-size:11px">wallets, smallest to largest</text><text x="' + (X(0.02)) + '" y="' + (P - 8) + '" class="cl" style="font-size:11px">share of their tokens</text></svg><div class="small muted">Lorenz curve of the largest wallets (pools left out). The dashed line is perfect equality; Gini ' + num(gini, 2) + ".</div></div>";
  }
  function fairnessView(c, I) {
    const k = I.concentration(c.holders && c.holders.rows), h = c.holders || {}, l = c.launch || {};
    if (!k) { body("fairness", '<p class="muted">Too few wallets were read to measure concentration.</p>'); return; }
    // PFI components, each 0–100 (higher = fairer); equal weights while the index is in research
    const comp = [["Spread of holdings (1 − HHI × 10)", clamp100(100 - k.hhi * 1000)], ["Equality among the largest wallets (1 − Gini)", clamp100(100 - k.gini * 100)], ["Ten largest wallets hold little (top 10)", h.people_top10_pct == null ? null : clamp100(100 - h.people_top10_pct * 2)],
      ["Launch not captured (bundles and snipers now)", l.bundle ? clamp100(100 - 4 * ((l.bundle.still_hold_pct || 0) + ((l.snipers && l.snipers.still_hold_pct) || 0))) : null], ["Creator does not hold a large share", l.creator_holds_pct == null ? null : clamp100(100 - l.creator_holds_pct * 5)]];
    const got = comp.filter((x) => x[1] != null), pfi = got.length ? Math.round(got.reduce((a, x) => a + x[1], 0) / got.length) : null;
    body("fairness", '<div class="two"><div>' + lorenz(k.lorenz, k.gini) + "</div><div>" + '<div class="stats">' + stat(pfi == null ? "–" : pfi + " / 100", "PoEF fairness index (PFI), research") + stat(num(k.hhi, 4), "HHI of the largest wallets (1 = one owner)") + stat(num(k.gini, 2), "Gini (0 = equal, 1 = one owner)") + stat(num(k.eligible), "wallets measured") + stat(pct(k.share_of_supply), "of the supply they hold") + "</div></div></div>" +
      hbars(comp.map((x) => ({ label: x[0], value: x[1] == null ? 0 : x[1], text: x[1] == null ? "not measured" : x[1] + " / 100", color: x[1] == null ? C.gray : x[1] >= 70 ? C.green : x[1] >= 40 ? C.amber : C.red })), { title: "PFI components", caption: "Each PFI component, 0–100 (higher is fairer).", labelWidth: 420 }) +
      '<p class="small muted" style="margin-top:8px">' + esc(I.VERSION.fairness) + ": the mean of the components that could be measured; a component that could not be read is left out, never counted as neutral. HHI and Gini are over the largest wallets the report read, not every holder.</p>");
  }
  const clamp100 = (x) => Math.max(0, Math.min(100, Math.round(x)));
  function mcisView(sc, g, rule) {
    const col = (v) => (v == null ? C.gray : v >= 70 ? C.green : v >= 40 ? C.amber : C.red), crit = g.overall === "CRITICAL";
    body("mcis", '<div class="stats">' + stat(sc.mcis == null ? "–" : sc.mcis + " / 100", "MCIS composite (provisional weights)") + stat(sc.data_confidence + " / 100", "data confidence") + stat('<span class="tag ' + GATE_TAG[g.overall] + '">' + g.overall + "</span>", "hard risk gates, overall") + (rule != null ? stat(rule.score + " / 100", "rule score (the score at the top)") : "") + "</div>" +
      (crit ? '<p class="err" style="margin-top:10px">A critical gate failed. Under the PoEF rules a critical gate overrides any score: read the gate below before anything else.</p>' : "") +
      hbars(sc.rows.map((r) => ({ label: r.label + " (" + r.weight + "%)", value: r.value == null ? 0 : r.value, text: r.value == null ? "not measured, left out" : r.value + " / 100", color: col(r.value) })), { title: "MCIS components", caption: "Each component scored 0–100 from the data in this report. Components that were not measured are left out of the composite, not counted as neutral; " + sc.measured_weight + "% of the weight was measured.", labelWidth: 330 }) +
      '<h3 style="margin-top:16px">Hard risk gates</h3><div class="scroll"><table><thead><tr><th>Gate</th><th>State</th><th>Evidence</th></tr></thead><tbody>' + g.list.map((x) => "<tr><td>" + esc(x.label) + '</td><td><span class="tag ' + GATE_TAG[x.state] + '">' + x.state + "</span></td><td>" + esc(x.evidence) + "</td></tr>").join("") + "</tbody></table></div>" +
      '<p class="small muted" style="margin-top:8px">Gates are evidence checks: CLEAR, CAUTION, CRITICAL, or UNKNOWN when the evidence could not be read. A high score never clears a critical gate. The weights are engineering defaults, not validated predictions, and will change only after backtesting.</p>');
  }
  function plainView(R, sc, g) {
    const c = R.core || {}, d = c.diligence || {}, ee = d.executable_exit, q10 = ee && ee.quotes && ee.quotes.find((x) => x.position_usd === 10000), h = c.holders || {}, pn = R.pnl && R.pnl.pnl, t = R.trading && R.trading.trading, cr = R.creator && R.creator.creator;
    const qa = [
      ["Can the contract be used against holders?", g.list.slice(0, 5).some((x) => x.state === "CRITICAL") ? "Yes: at least one control is still active. See the gates." : g.list.slice(0, 5).every((x) => x.state === "CLEAR") ? "No: no new tokens can be made, no one can freeze holders, and there is no transfer fee, pause or permanent delegate." : "Partly unknown: some controls could not be read."],
      ["Can I sell, and what would it cost?", q10 && q10.route ? "A $10,000 sale would return about " + usd(q10.net_usd) + " today (" + pct(q10.loss_pct) + " lost)." : d.exit ? "A $10,000 sale would move the price about " + pct(d.exit.sell_10k_impact_pct) + " on the deepest pool." : "Not measured."],
      ["Do a few wallets hold most of it?", h.people_top10_pct == null ? "Not measured." : "The ten largest wallets hold " + pct(h.people_top10_pct) + " of the supply" + (sc.conc ? "; Gini among the largest is " + num(sc.conc.gini, 2) : "") + "."],
      ["Has the creator launched before, and how did it go?", cr && cr.available ? num(cr.coins_total || (cr.coins || []).length) + " tokens from this wallet; " + pct(cr.graduated_pct) + " left the curve." : "Not measured."],
      ["Is the volume real?", t && t.available && t.real_volume_pct != null ? pct(t.real_volume_pct) + " of the recent volume shows none of the manipulation patterns checked." : "Not measured."],
      ["Who is in profit right now?", pn && pn.available ? pn.in_profit + " of the wallets followed are in profit, " + pn.in_loss + " in loss." : "Not measured."],
      ["How violent is the price?", sc.quant ? "A typical day moves about " + pct(Math.round(sc.quant.sd * 1000) / 10) + "; it once fell " + pct(Math.round(sc.quant.mdd * 1000) / 10) + " from a peak." : "Not measured."],
      ["What phase is the market in?", sc.regime.label + ": " + sc.regime.why + "."],
    ];
    body("plain", '<div class="plain">' + qa.map((x) => "<div><b>" + esc(x[0]) + "</b><p>" + esc(x[1]) + "</p></div>").join("") + '</div><p class="small muted" style="margin-top:8px">Short answers from the sections below. Each one links back to evidence you can open; none of them is a buy or sell signal.</p>');
  }
  function regimeView(r) {
    body("regime", '<div class="stats">' + stat(esc(r.label), "market regime, rule-based") + "</div><p>" + esc(r.why.charAt(0).toUpperCase() + r.why.slice(1)) + '.</p><p class="small muted">Labels: Expansion, Euphoria, Distribution, Decline, Collapse, Range, Unknown. They come from fixed rules over prices and pumps (rule set 0.1), not from a trained model, and describe the recent past, not the future.</p>');
  }
  function notPublished() {
    const rows = [["Probability of a rug pull, of a collapse, or of a price target", "No model is validated yet on a held-out set of tokens with known outcomes."], ["Expected value of a trade", "Needs validated probabilities; publishing it without them would be a guess presented as a number."], ["Monte Carlo price paths", "Simulated paths look precise but only repeat the assumptions fed into them."], ["Token survival curves (Kaplan–Meier, Cox)", "Need a labelled history of tokens and their outcomes that PoEF is still building."], ["Community, narrative and influencer quality", "No licensed source of social data is connected; these are left out of the score, not guessed."]];
    body("notpub", '<p>PoEF publishes a number only when the method behind it has been checked. These are being researched and are deliberately left out:</p><div class="scroll"><table><thead><tr><th>Not published</th><th>Why</th></tr></thead><tbody>' + rows.map((r) => "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td></tr>").join("") + "</tbody></table></div>");
  }
  function evidenceView(o, R, sc, g, rule) {
    const I = window.POEF_INTEL, parts = ["core", "creator", "trading", "wallets", "pumps", "pumpers", "pnl", "liquidity"];
    const src = [["Solana chain (RPC, token accounts, parsed transactions)", "Helius", "Verified"], ["Prices, pools, daily history, trades, holder counts", "CoinGecko on-chain", "Observed"], ["Sale routes and quotes", "Jupiter", "Observed"], ["Wallet links, bundles, snipers, wash trading", "PoEF rules over the chain data", "Inferred"], ["Scores, gates, PFI, regime", "PoEF methods below", "Estimated"]];
    const can = !o.trial;
    body("evidence", '<h3>Sources</h3><div class="scroll"><table><thead><tr><th>Data</th><th>Source</th><th>State</th></tr></thead><tbody>' + src.map((r) => "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td><td>" + stateTag(r[2]) + "</td></tr>").join("") + "</tbody></table></div>" +
      '<h3 style="margin-top:16px">Data quality</h3><div class="stats">' + stat(sc.data_confidence + " / 100", "data confidence") + stat(parts.filter((p) => R[p]).length + " of " + parts.length, "report parts read") + stat(sc.measured_weight + "%", "of the score weight measured") + stat(g.list.filter((x) => x.state === "UNKNOWN").length, "gates that could not be read") + "</div>" +
      '<h3 style="margin-top:16px">Methods</h3><ul class="vl"><li>MCIS: weighted mean of ten components (weights ' + I.WEIGHTS.map((w) => w[2]).join("/") + "), unmeasured components excluded and the weights renormalised. Weights are provisional.</li><li>Hard gates: evidence checks; a critical gate overrides any score.</li><li>Quantitative risk: daily log returns of closing prices; volatility, downside deviation, maximum drawdown, historical VaR and expected shortfall at 95%, Sharpe and Sortino with a zero risk-free rate.</li><li>Concentration: Herfindahl–Hirschman index and Gini over the largest wallets, pools left out; Lorenz curve.</li><li>Executable exit: router quotes for selling each position into USDC, 1% slippage limit.</li><li>Rule score: the PoEF rule set " + esc((R.core && R.core.rule_set) || "") + (rule && rule.deductions ? ", " + rule.deductions.length + " deductions applied" : "") + ".</li></ul>" +
      '<h3 style="margin-top:16px">Limitations</h3><ul class="vl"><li>The chain is read at one moment; holdings, liquidity and prices change with every trade.</li><li>Wallet links and manipulation patterns are inferences: a shared funder can be an exchange or a payment service.</li><li>Only the largest wallets are followed for profit, funding and concentration.</li><li>Historical risk measures describe the past and do not predict the price.</li></ul>' +
      '<p class="small muted">Versions: ' + esc(I.VERSION.report + " · " + I.VERSION.scoring + " · " + I.VERSION.fairness + " · " + I.VERSION.rules) + ". Report read " + date(new Date().toISOString()) + ".</p>" +
      (can ? '<div class="actions noprint" style="margin-top:12px"><button class="btn ghost" id="exjson" type="button">Download the data (JSON)</button><button class="btn ghost" id="excsv" type="button">Download the tables (CSV)</button></div>' : '<p class="small muted noprint">Data downloads come with a paid report.</p>'));
    if (!can) return;
    const save = (name, text, type) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); };
    const base = "PoEF-" + ((R.core.token && R.core.token.symbol) || short(R.core.address)).replace(/[^\w-]/g, "") + "-MCIR";
    $("exjson").onclick = () => save(base + ".json", JSON.stringify({ version: I.VERSION, address: R.core.address, generated_at: new Date().toISOString(), scorecard: { mcis: sc.mcis, data_confidence: sc.data_confidence, components: sc.rows, regime: sc.regime, quant: sc.quant, concentration: sc.conc && { hhi: sc.conc.hhi, gini: sc.conc.gini, eligible: sc.conc.eligible } }, gates: g, rule_score: rule, parts: R }, null, 2), "application/json");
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

  // ---------- start ----------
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
