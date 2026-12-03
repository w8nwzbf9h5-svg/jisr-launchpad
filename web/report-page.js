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
      '<div class="tier full" style="margin-top:16px"><h3>Full investigation</h3><div class="price">$25</div><ul><li>Before you buy: what it costs to get out ($1K, $10K, $50K), the links it publishes, other tokens with the same ticker, what the first 70 buyers did</li><li>Every contract check with its evidence</li><li>The 100 largest holders, and every bundle, sniper and insider wallet</li><li>Market data and price history</li><li>The creator\'s wallet: tokens it launched, how many graduated, how many still traded after a day</li><li>Pumps: when they happened, how much money came in, whether the buyers still hold, and whether they are long-term holders or hot money</li><li>Who is making money: profit and loss of the largest holders and pump buyers, their average buy price, smart money</li><li>Liquidity added and withdrawn, and by whom</li><li>Trading: wallets that sell and buy back, bots, real volume share, average and median trade</li><li>Wallets: holders funded from one source, fresh wallets</li><li>A score out of 100, every point explained</li></ul><div id="trialbox"></div><button class="btn" data-tier="full">Buy the full investigation · $25</button></div>' +
      "</div>";
    freeSummary(ca); trialOffer(ca);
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
    } else box.innerHTML = '<p class="muted small" style="margin:4px 0 10px">You have used today\'s free full report. The next one is free from ' + date(r.body.next_at) + ". To see the rest of the information now, the full report costs $25.</p>";
  }
  async function order(address, tier, btn) {
    btn.disabled = true;
    const r = await api("/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ address, tier }) });
    btn.disabled = false;
    if (r.status !== 201) { $("pick").insertAdjacentHTML("beforeend", '<p class="err">' + esc(r.body.error === "trial_used" ? "You have used today's free full report. To see the rest of the information now, the full report costs $25." : (r.body.detail || "The order could not be created just now. Try again in a minute.")) + "</p>"); return; }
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
  function copyBtn(v) { return '<button class="copy noprint" type="button" data-copy="' + esc(v) + '">Copy</button>'; }
  function showOrder(o) {
    $("start").style.display = "none";
    if (o.status === "paid") { $("paybox").innerHTML = ""; return load(o); }
    $("paybox").innerHTML = '<div class="panel"><h2>Pay ' + esc(o.pay.amount) + " USDC</h2>" +
      '<p class="muted">' + esc(o.tier_name) + " for " + tok(o.address) + ". The last digits of the amount identify your payment; send the exact amount.</p>" +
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
      if (r.status === 200 && r.body.status === "paid") { clearInterval(polling); $("waitline").innerHTML = '<span class="ok">Payment confirmed on the chain: ' + txl(r.body.paid.signature) + "</span>"; setTimeout(() => { $("paybox").innerHTML = ""; load(r.body); }, 900); }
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
  const SECTIONS = [["summary", "Score"], ["before", "Before you buy"], ["contract", "Contract"], ["market", "Market and price history"], ["holders", "The 100 largest holders"], ["launch", "The launch"], ["creator", "The creator's past tokens"], ["pumps", "Pumps: when, how much money, and who"], ["pnl", "Who is making money: profit and loss, smart money"], ["liquidity", "Liquidity added and withdrawn"], ["trading", "Trading patterns"], ["wallets", "Linked and fresh wallets"]];
  const FULL_ONLY = { creator: 1, trading: 1, wallets: 1, pumps: 1, pnl: 1, liquidity: 1 };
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
    if (!full) return;
    const fill = (id, fn) => part(o, id).then(fn).catch((e) => { sec(id).querySelector(".loading").outerHTML = '<p class="err">' + esc(e.message) + "</p>"; });
    // one part after another: the data provider allows a few requests a second
    await fill("creator", (d) => creator(d.creator, core)); await fill("pumps", async (d) => { let who = null; try { who = (await part(o, "pumpers")).pumpers; } catch (e) { /* shown without profiles */ } pumpsView(d.pumps, who); });
    await fill("pnl", (d) => pnlView(d.pnl)); await fill("liquidity", (d) => liquidityView(d.liquidity));
    await fill("trading", (d) => trading(d.trading)); await fill("wallets", (d) => wallets(d.wallets));
    try { const s = await part(o, "score"); hero(o, core, s.score); } catch (e) { /* the parts are shown */ }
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
      (o.trial ? '<p class="small muted noprint" style="margin-top:12px">Free report: shown on this site only, until ' + date(o.expires_at) + '. The $25 full investigation adds a PDF and a link kept for 90 days.</p>'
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
    if (d.copycats && !d.copycats.error) { const cc = d.copycats, t = cc.older && cc.deeper ? "fail" : cc.others ? "warn" : "pass";
      h += row(t, cc.others ? cc.others + " other Solana token" + (cc.others > 1 ? "s" : "") + " use the ticker " + esc(cc.symbol) : "No other Solana token found with the ticker " + esc(cc.symbol),
        cc.others ? (cc.older || 0) + " of them started trading before this token and " + (cc.others - (cc.older || 0)) + " after it, which is how copies of a rising coin appear; " + (cc.deeper || 0) + " show deeper liquidity. Buy by the address, never by the name: " + cc.list.slice(0, 5).map((o) => tok(o.mint) + " " + usd(o.liquidity_usd)).join(", ") : "Searched by ticker in public pool data."); }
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
      (h ? spark(h.daily) : "") + '<p class="small muted" style="margin-top:10px">Main pool: ' + esc(m.main_pool.dex) + " " + acct(m.main_pool.address) + " (" + esc(m.main_pool.quote) + ", " + usd(m.main_pool.liquidity_usd) + "). Source: " + esc(m.source) + ".</p>");
  }
  function holders(c) {
    const h = c.holders || {};
    if (!h.rows) { body("holders", unavailable(h)); return; }
    const creator = c.launch && c.launch.creator;
    body("holders", '<div class="stats">' + stat(num(h.holders), "holders") + stat(pct(h.people_top10_pct), "ten largest wallets") + stat(pct(h.people_top100_pct), "largest wallets in the top 100") + stat(pct(h.pools_pct), "held by pools and programs") + (c.launch && c.launch.available ? stat(pct(c.launch.creator_holds_pct), "held by the creator") : "") + "</div>" +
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
    body("launch", '<dl class="kv"><dt>Created</dt><dd>' + date(l.created_at) + " · slot " + num(l.created_slot) + " · " + txl(l.creation_tx) + "</dd><dt>Creator</dt><dd>" + acct(l.creator) + (l.creator_first_buy ? " · bought " + num(l.creator_first_buy.received) + " at launch" : "") + "</dd></dl>" +
      '<div class="stats">' + stat(num(l.bundle.wallets), "wallets in the creation block (bundle)") + stat(pct(l.bundle.took_pct), "taken by the bundle") + stat(pct(l.bundle.still_hold_pct), "the bundle still holds") +
      stat(num(l.snipers.wallets), "snipers in the next 3 blocks") + stat(pct(l.snipers.took_pct), "taken by snipers") + stat(pct(l.snipers.still_hold_pct), "snipers still hold") + "</div>" +
      (l.insiders ? '<div class="stats" style="margin-top:10px">' + stat(num(l.insiders.wallets), "insiders: wallets that got the token straight from the creator") + stat(pct(l.insiders.received_pct), "given to insiders") + stat(pct(l.insiders.still_hold_pct), "insiders still hold") + "</div>" : "") +
      (l.bundle.list.length ? '<h3 style="margin-top:16px">Bundle wallets</h3>' + walletList(l.bundle.list) : "") + (l.insiders && l.insiders.list.length ? '<h3 style="margin-top:16px">Insiders</h3>' + walletList(l.insiders.list.map((x) => Object.assign({ signature: "" }, x))) : "") + (l.snipers.list.length ? '<h3 style="margin-top:16px">Snipers</h3>' + walletList(l.snipers.list) : ""));
  }
  function creator(cr, core) {
    if (!cr || !cr.available) { body("creator", unavailable(cr)); return; }
    const t0 = core.launch && core.launch.created_at ? Date.parse(core.launch.created_at) : null;
    const after = t0 ? cr.coins.filter((x) => Date.parse(x.created) > t0).length : null;
    body("creator", '<div class="stats">' + stat(num(cr.launched), "tokens launched from this wallet (" + num(cr.transactions_read) + " transactions read)") + stat(num(cr.graduated) + " of " + num(cr.checked), "graduated from the bonding curve (" + pct(cr.graduated_pct) + ")") +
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
    let h = '<p class="small muted">A pump here is a rise where the price at least doubled within 48 hours, found in ' + num(p.hours_read) + " hours of hourly prices (since " + date(p.from) + ").</p>" +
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
  function pnlView(p) {
    if (!p || !p.available) { body("pnl", unavailable(p)); return; }
    const sm = new Set(p.smart_money || []);
    const money = (n) => (n == null ? "–" : (n >= 0 ? "+" : "−") + usd(Math.abs(n)));
    body("pnl", '<div class="stats">' + stat(p.in_profit + " / " + p.in_loss, "wallets in profit / in loss on this token") + stat(num((p.smart_money || []).length), "smart money: made over $1,000 here, bought at a third of today's price or less") +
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
    body("trading", '<p class="small muted">The latest ' + num(t.swaps_read) + " transactions in the main pool " + acct(t.pool) + ", covering the last " + span + ". Busy pools are read over a shorter window; the 24-hour totals are in the market section." +
      (t.routed_through_programs != null ? " Of these, " + num(t.trades + a.transactions) + " moved the token to or from the wallet that sent them, " + num(t.routed_through_programs) + " moved it through other programs (aggregators or arbitrage bots), and " + num(t.did_not_move_token) + " did not move it. The shares below are of the first group." : "") + "</p>" +
      '<div class="stats">' + stat(num(t.traders), "traders") + stat(num(t.buys) + " / " + num(t.sells), "buys / sells") + stat(usd(t.avg_trade_usd), "average trade") + stat(usd(t.median_trade_usd), "median trade") +
      stat(pct(t.wash.volume_pct), "volume from wallets that sell and buy back (" + t.wash.wallets + " wallets)") + stat(pct(t.bots.volume_pct), "volume from bots trading one size (" + t.bots.wallets + " wallets)") + stat(pct(a.volume_pct), "bought and sold back in one transaction (" + num(a.transactions) + " transactions, " + num(a.wallets) + " wallets)") + stat(pct(real), "volume from none of these patterns") + stat(pct(t.top_traders_volume_pct), "volume from the ten busiest wallets") + "</div>" +
      (t.wash.examples.length ? '<h3 style="margin-top:16px">Wallets that sell and buy back</h3><table><thead><tr><th>Wallet</th><th class="r">Buys</th><th class="r">Sells</th><th class="r">Net tokens</th></tr></thead><tbody>' + t.wash.examples.map((x) => "<tr><td>" + acct(x.wallet) + '</td><td class="r">' + x.buys + '</td><td class="r">' + x.sells + '</td><td class="r">' + num(x.net_tokens) + "</td></tr>").join("") + "</tbody></table>" : "") +
      (t.bots.examples.length ? '<h3 style="margin-top:16px">Bots</h3><table><thead><tr><th>Wallet</th><th class="r">Trades of about one size</th></tr></thead><tbody>' + t.bots.examples.map((x) => "<tr><td>" + acct(x.wallet) + '</td><td class="r">' + x.trades + "</td></tr>").join("") + "</tbody></table>" : ""));
  }
  function wallets(w) {
    if (!w || !w.available) { body("wallets", unavailable(w)); return; }
    body("wallets", '<p class="small muted">The ' + w.checked + " largest wallets" + (w.creator_left_out ? " other than the creator" : "") + ": when each first appeared on the chain, and who sent it its first SOL. " + w.read + " could be read; " + w.from_exchanges + " were first funded from a known exchange.</p>" +
      '<div class="stats">' + stat(num(w.clusters.count), "groups sharing a funder") + stat(pct(w.clusters.hold_pct), "held by those groups") + stat(num(w.fresh.wallets), "fresh wallets") + stat(pct(w.fresh.hold_pct), "held by fresh wallets") + "</div>" +
      '<p class="small muted" style="margin-top:8px">Fresh: ' + esc(w.fresh.rule) + ". A shared funder can also be a service that pays many people; open it before drawing a conclusion.</p>" +
      (w.clusters.list.length ? '<table style="margin-top:8px"><thead><tr><th>Funder</th><th>Wallets it funded</th><th class="r">They hold</th></tr></thead><tbody>' + w.clusters.list.map((c) => "<tr><td>" + acct(c.funder) + (c.by_creator ? ' <span class="tag warn">creator</span>' : "") + "</td><td>" + c.wallets.map(acct).join(" ") + '</td><td class="r">' + pct(c.hold_pct) + "</td></tr>").join("") + "</tbody></table>" : '<p class="muted">No two of these wallets share a funder.</p>') +
      '<div class="scroll" style="margin-top:12px;max-height:300px"><table><thead><tr><th>Wallet</th><th class="r">Share</th><th>First seen</th><th>First funded by</th></tr></thead><tbody>' +
      w.rows.map((r) => "<tr><td>" + acct(r.wallet) + '</td><td class="r">' + pct(r.pct) + "</td><td>" + (r.read ? date(r.first_seen) : "not read") + "</td><td>" + (r.funder ? acct(r.funder) + (r.exchange ? " " + esc(r.exchange) : "") : "–") + "</td></tr>").join("") + "</tbody></table></div>");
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
