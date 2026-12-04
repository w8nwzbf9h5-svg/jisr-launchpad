/* Landing Pad entry: "Try to rug this coin" and the twelve-worlds orbit.
   Loads after next/*.js and next/three.min.js. The Landing Pad side of the simulation uses the arithmetic of web/sandbox.js.
   Hooks: window.LPE_OPEN_WORLDS() opens the orbit; links to #/atlas open it too; deep links skip the intro. */
(function(){
"use strict";
var h=location.hash;window.LPE_SKIP=!!(h&&h!=="#/home"&&h!=="#/"&&h!=="#"&&h.indexOf("#/run/")!==0&&h.indexOf("#/scan/")!==0);
window.LPE_AFTER=function(hash){if(hash&&location.hash!==hash)location.hash=hash;window.scrollTo(0,0);};
window.LPE_ASSET_BASE="next/assets/";
document.addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest('a[href="#/atlas"]'):null;if(a&&window.LPE_OPEN_WORLDS&&!a.closest("#lpe")){e.preventDefault();window.LPE_OPEN_WORLDS();}},true);
var TEMPLATE="\n<canvas id=\"lpe-gl\" aria-hidden=\"true\"></canvas>\n\n\n<div class=\"e-ui\" id=\"lpe-ui\">\n  <header class=\"e-top\">\n    <div class=\"e-brand\">\n      <svg viewBox=\"0 0 64 64\" role=\"img\" aria-label=\"Landing Pad logo\"><rect width=\"64\" height=\"64\" rx=\"14\" fill=\"#0A0D14\"/><path d=\"M14.5 43 A17.5 17.5 0 0 1 49.5 43\" fill=\"none\" stroke=\"#4C7DFF\" stroke-width=\"7\"/><rect x=\"9\" y=\"43\" width=\"46\" height=\"7\" rx=\"2\" fill=\"#F5A524\"/></svg>\n      <span>LANDING <small>PAD</small></span>\n    </div>\n    <div class=\"e-tools\"><span class=\"e-tag e-mono\" id=\"lpe-simtag\">[s] SIMULATION<i> &middot; NOT LIVE DATA</i></span><button class=\"e-snd\" id=\"lpe-snd\" type=\"button\" aria-pressed=\"true\">SOUND ON</button></div>\n  </header>\n  <div class=\"e-head\">\n    <h1>Try to rug this coin.</h1>\n    <p class=\"e-lead\">You are a sniper. You got in first with 8 wallets and you hold 20% of the supply. Everyone else bought after you. Sell everything and see what happens to them.</p>\n  </div>\n  <div class=\"e-band\" id=\"lpe-band\"><span class=\"e-l e-mono\">AN ORDINARY CURVE<br><i>NOTHING UNDER THE PRICE</i></span><span class=\"e-r e-mono\">LANDING PAD<br><i>THE RESERVE UNDER THE FLOOR</i></span></div>\n  <div class=\"e-duel\">\n    <section class=\"e-ord\" aria-label=\"An ordinary curve\">\n      <dl><div><dt>PRICE</dt><dd id=\"lpe-oPrice\">&ndash;</dd></div><div><dt>MOVE</dt><dd id=\"lpe-oMove\">&ndash;</dd></div><div><dt>YOU GET</dt><dd id=\"lpe-oYou\">&ndash;</dd></div><div><dt>CROWD BACK</dt><dd id=\"lpe-oCrowd\">&ndash;</dd></div></dl>\n    </section>\n    <section class=\"e-lp\" aria-label=\"Landing Pad\">\n      <dl><div><dt>PRICE</dt><dd id=\"lpe-lPrice\">&ndash;</dd></div><div><dt>MOVE</dt><dd id=\"lpe-lMove\">&ndash;</dd></div><div><dt>YOU GET</dt><dd id=\"lpe-lYou\">&ndash;</dd></div><div><dt>CROWD BACK</dt><dd id=\"lpe-lCrowd\">&ndash;</dd></div></dl>\n    </section>\n  </div>\n  <div class=\"e-act\" id=\"lpe-act\">\n    <button class=\"e-hold\" id=\"lpe-hold\" type=\"button\" aria-describedby=\"lpe-hint\"><span>HOLD<br>TO DUMP</span></button>\n    <p class=\"e-hint\" id=\"lpe-hint\">200,000,000 coins. Press and hold.</p>\n    <div class=\"e-links\"><button class=\"e-skip\" id=\"lpe-skip\" type=\"button\">Skip to the result</button><button class=\"e-skip e-intro\" id=\"lpe-skipintro\" type=\"button\">Skip the intro</button></div>\n  </div>\n</div>\n\n\n<section class=\"e-verdict\" id=\"lpe-verdict\" aria-live=\"polite\">\n  <div class=\"e-card\">\n    <h2>You tried to rug it.<br><span class=\"e-amber\" id=\"lpe-vLine\">&nbsp;</span></h2>\n    <table class=\"e-tbl\">\n      <thead><tr><th scope=\"col\"></th><th scope=\"col\">ORDINARY CURVE</th><th scope=\"col\">LANDING PAD</th></tr></thead>\n      <tbody>\n        <tr><th scope=\"row\">You walked away with</th><td id=\"lpe-vYouO\">&ndash;</td><td id=\"lpe-vYouL\">&ndash;</td></tr>\n        <tr><th scope=\"row\">The price moved</th><td id=\"lpe-vMoveO\">&ndash;</td><td id=\"lpe-vMoveL\">&ndash;</td></tr>\n        <tr><th scope=\"row\">The crowd can still get back, of what they paid</th><td id=\"lpe-vCrowdO\">&ndash;</td><td id=\"lpe-vCrowdL\">&ndash;</td></tr>\n      </tbody>\n    </table>\n    <div class=\"e-btns\">\n      <button class=\"e-btn e-pri\" id=\"lpe-enter\" type=\"button\">Enter Landing Pad</button>\n      <button class=\"e-btn\" id=\"lpe-again\" type=\"button\">Run it again</button>\n    </div>\n    <p class=\"e-fine\"><span class=\"e-mono\">[s] SIMULATION, NOT LIVE DATA.</span> This shows the fixed-price sale. After a sale sells out the price can rise above the floor: what is paid above the floor can be lost, the floor is paid for in advance.</p>\n    <details><summary>How this was worked out</summary>\n      <p class=\"e-fine\">Same money in ($80,000 before fees), same coins (800 million), same order of buyers on both sides. Left: a generic constant-product bonding curve, not any named platform; its price rises about 15 times while 80% of the supply is sold. Right: a Landing Pad sale, worked out with the launchpad's own arithmetic (the same integer rules as its simulator). A 1.25% fee is taken on every trade on both sides, which is why nobody gets back a full 100%. Each light around a coin stands for 1 million coins held by the crowd; a light goes out when that money can no longer be recovered. Test networks only. The contracts have not been independently audited. Not a forecast and not advice.</p>\n    </details>\n  </div>\n</section>\n\n\n<section class=\"e-wui\" id=\"lpe-wui\" aria-label=\"Landing Pad home: the twelve worlds\">\n  <nav class=\"e-mainnav\" id=\"lpe-mainnav\" aria-label=\"Main menu\"><button class=\"e-navb e-navh\" type=\"button\" id=\"lpe-help\">How to use</button><button class=\"e-navb\" type=\"button\" data-go=\"check\">Check a token</button><button class=\"e-navb\" type=\"button\" data-go=\"certificate\">Certificate</button><button class=\"e-navb\" type=\"button\" id=\"lpe-navPlans\">Plans and prices</button><button class=\"e-navb\" type=\"button\" data-go=\"launch\">Launch</button><button class=\"e-navb\" type=\"button\" data-go=\"how\">How it works</button><button class=\"e-navb\" type=\"button\" id=\"lpe-navOld\">Current site</button></nav>\n  <div class=\"e-wtop\"><div class=\"e-wlead\" id=\"lpe-wlead\"><h2>The Future of Markets.<br>Verifiable by Design.</h2><p class=\"e-wsub\">One fixed price for everyone, and a reserve nobody can withdraw.</p><p class=\"e-voice e-mono\" id=\"lpe-voice\" aria-live=\"polite\">&nbsp;</p></div>\n    <div class=\"e-wtools\" id=\"lpe-wtools\"><button class=\"e-btn e-pri e-site\" id=\"lpe-wsite\" type=\"button\">Open the site</button><button class=\"e-btn e-site\" id=\"lpe-wlist\" type=\"button\">List view</button><button class=\"e-btn\" id=\"lpe-back\" type=\"button\">Back</button></div></div>\n  <div class=\"e-labels\" id=\"lpe-labels\"></div>\n  <img id=\"lpe-wimg\" alt=\"\">\n  <div class=\"e-panel\" id=\"lpe-panel\">\n    <p class=\"e-rowl e-mono\">QUICK ACTIONS</p>\n    <div class=\"e-svc\" id=\"lpe-svc\"><button class=\"e-btn e-pri\" id=\"lpe-tour\" type=\"button\">Start here: 5 stops</button><button class=\"e-btn\" id=\"lpe-mCoin\" type=\"button\" aria-pressed=\"false\">Launch your coin <span class=\"e-mono\">[s]</span></button><button class=\"e-btn\" id=\"lpe-svcCheck\" type=\"button\">Check a token</button><button class=\"e-btn\" id=\"lpe-svcTest\" type=\"button\">Try with test money</button><button class=\"e-btn\" id=\"lpe-svcFloor\" type=\"button\">How the floor works</button></div>\n    <form class=\"e-ask\" id=\"lpe-ask\" autocomplete=\"off\"><label class=\"e-askl e-mono\" for=\"lpe-q\">ASK THE CORE</label><input id=\"lpe-q\" type=\"text\" inputmode=\"search\" enterkeyhint=\"go\" placeholder=\"Search all 60 pages: rug pull, floor, fees, vote\"><button class=\"e-go\" type=\"submit\" aria-label=\"Find it\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" aria-hidden=\"true\"><path d=\"M5 12h14M13 6l6 6-6 6\"/></svg></button></form>\n    <div class=\"e-coin e-st0\" id=\"lpe-coin\">\n      <button class=\"e-mode\" id=\"lpe-mFind\" type=\"button\">Find a page</button>\n      <form class=\"e-ask e-cform\" id=\"lpe-cform\" autocomplete=\"off\"><label class=\"e-askl e-mono\" for=\"lpe-cname\">YOUR COIN $</label><input id=\"lpe-cname\" type=\"text\" maxlength=\"64\" autocapitalize=\"off\" spellcheck=\"false\" enterkeyhint=\"go\" placeholder=\"Name a coin, or paste a token address\"><select id=\"lpe-cchain\" aria-label=\"Chain\" hidden><option value=\"ethereum\">Ethereum</option><option value=\"base\">Base</option><option value=\"bnb\">BNB Chain</option><option value=\"arbitrum\">Arbitrum</option></select><button class=\"e-go\" type=\"submit\" aria-label=\"Launch the coin\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" aria-hidden=\"true\"><path d=\"M5 12h14M13 6l6 6-6 6\"/></svg></button></form>\n      <div class=\"e-catk\"><label class=\"e-mono\" for=\"lpe-csize\" id=\"lpe-csizeL\">YOU SNIPE 200M</label><input id=\"lpe-csize\" type=\"range\" min=\"25\" max=\"400\" step=\"25\" value=\"200\"><button class=\"e-btn e-pri\" id=\"lpe-cgo\" type=\"button\">Attack it</button></div>\n      <div class=\"e-crec\"><p id=\"lpe-crecT\"></p><div><button class=\"e-btn e-pri\" id=\"lpe-ccopy\" type=\"button\">Copy replay link</button><button class=\"e-btn\" id=\"lpe-cimg\" type=\"button\">Save image</button><button class=\"e-btn\" id=\"lpe-cnew\" type=\"button\">New coin</button></div></div>\n    </div>\n    <div class=\"e-pnav\">\n      <button class=\"e-arrow\" id=\"lpe-prev\" type=\"button\" aria-label=\"Previous world\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" aria-hidden=\"true\"><path d=\"M15 5l-7 7 7 7\"/></svg></button>\n      <div class=\"e-wname\"><div class=\"e-n\" id=\"lpe-wN\">01 / 12</div><div class=\"e-t\" id=\"lpe-wT\">Genesis</div><div class=\"e-r\" id=\"lpe-wR\">&nbsp;</div><button class=\"e-vbtn\" id=\"lpe-wvid\" type=\"button\">Watch</button></div>\n      <button class=\"e-arrow\" id=\"lpe-next\" type=\"button\" aria-label=\"Next world\"><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" aria-hidden=\"true\"><path d=\"M9 5l7 7-7 7\"/></svg></button>\n    </div>\n    <p class=\"e-rowl e-mono\">PAGES IN THIS WORLD</p>\n    <div class=\"e-tabs\" id=\"lpe-tabs\"></div>\n    <p class=\"e-fine\" id=\"lpe-wnote\"><span class=\"e-mono\">[s] SIMULATION.</span> Your coin is not a real token<span class=\"e-nlong\">; it runs on the site&rsquo;s arithmetic for the fixed-price sale</span>. What is paid above the floor can be lost. Contracts are not independently audited.<span class=\"e-nlong\"> The finder matches keywords; it is not an AI.</span></p>\n  </div>\n  <div class=\"e-wel\" id=\"lpe-wel\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"welT\"><div class=\"e-welc\">\n    <p class=\"e-rowl e-mono\">WELCOME TO LANDING PAD</p>\n    <h3 id=\"lpe-welT\">One fixed price for everyone, and a reserve nobody can withdraw.</h3>\n    <p class=\"e-welq\">What do you want to do?</p>\n    <div class=\"e-welg\">\n      <button class=\"e-welb\" id=\"lpe-welCheck\" type=\"button\"><b>Check a coin</b><span>Open the token check and read the findings</span></button>\n      <button class=\"e-welb\" id=\"lpe-welBreak\" type=\"button\"><b>Try to break a coin</b><span>Launch a test coin here and attack it</span></button>\n      <button class=\"e-welb\" id=\"lpe-welLaunch\" type=\"button\"><b>Launch a coin</b><span>With test money, on a test network</span></button>\n      <button class=\"e-welb\" id=\"lpe-welLook\" type=\"button\"><b>Look around</b><span>12 worlds, 60 pages</span></button>\n    </div>\n    <ol class=\"e-welh\"><li><b>Top bar.</b> The main pages, one tap.</li><li><b>The circle.</b> Turn it, tap a world, then tap a page.</li><li><b>Search.</b> Type a word, press Enter twice.</li></ol>\n    <div class=\"e-welf\"><button class=\"e-btn e-pri\" id=\"lpe-welTour\" type=\"button\">Take the 5-stop tour</button><button class=\"e-btn\" id=\"lpe-welVid\" type=\"button\">Watch: how it works in 90 seconds</button><button class=\"e-btn\" id=\"lpe-welX\" type=\"button\">Close</button></div>\n  </div></div>\n  <div class=\"e-vbox\" id=\"lpe-vbox\"><div class=\"e-vin\"><video id=\"lpe-vid\" controls playsinline preload=\"none\"></video><div class=\"e-vbar\"><span class=\"e-mono\" id=\"lpe-vidT\"></span><button class=\"e-btn\" id=\"lpe-vidX\" type=\"button\">Close video</button></div></div></div>\n</section>\n\n";
function main(){
(function(){
"use strict";

var THREE = window.THREE, root = document.getElementById("lpe");
const $ = (id) => document.getElementById("lpe-" + id);
const still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

/* ---------- Landing Pad arithmetic, copied from the site's simulator (web/sandbox.js, today's curve) ---------- */
const COIN = 1000000n, USD = 1000000n;
const SALE_SUPPLY = 800000000n * COIN, CURVE_SUPPLY = 200000000n * COIN, CURVE_MAX = 190000000n * COIN;
const BPS = 10000n, FEE_BPS = 125n, CREATOR_BPS = 30n, PLATFORM_BPS = 50n, PRICE_SCALE = 10n ** 18n;
const SALE_PRICE = USD * PRICE_SCALE / (10000n * COIN); // $0.0001 a coin
const mulDiv = (a, b, d, up) => { const p = a * b, q = p / d; return up && p % d !== 0n ? q + 1n : q; };
const floorValue = (m, coins, up) => mulDiv(coins, m.floorPrice, PRICE_SCALE, up);
const premium = (m, s, up) => s === 0n ? 0n : mulDiv(mulDiv(s, s, CURVE_SUPPLY - s, up), m.salePrice, PRICE_SCALE, up);
const outstanding = (m) => m.floorOut + m.curveOut;
function currentPrice(m) {
  if (m.curveOut === 0n) return m.floorPrice;
  const left = CURVE_SUPPLY - m.curveOut, scaled = mulDiv(mulDiv(m.salePrice, CURVE_SUPPLY, left, false), CURVE_SUPPLY, left, false);
  return m.floorPrice + scaled - m.salePrice;
}
function quoteBuy(m, coinsOut) {
  const room = SALE_SUPPLY - m.floorOut, fromFloor = coinsOut < room ? coinsOut : room, fromCurve = coinsOut - fromFloor;
  if (m.curveOut + fromCurve > CURVE_MAX) throw new Error("sold out");
  const floorPart = floorValue(m, coinsOut, true);
  const premiumPart = fromCurve > 0n ? premium(m, m.curveOut + fromCurve, true) - premium(m, m.curveOut, false) : 0n;
  const base = floorPart + premiumPart, total = mulDiv(base, BPS, BPS - FEE_BPS, true);
  const creatorFee = total * CREATOR_BPS / BPS, platformFee = total * PLATFORM_BPS / BPS;
  return { fromFloor, fromCurve, floorPart, premiumPart, total, communityFee: total - base - creatorFee - platformFee };
}
function quoteSell(m, coinsIn) {
  const fromCurve = coinsIn < m.curveOut ? coinsIn : m.curveOut, fromFloor = coinsIn - fromCurve;
  if (fromFloor > m.floorOut) throw new Error("too many");
  const floorPart = floorValue(m, coinsIn, false);
  let premiumPart = 0n;
  if (fromCurve > 0n) {
    const high = premium(m, m.curveOut, false), low = premium(m, m.curveOut - fromCurve, true);
    premiumPart = high > low ? high - low : 0n;
    if (premiumPart > m.premiumReserve) premiumPart = m.premiumReserve;
  }
  const gross = floorPart + premiumPart;
  const creatorFee = gross * CREATOR_BPS / BPS, platformFee = gross * PLATFORM_BPS / BPS, communityFee = gross * (FEE_BPS - CREATOR_BPS - PLATFORM_BPS) / BPS;
  return { fromCurve, fromFloor, floorPart, premiumPart, communityFee, net: gross - creatorFee - platformFee - communityFee };
}
function raise(m) {
  if (!m.graduated) return;
  const out = outstanding(m), coins = out > SALE_SUPPLY ? out : SALE_SUPPLY, p = m.floorReserve * PRICE_SCALE / coins;
  if (p > m.floorPrice) m.floorPrice = p;
}
function applyBuy(m, q) {
  m.floorOut += q.fromFloor; m.curveOut += q.fromCurve; m.floorReserve += q.floorPart + q.communityFee; m.premiumReserve += q.premiumPart;
  if (!m.graduated && m.floorOut === SALE_SUPPLY) m.graduated = true;
  raise(m);
}
function applySell(m, q) {
  m.curveOut -= q.fromCurve; m.floorOut -= q.fromFloor; m.floorReserve = m.floorReserve - q.floorPart + q.communityFee; m.premiumReserve -= q.premiumPart;
  raise(m);
}

/* ---------- the scenario: you buy 200M first (8 wallets of 25M), the crowd buys 600M, you sell 200M ---------- */
const M = 1000000n * COIN, YOU = 200, CROWD = 600, LOT = 25, STEPS = 40, STEP = YOU / STEPS; // millions of coins
const usdN = (v) => Number(v) / 1e6, priceN = (p) => Number(p) / 1e18;
function runLandingPad() {
  const m = { salePrice: SALE_PRICE, floorPrice: SALE_PRICE, floorOut: 0n, curveOut: 0n, floorReserve: 0n, premiumReserve: 0n, graduated: false };
  const hist = [priceN(currentPrice(m))]; let youPaid = 0n, crowdPaid = 0n, q;
  for (let i = 0; i < YOU / LOT; i++) { q = quoteBuy(m, BigInt(LOT) * M); applyBuy(m, q); youPaid += q.total; hist.push(priceN(currentPrice(m))); }
  for (let i = 0; i < CROWD / LOT; i++) { q = quoteBuy(m, BigInt(LOT) * M); applyBuy(m, q); crowdPaid += q.total; hist.push(priceN(currentPrice(m))); }
  const crowdBack = () => usdN(quoteSell(m, BigInt(CROWD) * M).net);
  const dump = [{ price: priceN(currentPrice(m)), got: 0, crowd: crowdBack() }]; let got = 0n;
  for (let i = 0; i < STEPS; i++) { q = quoteSell(m, BigInt(STEP) * M); applySell(m, q); got += q.net; dump.push({ price: priceN(currentPrice(m)), got: usdN(got), crowd: crowdBack() }); }
  return { hist, dump, youPaid: usdN(youPaid), crowdPaid: usdN(crowdPaid) };
}
/* An ordinary curve: generic constant product with virtual reserves, raising the same $80,000 for the same 800M coins. */
function runOrdinary() {
  const FEE = 0.0125; let t = 1073, v = 80000 / (1073 / (1073 - 800) - 1); // millions of coins in the pool, dollars in the pool
  const price = () => v / (t * 1e6);
  const buy = (c) => { const cost = v * (t / (t - c) - 1); v += cost; t -= c; return cost / (1 - FEE); };
  const sellOut = (c) => v - v * t / (t + c);
  const hist = [price()]; let youPaid = 0, crowdPaid = 0;
  for (let i = 0; i < YOU / LOT; i++) { youPaid += buy(LOT); hist.push(price()); }
  for (let i = 0; i < CROWD / LOT; i++) { crowdPaid += buy(LOT); hist.push(price()); }
  const crowdBack = () => sellOut(CROWD) * (1 - FEE);
  const dump = [{ price: price(), got: 0, crowd: crowdBack() }]; let got = 0;
  for (let i = 0; i < STEPS; i++) { const out = sellOut(STEP); v -= out; t += STEP; got += out * (1 - FEE); dump.push({ price: price(), got, crowd: crowdBack() }); }
  return { hist, dump, youPaid, crowdPaid };
}
/* ---------- your own coin: the same arithmetic with your attack size (millions of coins, 25 to 400) ---------- */
function life(you) {
  const crowd = 800 - you, m = { salePrice: SALE_PRICE, floorPrice: SALE_PRICE, floorOut: 0n, curveOut: 0n, floorReserve: 0n, premiumReserve: 0n, graduated: false };
  let youPaid = 0n, crowdPaid = 0n, got = 0n, q;
  for (let i = 0; i < you / LOT; i++) { q = quoteBuy(m, BigInt(LOT) * M); applyBuy(m, q); youPaid += q.total; }
  for (let i = 0; i < crowd / LOT; i++) { q = quoteBuy(m, BigInt(LOT) * M); applyBuy(m, q); crowdPaid += q.total; }
  const snap = () => ({ price: priceN(currentPrice(m)), reserve: usdN(m.floorReserve), need: usdN(floorValue(m, outstanding(m), true)), crowdBack: usdN(quoteSell(m, BigInt(crowd) * M).net) });
  const born = snap(), chunk = BigInt(you) * M / BigInt(STEPS);
  for (let i = 0; i < STEPS; i++) { q = quoteSell(m, chunk); applySell(m, q); got += q.net; }
  const after = snap();
  return { you, crowd, youPaid: usdN(youPaid), crowdPaid: usdN(crowdPaid), pl: usdN(got) - usdN(youPaid), born, after, move: (after.price / born.price - 1) * 100, held: after.price >= priceN(SALE_PRICE) && after.reserve >= after.need && born.reserve >= born.need };
}
function ordinary(you) { // the same attack on a generic constant-product curve
  const FEE = 0.0125, crowd = 800 - you; let t = 1073, v = 80000 / (1073 / (1073 - 800) - 1), youPaid = 0, got = 0;
  const buy = (c) => { const cost = v * (t / (t - c) - 1); v += cost; t -= c; return cost / (1 - FEE); };
  for (let i = 0; i < you / LOT; i++) youPaid += buy(LOT);
  for (let i = 0; i < crowd / LOT; i++) buy(LOT);
  const p0 = v / t; const out = v - v * t / (t + you); v -= out; t += you; got = out * (1 - FEE);
  return { pl: got - youPaid, move: ((v / t) / p0 - 1) * 100 };
}
const SIZES = []; for (let y = 25; y <= 400; y += 25) SIZES.push(y);
let sweep = null; const broke = () => { if (!sweep) sweep = SIZES.map(life); return sweep.filter((r) => !r.held).length; };
const L = runLandingPad(), O = runOrdinary();
const NH = L.hist.length, yMax = Math.max(...O.hist) * 1.12;
const at = (R, k) => { // the state after k dump steps, k may be fractional
  k = Math.max(0, Math.min(STEPS, k)); const i = Math.floor(k), f = k - i, a = R.dump[i], b = R.dump[Math.min(STEPS, i + 1)];
  return { price: a.price + (b.price - a.price) * f, got: a.got + (b.got - a.got) * f, crowd: a.crowd + (b.crowd - a.crowd) * f };
};

/* ---------- the numbers on screen ---------- */
const money = (n) => (n < 0 ? "−$" : "$") + Math.round(Math.abs(n)).toLocaleString("en-US");
const signed = (n) => (n < 0 ? "−$" : "+$") + Math.round(Math.abs(n)).toLocaleString("en-US");
const pct = (n, d) => (n < 0 ? "−" : "") + Math.abs(n).toFixed(d) + "%";
function hud(prefix, R, k) {
  const s = at(R, k), move = (s.price / R.dump[0].price - 1) * 100, crowd = s.crowd / R.crowdPaid * 100;
  $(prefix + "Price").textContent = "$" + s.price.toFixed(6);
  const mv = $(prefix + "Move"); mv.textContent = Math.abs(move) < 0.005 ? "0.00%" : pct(move, 1); mv.className = move < -0.5 ? "e-bad" : (k > 0 ? "e-good" : "");
  $(prefix + "You").textContent = money(s.got);
  const cr = $(prefix + "Crowd"); cr.textContent = crowd.toFixed(0) + "%"; cr.className = crowd < 90 ? "e-bad" : (k > 0 ? "e-good" : "");
}

/* ---------- sound: synthesised, starts with the first press ---------- */
const sound = (() => {
  let ctx = null, hum = null, humGain = null, filt = null, on = true;
  const boot = () => { if (ctx || !on) return; try { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ctx = new AC();
    hum = ctx.createOscillator(); hum.type = "sawtooth"; hum.frequency.value = 55; filt = ctx.createBiquadFilter(); filt.type = "lowpass"; filt.frequency.value = 180;
    humGain = ctx.createGain(); humGain.gain.value = 0; hum.connect(filt); filt.connect(humGain); humGain.connect(ctx.destination); hum.start(); } catch (e) { ctx = null; } };
  const tone = (f0, f1, dur, vol, type) => { if (!ctx || !on) return; const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime; o.type = type || "sine";
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.05); };
  const noise = (dur, vol, freq) => { if (!ctx || !on) return; const n = Math.floor(ctx.sampleRate * dur), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.2);
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = buf; f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 0.8; g.gain.value = vol; s.connect(f); f.connect(g); g.connect(ctx.destination); s.start(); };
  return {
    press() { boot(); if (ctx && ctx.state === "suspended") ctx.resume(); },
    level(p, holding) { if (!ctx || !humGain) return; const t = ctx.currentTime, v = on && holding ? 0.03 + 0.07 * p : 0; humGain.gain.setTargetAtTime(v, t, 0.08); hum.frequency.setTargetAtTime(55 + 75 * p, t, 0.1); filt.frequency.setTargetAtTime(180 + 1500 * p, t, 0.1); },
    shatter() { noise(0.7, 0.35, 3200); tone(220, 40, 0.6, 0.18, "triangle"); },
    land() { tone(90, 38, 0.5, 0.5); tone(660, 655, 1.6, 0.08); tone(990, 985, 1.2, 0.04); },
    whoosh() { noise(1.6, 0.12, 500); },
    toggle() { on = !on; if (!on && humGain) humGain.gain.value = 0; return on; },
    off() { on = false; if (humGain) humGain.gain.value = 0; },
    quiet() { if (humGain) humGain.gain.value = 0; },
    tick() { tone(880, 620, 0.14, 0.07, "triangle"); }
  };
})();

/* ---------- the scene ---------- */
const DEFAULT_WORLDS = [
  ["Genesis", "Create a transparent economic system", "Home|Reality Atlas|Launchpad|Token Configuration|How It Works|Protocol Engines", "home|atlas|launch|configure|how|engines"],
  ["Market", "Discover and understand markets", "Markets|Trading|Token Overview|Check Token|Comparison|Market Regime", "markets|trade|twin|check|compare|regime"],
  ["Reserve", "Understand capital and exit mechanics", "Liquidity|Reserve|Floor Price|Exit Analysis|Economic Model|Economic Plans", "liquidity|reserve|floor|exit|model|plans"],
  ["Forensics", "Follow the evidence, not the narrative", "Token DNA|Contract Security|Rug Pull Risk|Developer Intelligence|Wallet Explorer|Wallet Clusters|Holders|Smart Money|Snipers|Bundlers|Insiders|Manipulation", "dna|security|rug|developer|wallet|clusters|holders|smart|snipers|bundlers|insiders|manipulation"],
  ["Quantum", "Explore uncertainty with mathematics", "Quant Lab|Probability|Monte Carlo|Survival Analysis|Portfolio", "quant|probability|monte|survival|portfolio"],
  ["Fairness", "Measure distribution and inclusion", "Fairness", "fairness"],
  ["Defense", "Explore adverse conditions", "Protection|Panic Brake|Stress Testing|Sentinel", "protection|brake|stress|sentinel"],
  ["Time", "Reconstruct economic history", "Backtesting|Historical Replay", "backtest|history"],
  ["Oracle", "Ask questions of transparent models", "Oracle Workspace|Reports", "oracle|reports"],
  ["Proof", "Inspect the chain of evidence", "Live Verification|Certificate|Whitepaper|Developers & API", "verify|certificate|whitepaper|api"],
  ["Evolution", "Test economic mechanisms", "Genetic Research|Testnet", "genetic|testnet"],
  ["Governance", "Participate in the ecosystem", "Manifesto|Community|Narrative|Influencers|Governance|Voting|LPAD & Rewards|Roadmap|Learn & Videos|Contact & Feedback", "manifesto|community|narrative|influencers|governance|voting|rewards|roadmap|learn|contact"]];
const PLAIN = { Genesis: "Start here: launch a coin and see how it works", Market: "Prices, trading and the token check", Reserve: "The floor and the money behind it", Forensics: "Who holds a coin, and the red flags", Quantum: "Odds and simulations", Fairness: "Is the distribution fair", Defense: "Attacks and protections", Time: "Replay the past", Oracle: "Questions and reports", Proof: "Verify it: evidence, certificate, whitepaper", Evolution: "Experiments and the test network", Governance: "Community, voting, roadmap and videos" };
const VID = { Genesis: ["06-try-it-in-2-minutes", "Try it in 2 minutes"], Market: ["02-1000-dollars", "1,000 dollars"], Reserve: ["01-paid-for-floor", "The paid-for floor"], Forensics: ["05-rug-pull-checklist", "Rug pull checklist"], Fairness: ["04-where-fees-go", "Where the fees go"], Defense: ["03-break-the-floor", "Break the floor"], Evolution: ["09-plan-3-two-phase-curve", "Plan 3: the two-phase curve"], Governance: ["full-explainer", "The full story, in four minutes"] };
const WD = (Array.isArray(window.WORLDS) && window.WORLDS.length === 12 ? window.WORLDS : DEFAULT_WORLDS).map((w) => ({ name: w[0], tag: PLAIN[w[0]] || w[1], pages: w[2].split("|"), ids: w[3].split("|") }));
const artOf = (i) => (window.LPE_ART && window.LPE_ART["world" + i]) || (window.INLINE_ASSETS && window.INLINE_ASSETS["world" + i]) || ((window.LPE_ASSET_BASE || "assets/") + "world" + i + ".webp");
const cls = (c) => c.split(" ").map((x) => "e-" + x).join(" ");
let renderer = null, onArrive = null;
const integrated = typeof window.LPE_AFTER === "function";
const weak = !/[#&?]full\b/.test(location.href) && ((navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2) || /[#&?]lite\b/.test(location.href)); // add ?full or ?lite to the address to force either view
try { renderer = weak ? null : new THREE.WebGLRenderer({ canvas: $("gl"), antialias: true, powerPreference: "high-performance" }); } catch (e) { renderer = null; }
if (!renderer) root.classList.add("nogl");

function build3D() {
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
  const AMBER = 0xF5A524, BLUE = 0x4C7DFF, RED = 0xFF5C7A, WHITE = 0xF2F5F7, BG = 0x05070A;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(BG); scene.fog = new THREE.FogExp2(BG, 0.02);
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
  scene.add(new THREE.HemisphereLight(0xb7c9ff, 0x2a1c06, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(4, 9, 8); scene.add(key);
  const rimLight = new THREE.DirectionalLight(0x4C7DFF, 1.2); rimLight.position.set(-6, 3, -6); scene.add(rimLight);

  const glowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.22, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const glow = (color, size, op) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false })); s.scale.set(size, size, 1); return s; };
  function faceTex(logo) { const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"), r = g.createRadialGradient(100, 90, 10, 128, 128, 128);
    r.addColorStop(0, "#ffe9a8"); r.addColorStop(0.6, "#d9a938"); r.addColorStop(1, "#8a6414"); g.fillStyle = r; g.beginPath(); g.arc(128, 128, 128, 0, 7); g.fill();
    g.strokeStyle = "rgba(60,40,5,.55)"; g.lineWidth = 6; g.beginPath(); g.arc(128, 128, 110, 0, 7); g.stroke();
    if (logo) { g.fillStyle = "#0A0D14"; g.beginPath(); g.arc(128, 128, 94, 0, 7); g.fill(); g.strokeStyle = "#4C7DFF"; g.lineWidth = 20; g.beginPath(); g.arc(128, 150, 50, Math.PI, 0); g.stroke(); g.fillStyle = "#F5A524"; g.fillRect(62, 150, 132, 20); }
    else { g.fillStyle = "rgba(60,40,5,.6)"; g.font = "bold 130px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("?", 128, 138); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; return t; }
  const coinGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.085, 56);
  const sideMat = new THREE.MeshStandardMaterial({ color: 0xd9a938, metalness: 0.75, roughness: 0.3, emissive: 0x3a2806 });
  const capMat = (logo) => new THREE.MeshStandardMaterial({ map: faceTex(logo), metalness: 0.3, roughness: 0.42, emissive: 0x241a06 });

  const H3 = 4, yOf = (p) => p / yMax * H3, HALF = 1.15, HX = (i) => -HALF + i / (NH - 1) * HALF, DX = (k) => k / STEPS * HALF;
  const tubeGeo = (pts, rad) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), Math.max(8, pts.length * 3), rad, 6, false);

  function makeStage(R, isLP) {
    const g = new THREE.Group(); scene.add(g);
    const lift = isLP ? 0.06 : 0, fy = yOf(R.hist[0]);
    const hist = new THREE.Mesh(tubeGeo(R.hist.map((v, i) => new THREE.Vector3(HX(i), yOf(v) + lift, 0)), 0.03), new THREE.MeshBasicMaterial({ color: WHITE })); g.add(hist);
    const dump = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: isLP ? WHITE : RED })); dump.visible = false; g.add(dump);
    const coin = new THREE.Group(), cap = capMat(isLP), disc = new THREE.Mesh(coinGeo, [sideMat, cap, cap]); disc.rotation.x = Math.PI / 2; coin.add(disc);
    const halo = glow(isLP ? AMBER : 0xffffff, 2.4, isLP ? 0.42 : 0.2); coin.add(halo); g.add(coin);
    const st = { g, R, isLP, hist, dump, coin, halo, fy, lift, hover: 0.62, mY: 0, lastK: -1, landT: -1, extra: [] };
    if (isLP) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.1, 80), new THREE.MeshStandardMaterial({ color: 0x0f141b, metalness: 0.65, roughness: 0.4 })); pad.position.y = fy - 0.05; g.add(pad);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.05, 10, 140), new THREE.MeshBasicMaterial({ color: AMBER })); rim.rotation.x = Math.PI / 2; rim.position.y = fy; g.add(rim);
      [1.45, 0.8].forEach((r) => { const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.012, 6, 96), new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.5 })); m.rotation.x = Math.PI / 2; m.position.y = fy + 0.006; g.add(m); });
      const col = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 4.4, 72, 1, true), new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending })); col.position.y = fy - 0.1 - 2.2; g.add(col);
      for (let i = 1; i <= 10; i++) { const m = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.012, 6, 96), new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0.42 - 0.035 * i })); m.rotation.x = Math.PI / 2; m.position.y = fy - 0.1 - i * 0.42; g.add(m); }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.16, 20, 100, Math.PI), new THREE.MeshStandardMaterial({ color: BLUE, emissive: BLUE, emissiveIntensity: 0.85, metalness: 0.2, roughness: 0.35 })); arch.position.y = fy; g.add(arch);
      st.padGlow = glow(AMBER, 8, 0.26); st.padGlow.position.y = fy; g.add(st.padGlow);
      st.archGlow = glow(BLUE, 6, 0.16); st.archGlow.position.y = fy + 1.4; g.add(st.archGlow);
      st.wave = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.0, 80), new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })); st.wave.rotation.x = -Math.PI / 2; st.wave.position.y = fy + 0.07; g.add(st.wave);
    } else {
      st.voidGlow = glow(RED, 9, 0); st.voidGlow.position.y = -1.6; g.add(st.voidGlow);
      st.shards = []; const sg = new THREE.TetrahedronGeometry(0.12);
      for (let i = 0; i < 44; i++) { const m = new THREE.Mesh(sg, sideMat); m.visible = false; g.add(m); st.shards.push({ m, v: new THREE.Vector3(), w: new THREE.Vector3(), life: 0 }); }
    }
    // the crowd: one light for every million coins they hold
    const N = CROWD, pos = new Float32Array(N * 3), col = new Float32Array(N * 3); st.motes = [];
    for (let i = 0; i < N; i++) st.motes.push({ a: Math.random() * 6.283, r: 0.75 + Math.random() * 1.5, yy: (Math.random() - 0.3) * 1.5, sp: (0.1 + Math.random() * 0.25) * (Math.random() < 0.5 ? 1 : -1), ph: Math.random() * 6.283, dead: false, vy: 0, life: 1, x: 0, y: 0, z: 0 });
    const mg = new THREE.BufferGeometry(); mg.setAttribute("position", new THREE.BufferAttribute(pos, 3)); mg.setAttribute("color", new THREE.BufferAttribute(col, 3));
    st.points = new THREE.Points(mg, new THREE.PointsMaterial({ size: 0.13, map: glowTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true })); st.points.frustumCulled = false; g.add(st.points);
    st.pos = pos; st.col = col;
    return st;
  }
  const SL = makeStage(O, false), SR = makeStage(L, true);

  // stars
  { const n = 1100, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const r = 45 + Math.random() * 90, a = Math.random() * 6.283, b = Math.acos(Math.random() * 2 - 1); p[i * 3] = r * Math.sin(b) * Math.cos(a); p[i * 3 + 1] = r * Math.cos(b) * 0.7 + 6; p[i * 3 + 2] = r * Math.sin(b) * Math.sin(a) - 20; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ size: 0.35, map: glowTex, color: 0x8ea4c8, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); stars.frustumCulled = false; scene.add(stars); }

  // the twelve worlds: an oval orbit of portals around a core, behind the arch
  const WG = new THREE.Group(); scene.add(WG);
  const NW = WD.length, STEPA = Math.PI * 2 / NW, loader = new THREE.TextureLoader(), nodes = [], labelBox = $("labels");
  let zFt = 0, zOt = 0, zF = 0, zO = 0, zN = 0;
  const zone = () => { const pn = $("panel").getBoundingClientRect(); if (!pn.height) return; const top = W <= 700 ? $("wlead").getBoundingClientRect().bottom + 6 : 104, h = Math.max(Hh * 0.3, pn.top - top); zFt = Math.min(0.7, h / Hh); zOt = Hh / 2 - (top + h / 2 - 0.12 * h); };
  let RX = 7.4, RZ = 4.3, nodeS = 1, floorY = -1.6, wRot = 0, wIndex = 0, wDrag = false, wHover = -1, arriveT = 0, selPulse = 0;
  const nofog = (m) => { m.fog = false; return m; };
  const core = new THREE.Group(); WG.add(core);
  const coreA = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.15, 1)), nofog(new THREE.LineBasicMaterial({ color: 0xa9c0ff, transparent: true, opacity: 0.95 })));
  const coreB = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.75, 0)), nofog(new THREE.LineBasicMaterial({ color: AMBER, transparent: true, opacity: 0.6 })));
  const coreHeart = new THREE.Mesh(new THREE.SphereGeometry(0.4, 24, 24), nofog(new THREE.MeshBasicMaterial({ color: 0xfff1cf })));
  const coreGlow = glow(AMBER, 7, 0.5), coreGlow2 = glow(BLUE, 11, 0.2); coreGlow.material.fog = false; coreGlow2.material.fog = false;
  let coreHalo; { const n = 340, hp = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const r = 2.0 + Math.random() * 1.7, a = Math.random() * 6.283, b = Math.acos(Math.random() * 2 - 1); hp[i * 3] = r * Math.sin(b) * Math.cos(a); hp[i * 3 + 1] = r * Math.cos(b) * 0.55; hp[i * 3 + 2] = r * Math.sin(b) * Math.sin(a); }
    const hg = new THREE.BufferGeometry(); hg.setAttribute("position", new THREE.BufferAttribute(hp, 3)); coreHalo = new THREE.Points(hg, nofog(new THREE.PointsMaterial({ size: 0.1, map: glowTex, color: 0xffd9a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }))); }
  core.add(coreA, coreB, coreHeart, coreGlow, coreGlow2, coreHalo);
  const unit = (color, op) => { const pts = []; for (let i = 0; i <= 240; i++) { const a = i / 240 * Math.PI * 2; pts.push(new THREE.Vector3(Math.sin(a), 0, Math.cos(a))); } return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), nofog(new THREE.LineBasicMaterial({ color, transparent: true, opacity: op }))); };
  const orbitA = new THREE.Mesh(new THREE.TorusGeometry(1, 0.006, 6, 240), nofog(new THREE.MeshBasicMaterial({ color: AMBER }))); orbitA.rotation.x = Math.PI / 2;
  const orbitB = unit(BLUE, 0.45), orbitC = unit(0x4a5a6a, 0.6); WG.add(orbitA, orbitB, orbitC);
  const stem = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)]), nofog(new THREE.LineBasicMaterial({ color: AMBER, transparent: true, opacity: 0.5 }))); WG.add(stem);
  const discGeo = new THREE.CircleGeometry(0.95, 56), ringGeo = new THREE.TorusGeometry(1.02, 0.04, 10, 90);
  WD.forEach((w, i) => {
    const g = new THREE.Group(), mat = nofog(new THREE.MeshBasicMaterial({ color: 0x18212b })), disc = new THREE.Mesh(discGeo, mat);
    const ring = new THREE.Mesh(ringGeo, nofog(new THREE.MeshBasicMaterial({ color: 0x5b6b7a }))), halo = glow(AMBER, 3.8, 0); halo.material.fog = false; halo.position.z = -0.06;
    g.add(halo, disc, ring); WG.add(g);
    const beam = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 1)]), nofog(new THREE.LineBasicMaterial({ color: 0x6f86b8, transparent: true, opacity: 0.16 }))); beam.frustumCulled = false; WG.add(beam);
    const node = { g, disc, ring, halo, beam, mat, s: 0.001, depth: 0, loaded: false }; nodes.push(node);
    loader.load(artOf(i), (tex) => { tex.colorSpace = THREE.SRGBColorSpace; mat.map = tex; mat.color.set(0xffffff); mat.needsUpdate = true; node.loaded = true; });
  });

  /* ----- layout and camera ----- */
  let W = 1, Hh = 1, S = 1, SX = 3.1, dist = 12, viewOff = 0, lookY = 1.5, T = Math.tan(THREE.MathUtils.degToRad(19));
  const V = (x, y, z) => new THREE.Vector3(x, y, z), tmpA = V(0, 0, 0), tmpB = V(0, 0, 0);
  function resize() {
    W = window.innerWidth; Hh = window.innerHeight; renderer.setSize(W, Hh, false); camera.aspect = W / Hh;
    const portrait = W / Hh < 0.9; S = portrait ? 0.62 : 1;
    const band = $("band").getBoundingClientRect(), bh = Math.max(140, band.height), d1 = 5.0 * S / (2 * T) * (Hh / bh);
    SX = portrait ? 1.3 : Math.max(2.6, Math.min(4.6, 2 * d1 * T * camera.aspect * 0.2));
    SL.g.position.x = -SX; SR.g.position.x = SX; SL.g.scale.setScalar(S); SR.g.scale.setScalar(S);
    dist = Math.max(d1, 2 * (SX + (portrait ? 2.25 : 2.5) * S) / (2 * T * camera.aspect));
    viewOff = Hh / 2 - (band.top + band.height / 2); lookY = 2.6 * S;
    WG.position.set(SX, SR.fy * S + 1.5, -44);
    if (portrait) { RX = 4.2; RZ = 5.8; nodeS = 1.15; } else { RX = 8.0; RZ = 4.6; nodeS = 1; }
    floorY = -1.6 * nodeS; orbitA.position.y = orbitB.position.y = orbitC.position.y = floorY; stem.scale.y = -floorY; stem.position.y = floorY;
    orbitA.scale.set(RX, RZ, 6); orbitB.scale.set(RX * 0.6, 1, RZ * 0.6); orbitC.scale.set(RX * 1.24, 1, RZ * 1.24);
  }
  const ease = (x) => x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x);
  let mode = "intro", introT = 0, flyT = 0, flyDir = 1, p = 0, holding = false, lastT = 0, px = 0, py = 0, offNow = 0, wonShift = 0;
  window.addEventListener("pointermove", (e) => { px = e.clientX / W * 2 - 1; py = e.clientY / Hh * 2 - 1; });

  function setDump(st, k) {
    if (k === st.lastK) return; st.lastK = k;
    const i = Math.floor(k), pts = []; for (let j = 0; j <= i; j++) pts.push(V(DX(j), yOf(st.R.dump[j].price) + st.lift, 0));
    if (k > i) pts.push(V(DX(k), yOf(at(st.R, k).price) + st.lift, 0));
    if (pts.length < 2) { st.dump.visible = false; return; }
    st.dump.geometry.dispose(); st.dump.geometry = tubeGeo(pts, 0.036); st.dump.visible = true;
  }
  function stageFrame(st, t, dt, k) {
    const s = at(st.R, k), y = yOf(s.price) + st.lift; setDump(st, k);
    let hover = st.hover;
    if (st.landT >= 0) { st.landT += dt; const u = Math.min(1, st.landT / 0.55), b = u < 0.6 ? (u / 0.6) * (u / 0.6) : 1 - Math.abs(Math.sin((u - 0.6) / 0.4 * Math.PI)) * 0.12 * (1 - u); hover = st.hover + (0.1 - st.hover) * b; }
    st.coin.position.set(DX(k), y + hover, 0.22); st.coin.rotation.y += dt * (0.9 + 7 * (holding ? p : 0));
    st.mY += (y + 0.35 - st.mY) * Math.min(1, dt * 4);
    const alive = s.crowd / st.R.dump[0].crowd, N = st.motes.length, cx = DX(k) * 0.4;
    for (let i = 0; i < N; i++) { const m = st.motes[i], o = i * 3, gone = (i + 0.5) / N > alive;
      if (gone && !m.dead) { m.dead = true; m.vy = 0; m.life = 1; } else if (!gone && m.dead) { m.dead = false; }
      if (m.dead) { m.vy -= 4.5 * dt; m.y += m.vy * dt; m.life = Math.max(0, m.life - dt * 0.55); st.col[o] = 1.0 * m.life; st.col[o + 1] = 0.25 * m.life; st.col[o + 2] = 0.35 * m.life; }
      else { const a = m.a + t * m.sp, tw = 0.6 + 0.4 * Math.sin(t * 2.1 + m.ph); m.x = cx + Math.cos(a) * m.r; m.z = Math.sin(a) * m.r * 0.85; m.y = st.mY + m.yy + Math.sin(t * 1.3 + m.ph) * 0.07;
        if (st.isLP) { st.col[o] = 1.0 * tw; st.col[o + 1] = 0.78 * tw; st.col[o + 2] = 0.45 * tw; } else { st.col[o] = 0.7 * tw; st.col[o + 1] = 0.8 * tw; st.col[o + 2] = 0.95 * tw; } }
      st.pos[o] = m.x; st.pos[o + 1] = m.y; st.pos[o + 2] = m.z; }
    st.points.geometry.attributes.position.needsUpdate = true; st.points.geometry.attributes.color.needsUpdate = true;
    if (st.isLP) { st.padGlow.material.opacity += (0.26 - st.padGlow.material.opacity) * Math.min(1, dt * 2);
      if (st.wave.material.opacity > 0) { st.wave.scale.multiplyScalar(1 + dt * 2.2); st.wave.material.opacity *= Math.pow(0.03, dt); if (st.wave.scale.x > 4.2) st.wave.material.opacity = 0; } }
    else { st.voidGlow.material.opacity += ((mode === "done" ? 0.5 : 0.42 * (holding ? p : p * 0.6)) - st.voidGlow.material.opacity) * Math.min(1, dt * 3);
      for (const sh of st.shards) { if (sh.life <= 0) continue; sh.life -= dt; sh.v.y -= 6.5 * dt; sh.m.position.addScaledVector(sh.v, dt); sh.m.rotation.x += sh.w.x * dt; sh.m.rotation.y += sh.w.y * dt; sh.m.scale.setScalar(Math.max(0.001, Math.min(1, sh.life / 0.8))); if (sh.life <= 0) sh.m.visible = false; } }
  }

  let stopped = false;
  function frame(ts) {
    if (stopped) return;
    requestAnimationFrame(frame);
    const t = ts / 1000, rdt = Math.max(0, Math.min(0.25, t - lastT)), dt = Math.min(0.05, rdt); lastT = t; // rdt keeps the timeline in real time on slow devices
    if (mode === "intro") { introT = Math.min(1, introT + rdt / (still ? 0.05 : 3.4)); if (introT > 0.5) root.classList.add("live"); if (introT >= 1) mode = "ready"; }
    if (mode === "fly") { flyT = Math.max(0, Math.min(1, flyT + flyDir * rdt / (still ? 0.05 : 2.4))); if (flyT >= 1) { mode = "worlds"; root.classList.add("orbit"); } if (flyT <= 0) mode = "done"; }
    const k = p * STEPS; stageFrame(SL, t, dt, k); stageFrame(SR, t, dt, k);
    const show = mode !== "intro" || introT > 0.3; [SL, SR].forEach((st) => { st.coin.visible = show && !(st.shattered); st.points.visible = show; st.hist.visible = show; });

    // camera
    const u = mode === "intro" ? ease((introT - 0.34) / 0.66) : 1;
    const fyw = SR.fy * S, dLogo = (4.6 * S / (camera.aspect < 0.9 ? 0.74 : 0.36)) / (2 * T * camera.aspect);
    const base = V(Math.sin(t * 0.3) * 0.16 + px * 0.35, lookY + dist * 0.2 + Math.sin(t * 0.23) * 0.08 - py * 0.2, dist), look = V(0, lookY, 0);
    const lp = V(SX, fyw + 0.72 * S, dLogo), ll = V(SX, fyw + 0.72 * S, 0);
    wonShift += ((mode === "done" && root.classList.contains("won") ? 1 : 0) - wonShift) * Math.min(1, dt * 2.5);
    let pos = lp.clone().lerp(base, u), tgt = ll.clone().lerp(look, u), off = viewOff * u + (Hh * 0.27 - viewOff) * wonShift;
    if (holding || (p > 0 && mode === "ready")) { pos.lerp(tgt, 0.08 * p); if (!still) { pos.x += (Math.random() - 0.5) * 0.09 * p; pos.y += (Math.random() - 0.5) * 0.07 * p; } }
    if (mode === "fly" || mode === "worlds") {
      const e = ease(flyT), wc = WG.position, tall = camera.aspect < 0.9, elev = tall ? 0.92 : 0.52;
      if (zN++ % 12 === 0) zone(); if (!zFt) { zFt = tall ? 0.5 : 0.58; zOt = Hh * 0.17; } if (!zF) { zF = zFt; zO = zOt; } { const kz = 1 - Math.pow(0.03, rdt); zF += (zFt - zF) * kz; zO += (zOt - zO) * kz; }
      const Dw = Math.max((2 * RX + 3.0 * nodeS) / (2 * T * camera.aspect), (RZ * Math.sin(elev) + 2.0) / (T * zF));
      const wCam = V(wc.x + px * 0.5, wc.y + Math.sin(elev) * Dw - py * 0.3, wc.z + Math.cos(elev) * Dw);
      const gate0 = V(SX, fyw + 0.8 * S, 3.2), gate1 = V(SX, fyw + 0.8 * S, -4);
      pos = new THREE.CatmullRomCurve3([base, gate0, gate1, wCam]).getPoint(e);
      tgt = look.clone().lerp(V(wc.x, wc.y, wc.z), ease(e * 1.7)); off = viewOff * (1 - ease(e * 2)) + zO * ease(e);
    }
    offNow = off; camera.position.copy(pos); camera.lookAt(tgt); camera.setViewOffset(W, Hh, 0, offNow, W, Hh);

    // the orbit
    if (mode === "worlds") arriveT = Math.min(1, arriveT + rdt / 1.5);
    if (!wDrag) wRot += ((-wIndex * STEPA) - wRot) * Math.min(1, dt * 5);
    selPulse *= Math.pow(0.05, dt);
    const sel = ((wIndex % NW) + NW) % NW, showW = mode === "fly" || mode === "worlds"; WG.visible = showW;
    if (showW) {
      core.scale.setScalar(1 + 0.05 * Math.sin(t * 2.2) + selPulse); coreA.rotation.y += dt * 0.5; coreA.rotation.x += dt * 0.21; coreB.rotation.y -= dt * 0.27; coreB.rotation.z += dt * 0.11; coreHalo.rotation.y += dt * 0.18;
      coreGlow.material.opacity = 0.5 + 0.15 * Math.sin(t * 2.2) + selPulse;
      const labs = labelBox.children, kpx = Hh / (2 * T), wp = WG.position;
      nodes.forEach((n, i) => { if (!still && n.loaded && n.mat.map) { const mp = n.mat.map, k = (i === sel ? 0.84 : 0.9) + 0.035 * Math.sin(t * 0.5 + i); mp.repeat.set(k, k); mp.offset.set((1 - k) * (0.5 + 0.5 * Math.sin(t * 0.23 + i * 1.7)), (1 - k) * (0.5 + 0.5 * Math.cos(t * 0.19 + i))); }
        const a = i * STEPA + wRot, grow = ease(Math.max(0, Math.min(1, arriveT * 2 - i * 0.06))), x = Math.sin(a) * RX * grow, z = Math.cos(a) * RZ * grow;
        n.g.position.set(x, 0, z); n.g.quaternion.copy(camera.quaternion); n.depth = Math.cos(a);
        const isSel = i === sel, hov = i === wHover, target = (isSel ? 1.3 : hov ? 0.98 : (0.52 + 0.16 * (n.depth + 1)) * (1 - 0.2 * Math.pow(Math.abs(Math.sin(a)), 6))) * nodeS * Math.max(0.001, grow);
        n.s += (target - n.s) * Math.min(1, dt * 8); n.g.scale.setScalar(Math.max(0.001, n.s));
        n.ring.material.color.set(isSel ? AMBER : hov ? WHITE : 0x5b6b7a); n.halo.material.opacity += ((isSel ? 0.55 : hov ? 0.25 : 0) - n.halo.material.opacity) * Math.min(1, dt * 6);
        if (n.loaded) n.mat.color.setScalar(isSel || hov ? 1 : 0.5 + 0.2 * (n.depth + 1) / 2);
        const bp = n.beam.geometry.attributes.position; bp.setXYZ(0, 0, floorY, 0); bp.setXYZ(1, x, floorY, z); bp.setXYZ(2, x, Math.min(floorY, -1.04 * n.s), z); bp.needsUpdate = true; n.beam.material.opacity = isSel ? 0.95 : 0.16; n.beam.material.color.set(isSel ? AMBER : 0x6f86b8);
        const el = labs[i]; if (el) { tmpA.set(wp.x + x, wp.y, wp.z + z); const dd = camera.position.distanceTo(tmpA); tmpA.project(camera);
          el.style.transform = "translate(" + ((tmpA.x * 0.5 + 0.5) * W).toFixed(1) + "px," + ((-tmpA.y * 0.5 + 0.5) * Hh + 1.05 * n.s / dd * kpx + 6).toFixed(1) + "px) translate(-50%,0)";
          el.style.opacity = isSel ? "0" : (0.38 + 0.62 * (n.depth + 1) / 2).toFixed(2); el.style.pointerEvents = isSel ? "none" : "auto"; el.style.zIndex = String(100 + Math.round(n.depth * 50)); } });
    }
    renderer.render(scene, camera);
  }

  // steer the orbit by hand: drag to turn it, tap a portal to choose it
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), cv = $("gl"); let dragX = 0, dragRot = 0, moved = false;
  const pick = (e) => { ndc.set(e.clientX / W * 2 - 1, -(e.clientY / Hh * 2 - 1)); ray.setFromCamera(ndc, camera); const hit = ray.intersectObjects(nodes.map((n) => n.disc), false)[0]; return hit ? nodes.findIndex((n) => n.disc === hit.object) : -1; };
  cv.addEventListener("pointerdown", (e) => { if (mode !== "worlds") return; wDrag = true; moved = false; dragX = e.clientX; dragRot = wRot; try { cv.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ } });
  cv.addEventListener("pointermove", (e) => { if (mode !== "worlds") return; if (wDrag) { const dx = e.clientX - dragX; if (Math.abs(dx) > 6) moved = true; if (moved) wRot = dragRot + dx / Math.max(320, W) * 2.6; } else { wHover = pick(e); cv.style.cursor = wHover >= 0 ? "pointer" : "grab"; } });
  cv.addEventListener("pointerup", (e) => { if (!wDrag) return; wDrag = false; if (moved) api.world(((Math.round(-wRot / STEPA) % NW) + NW) % NW, true); else { const hit = pick(e); if (hit >= 0) api.world(hit); } });
  cv.addEventListener("pointercancel", () => { wDrag = false; });

  const api = {
    progress(v, h) { p = v; holding = h; },
    finish() { mode = "done"; p = 1; holding = false;
      SL.shattered = true; const c = SL.coin.position; SL.shards.forEach((sh) => { sh.m.visible = true; sh.m.position.copy(c); sh.m.scale.setScalar(1); sh.v.set((Math.random() - 0.5) * 5, Math.random() * 4.2, (Math.random() - 0.5) * 5); sh.w.set(Math.random() * 9, Math.random() * 9, 0); sh.life = 2.2 + Math.random(); });
      SR.landT = 0; setTimeout(() => { SR.wave.scale.setScalar(1); SR.wave.material.opacity = 1; SR.padGlow.material.opacity = 0.95; }, still ? 0 : 330); },
    reset() { mode = "ready"; p = 0; holding = false; SL.shattered = false; SR.landT = -1; SL.shards.forEach((sh) => { sh.life = 0; sh.m.visible = false; }); [SL, SR].forEach((st) => st.motes.forEach((m) => { m.dead = false; })); },
    enter() { flyDir = 1; mode = "fly"; arriveT = 0; }, back() { flyDir = -1; mode = "fly"; root.classList.remove("orbit"); },
    world(i, keepRot) { if (!keepRot) { const cur = Math.round(-wRot / STEPA), d = ((i - cur) % NW + NW) % NW; wIndex = cur + (d > NW / 2 ? d - NW : d); } else { wIndex = Math.round(-wRot / STEPA); } selPulse = 0.35; onWorld(((wIndex % NW) + NW) % NW); },
    toWorlds() { mode = "worlds"; flyT = 1; introT = 1; arriveT = 0; root.classList.add("live"); },
    resize,
    pause() { stopped = true; },
    resume() { if (!stopped) return; stopped = false; resize(); requestAnimationFrame((ts) => { lastT = ts / 1000; frame(ts); }); }
  };
  resize(); window.addEventListener("resize", resize);
  requestAnimationFrame((ts) => { lastT = ts / 1000; root.classList.add("lit"); frame(ts); });
  return api;
}

/* ---------- the flow ---------- */
let curWorld = 0, typeTimer = 0, direct = false, coin = null;
function say(text) { const el = $("voice"); clearInterval(typeTimer); if (still) { el.textContent = text; return; } let i = 0; el.textContent = ""; typeTimer = setInterval(() => { i += 2; el.textContent = text.slice(0, i); if (i >= text.length) clearInterval(typeTimer); }, 22); }
const SYN = { home: "home start", atlas: "atlas map worlds", launch: "launch create new coin token mint", configure: "config configure supply ticker name settings", how: "explain works guide", engines: "engine engines protocol",
  markets: "market markets chart charts price prices", trade: "trade trading buy sell swap", twin: "overview token summary", check: "check scan scanner verify safe", compare: "compare versus vs", regime: "regime trend bull bear",
  liquidity: "liquidity pool depth", reserve: "reserve backing covered", floor: "floor minimum", exit: "exit dump cashout", model: "model math fee fees economics", plans: "plan plans",
  dna: "dna fingerprint", security: "contract security mint freeze authority audit honeypot", rug: "rug rugpull scam risk", developer: "dev developer creator team", wallet: "wallet address", clusters: "cluster clusters linked connected", holders: "holder holders whale whales top", smart: "smart money", snipers: "sniper snipers bot bots", bundlers: "bundle bundler bundlers", insiders: "insider insiders", manipulation: "manipulation wash fake volume",
  quant: "quant quantitative", probability: "probability odds chance", monte: "monte carlo simulation simulate", survival: "survival survive", portfolio: "portfolio holdings",
  fairness: "fair fairness score distribution", protection: "protect protection protected", brake: "panic brake", stress: "stress attack break", sentinel: "sentinel alert alerts monitor watch",
  backtest: "backtest backtesting", history: "history replay past", oracle: "ask question oracle", reports: "report reports", verify: "verify proof live evidence", certificate: "certificate badge certified", whitepaper: "whitepaper paper docs", api: "api sdk developers",
  genetic: "genetic evolve evolution", testnet: "testnet devnet test", manifesto: "manifesto", community: "community telegram", narrative: "narrative story", influencers: "influencer influencers kol", governance: "governance rules", voting: "vote voting poll", rewards: "lpad reward rewards airdrop", roadmap: "roadmap calendar mainnet", learn: "learn video videos tutorial", contact: "contact feedback email" };
const STOP = " the a an to is i me my want do can what where show see of for and it this that with about on in how ";
let hit = null;
function find(q) { const words = q.toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 1 && STOP.indexOf(" " + x + " ") < 0); let best = null;
  const near = (n, x) => n === x ? 4 : (x.length >= 4 && n.length >= 4 && (n.indexOf(x.slice(0, Math.max(4, x.length - 1))) === 0 || x.indexOf(n.slice(0, Math.max(4, n.length - 1))) === 0)) ? 2 : 0;
  WD.forEach((w, wi) => w.ids.forEach((id, j) => { const names = w.pages[j].toLowerCase().split(/[^a-z0-9]+/), syn = (SYN[id] || "").split(" "), ctx = (w.name + " " + w.tag).toLowerCase().split(/[^a-z0-9]+/); let sc = 0;
    words.forEach((x) => { sc += Math.max(0, ...names.map((n) => near(n, x)), ...syn.map((n) => near(n, x))) + (ctx.indexOf(x) >= 0 ? 1 : 0); });
    if (sc > 0 && (!best || sc > best.sc)) best = { sc, wi, j }; }));
  return best; }
function openTab(wi, j) { const w = WD[wi]; if (integrated) leave("#/" + w.ids[j]); else $("wnote").textContent = "Prototype: on the site this tab opens “" + w.pages[j] + "”."; }
function onWorld(i, silent) { curWorld = i; const w = WD[i]; if (hit && hit.wi !== i) hit = null;
  $("wN").textContent = (i < 9 ? "0" : "") + (i + 1) + " / " + WD.length; $("wT").textContent = w.name; $("wR").textContent = coin ? detail(i) : w.tag; { const v = VID[w.name], vb = $("wvid"); vb.classList.toggle(cls("vshow"), !!v && !coin); if (v) vb.textContent = "\u25B6 Watch: " + v[1]; } $("wimg").src = artOf(i);
  const tabs = $("tabs"); tabs.textContent = "";
  w.pages.forEach((pg, j) => { const a = document.createElement(integrated ? "a" : "button"); a.className = cls("tab"); a.textContent = pg; if (integrated) a.href = "#/" + w.ids[j]; else a.type = "button";
    a.addEventListener("click", (e) => { e.preventDefault(); openTab(i, j); }); tabs.append(a); });
  Array.from($("labels").children).forEach((el, k) => el.classList.toggle(cls("sel"), k === i));
  if (hit) { const el = tabs.children[hit.j]; if (el) { el.classList.add(cls("hit")); try { tabs.scrollLeft = Math.max(0, el.offsetLeft - 24); } catch (e) { /* not a scroller */ } }
    say("> " + w.name.toUpperCase() + " / " + w.pages[hit.j].toUpperCase() + ". ENTER AGAIN TO OPEN."); sound.tick(); }
  else if (!silent) { say("> " + w.tag.toUpperCase()); sound.tick(); }
}
WD.forEach((w, i) => { const b = document.createElement("button"); b.type = "button"; b.className = cls("lab"); const n = document.createElement("b"); n.textContent = (i < 9 ? "0" : "") + (i + 1); b.append(n, w.name, document.createElement("i"));
  b.title = w.tag; b.addEventListener("click", () => { if (gfx) gfx.world(i); else onWorld(i); }); $("labels").append(b); });
const gfx = renderer ? build3D() : null;
if (!gfx) root.classList.add("live");
let left = false;
function leave(hash) { if (left) return; left = true; root.classList.add("out"); sound.quiet();
  setTimeout(() => { if (gfx) gfx.pause(); root.style.display = "none"; try { document.documentElement.style.overflow = ""; } catch (e) { /* nothing to restore */ } try { window.LPE_AFTER(hash); } catch (e) { /* the page decides what comes next */ } }, still ? 0 : 700); }
function openWorlds() { left = false; direct = true; root.style.display = ""; root.classList.remove("out", "won"); root.classList.add("live", "lit", "far", "orbit"); try { document.documentElement.style.overflow = "hidden"; } catch (e) { /* page keeps its scroll */ }
  if (gfx) { gfx.toWorlds(); gfx.resume(); } $("back").textContent = "Replay intro"; onWorld(curWorld, true); say(PROMPT); }
if (integrated) { root.classList.add("int"); window.LPE_OPEN_WORLDS = openWorlds;
  if (window.LPE_SKIP) { left = true; root.style.display = "none"; if (gfx) gfx.pause(); } else { try { document.documentElement.style.overflow = "hidden"; } catch (e) { /* page keeps its scroll */ } } }

const HOLD_MS = 3000, btn = $("hold"), hint = $("hint");
let p = 0, holding = false, done = false, last = 0, ticking = false;
function render() { hud("o", O, p * STEPS); hud("l", L, p * STEPS); btn.style.setProperty("--p", (p * 100).toFixed(1)); if (gfx) gfx.progress(p, holding); sound.level(p, holding && !done); }
function tick(ts) {
  const dt = Math.max(0, Math.min(250, ts - last)); last = ts;
  if (holding && !done) p = Math.min(1, p + dt / HOLD_MS); else if (!done && p > 0) p = Math.max(0, p - dt / 500);
  render();
  if (p >= 1 && !done) { finish(); return; }
  if (holding || (p > 0 && !done)) requestAnimationFrame(tick); else ticking = false;
}
function start() { if (done) return; sound.press(); holding = true; btn.classList.add("e-on"); hint.textContent = "Selling… keep holding."; if (!ticking) { ticking = true; last = performance.now(); requestAnimationFrame(tick); } }
function stop() { if (!holding) return; holding = false; btn.classList.remove("e-on"); if (!done) hint.textContent = "You let go. Hold the button down to sell everything."; }
function finish() {
  done = true; holding = false; ticking = false; p = 1; render(); btn.classList.remove("e-on");
  if (gfx) gfx.finish(); sound.shatter(); setTimeout(() => sound.land(), still ? 0 : 330);
  try { if (navigator.vibrate) navigator.vibrate([30, 60, 60]); } catch (e) { /* no vibration on this device */ }
  const oEnd = O.dump[STEPS], lEnd = L.dump[STEPS], oPL = oEnd.got - O.youPaid, lPL = lEnd.got - L.youPaid;
  $("vLine").textContent = lPL < 0 ? "It cost you " + money(-lPL) + "." : "You made " + money(lPL) + ".";
  $("vYouO").textContent = signed(oPL); $("vYouO").className = "e-bad"; $("vYouL").textContent = signed(lPL); $("vYouL").className = "e-good";
  const oMove = (oEnd.price / O.dump[0].price - 1) * 100, lMove = (lEnd.price / L.dump[0].price - 1) * 100;
  $("vMoveO").textContent = pct(oMove, 1); $("vMoveO").className = "e-bad"; $("vMoveL").textContent = Math.abs(lMove) < 0.005 ? "0.00%" : pct(lMove, 2); $("vMoveL").className = "e-good";
  $("vCrowdO").textContent = (oEnd.crowd / O.crowdPaid * 100).toFixed(0) + "%"; $("vCrowdO").className = "e-bad";
  $("vCrowdL").textContent = (lEnd.crowd / L.crowdPaid * 100).toFixed(0) + "%"; $("vCrowdL").className = "e-good";
  mark(); setTimeout(() => root.classList.add("won"), still ? 0 : 1500);
}
btn.addEventListener("pointerdown", (e) => { e.preventDefault(); try { btn.setPointerCapture(e.pointerId); } catch (x) { /* older browsers */ } start(); });
["pointerup", "pointercancel", "lostpointercapture"].forEach((n) => btn.addEventListener(n, stop));
btn.addEventListener("contextmenu", (e) => e.preventDefault());
btn.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); start(); } });
btn.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") stop(); });
$("skip").addEventListener("click", () => { if (!done) { sound.press(); finish(); } });
$("again").addEventListener("click", () => { done = false; p = 0; holding = false; root.classList.remove("won"); hint.textContent = "200,000,000 coins. Press and hold."; if (gfx) gfx.reset(); render(); });
const PROMPT = "> CHOOSE A WORLD, OR LAUNCH YOUR OWN COIN BELOW.";
$("enter").addEventListener("click", () => { direct = false; mark(); setTimeout(welOnce, still ? 0 : 3800); root.classList.add("far"); sound.whoosh(); onWorld(curWorld, true); say(PROMPT); if (gfx) gfx.enter(); else root.classList.add("orbit"); });
$("skipintro").addEventListener("click", () => { if (integrated) leave("#/home"); });
$("ask").addEventListener("submit", (e) => { e.preventDefault(); const q = $("q").value.trim(); if (!q) return; const r = find(q);
  if (!r) { hit = null; Array.from($("tabs").children).forEach((el) => el.classList.remove(cls("hit"))); say("> NO MATCH. TRY: RUG PULL, FLOOR, FEES, VOTE, CERTIFICATE."); return; }
  if (hit && hit.wi === r.wi && hit.j === r.j && curWorld === r.wi) { openTab(r.wi, r.j); return; }
  hit = r; if (gfx) gfx.world(r.wi); else onWorld(r.wi); });
$("wsite").addEventListener("click", () => { if (integrated) leave("#/home"); });
$("wlist").addEventListener("click", () => { if (integrated) leave("#/atlas"); });
$("back").addEventListener("click", () => { if (direct) { direct = false; $("back").textContent = "Back"; } root.classList.remove("far"); if (gfx) gfx.back(); else root.classList.remove("orbit"); });
const stepWorld = (d) => { const n = WD.length, i = ((curWorld + d) % n + n) % n; if (gfx) gfx.world(i); else onWorld(i); };
$("prev").addEventListener("click", () => stepWorld(-1)); $("next").addEventListener("click", () => stepWorld(1));
$("wui").addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") stepWorld(-1); if (e.key === "ArrowRight") stepWorld(1); });
$("snd").addEventListener("click", () => { const on = sound.toggle(); $("snd").textContent = on ? "SOUND ON" : "SOUND OFF"; $("snd").setAttribute("aria-pressed", on ? "true" : "false"); });
/* ---------- home: services, the tour, and a coin of your own ---------- */
const mark = () => { try { localStorage.setItem("lpe-seen", "1"); } catch (e) { /* storage is optional */ } };
const goWorld = (i) => { if (gfx) gfx.world(i); else onWorld(i); };
const openId = (id) => { for (let wi = 0; wi < WD.length; wi++) { const j = WD[wi].ids.indexOf(id); if (j >= 0) { openTab(wi, j); return; } } };
$("svcCheck").addEventListener("click", () => openId("check"));
$("svcTest").addEventListener("click", () => openId("testnet"));
$("svcFloor").addEventListener("click", () => openId("floor"));
Array.from($("mainnav").querySelectorAll("[data-go]")).forEach((b) => b.addEventListener("click", () => openId(b.getAttribute("data-go"))));
$("navPlans").addEventListener("click", () => { const miss = () => say("> PLANS AND PRICES ARE ON THE CHECK PAGE OF THE LIVE SITE."); if (!integrated || !/^https?:$/.test(location.protocol)) { miss(); return; } fetch("check.html", { method: "HEAD" }).then((r) => { if (r.ok) location.href = "check.html#tryOut"; else miss(); }, miss); });
{ const oldA = integrated ? document.querySelector(".sidefoot a") : null; if (oldA) $("navOld").addEventListener("click", () => { location.href = oldA.getAttribute("href"); }); else $("navOld").style.display = "none"; }
/* ---------- welcome card and the site's own videos ---------- */
const wel = (o) => $("wel").classList.toggle(cls("open"), o);
let welSeen = false; try { welSeen = localStorage.getItem("lpe-wel") === "1"; } catch (e) { /* storage is optional */ }
const welOnce = () => { if (welSeen) return; welSeen = true; try { localStorage.setItem("lpe-wel", "1"); } catch (e) { /* storage is optional */ } wel(true); };
function stopVid() { const v = $("vid"); $("vbox").classList.remove(cls("open")); try { v.pause(); } catch (e) { /* not playing */ } v.removeAttribute("src"); try { v.load(); } catch (e) { /* nothing loaded */ } }
function play(file, title) { const v = $("vid"); $("vidT").textContent = title; v.poster = "videos/" + file + ".jpg"; v.src = "videos/" + file + ".mp4"; $("vbox").classList.add(cls("open")); sound.quiet(); try { const pr = v.play(); if (pr && pr.catch) pr.catch(() => { /* the visitor presses play */ }); } catch (e) { /* the visitor presses play */ } }
$("vid").addEventListener("error", () => { if (!$("vbox").classList.contains(cls("open"))) return; stopVid(); say("> THIS VIDEO PLAYS ON THE SITE, NOT IN THIS PREVIEW."); });
$("vidX").addEventListener("click", stopVid);
$("wvid").addEventListener("click", () => { const v = VID[WD[curWorld].name]; if (v) play(v[0], v[1]); });
$("help").addEventListener("click", () => wel(true));
$("welX").addEventListener("click", () => wel(false)); $("welLook").addEventListener("click", () => wel(false));
$("welCheck").addEventListener("click", () => { wel(false); openId("check"); });
$("welLaunch").addEventListener("click", () => { wel(false); openId("launch"); });
$("welBreak").addEventListener("click", () => { wel(false); setMode(true); try { $("cname").focus(); } catch (e) { /* focus is a convenience */ } });
$("welTour").addEventListener("click", () => { wel(false); $("tour").click(); });
$("welVid").addEventListener("click", () => { wel(false); play("explainer-90s", "How it works, in 90 seconds"); });
$("wui").addEventListener("keydown", (e) => { if (e.key === "Escape") { wel(false); if ($("vbox").classList.contains(cls("open"))) stopVid(); } });
const base = life(200);
const TOUR = [[0, "1/5 GENESIS. EVERY COIN IS SOLD AT ONE FIXED PRICE FOR EVERYONE."], [2, "2/5 RESERVE. THE MONEY PAID FOR THE FLOOR STAYS UNDER THE PRICE."], [6, "3/5 DEFENSE. IN THE MODEL, DUMPING 200M COINS MOVES THE PRICE " + pct(base.move, 2) + " AND COSTS THE SELLER " + money(-base.pl) + "."], [9, "4/5 PROOF. DON'T TRUST IT. CHECK IT. THESE NUMBERS ARE RECOMPUTED IN YOUR BROWSER."], [11, "5/5 GOVERNANCE. THE LAUNCH RULES ARE UP FOR VOTE. NOW LAUNCH A COIN AND ATTACK IT."]];
let tourAt = -1;
$("tour").addEventListener("click", () => { tourAt++;
  if (tourAt >= TOUR.length) { tourAt = -1; $("tour").textContent = "Start here: 5 stops"; setMode(true); try { $("cname").focus(); } catch (e) { /* focus is a convenience */ } return; }
  goWorld(TOUR[tourAt][0]); say("> " + TOUR[tourAt][1]); $("tour").textContent = tourAt === TOUR.length - 1 ? "Launch your coin" : "Next stop (" + (tourAt + 2) + "/5)"; });
function setMode(c) { $("panel").classList.toggle(cls("coinmode"), c); $("mCoin").setAttribute("aria-pressed", c ? "true" : "false"); }
const mq = window.matchMedia ? matchMedia("(max-width:700px)") : null, place = () => { (mq && mq.matches ? $("svc") : $("wtools")).append($("wsite"), $("wlist"), $("back")); };
place(); if (mq) { try { mq.addEventListener("change", place); } catch (e) { /* older browsers keep the first layout */ } }
$("mFind").addEventListener("click", () => setMode(false)); $("mCoin").addEventListener("click", () => setMode(true));
const stage = (n) => { const el = $("coin"); [0, 1, 2].forEach((k) => el.classList.toggle(cls("st" + k), k === n)); };
function reading(i) { if (coin.real) return realReading(i); const R = coin.R, a = coin.hit, s = a ? R.after : R.born;
  return [["$0.0001"], [a ? (Math.abs(R.move) < 0.005 ? "0.00%" : pct(R.move, 2)) : "$" + s.price.toFixed(6)], [money(s.reserve)], [(R.you / 8).toFixed(1) + "%", 1], [broke() + "/" + SIZES.length, broke() ? 1 : 0], [(s.crowdBack / R.crowdPaid * 100).toFixed(0) + "%"],
    [a ? signed(R.pl) : "READY", a ? 0 : 1], [a ? "REPLAY" : "", 0], [""], [R.held ? "TRUE" : "FALSE", R.held ? 0 : 1], [""], [""]][i]; }
function detail(i) { if (coin.real) return realDetail(i); const R = coin.R, a = coin.hit, s = a ? R.after : R.born, N = "$" + coin.name, big = R.you + "M", W = WD[i];
  return [N + ": 800,000,000 coins sold at one fixed price, $0.0001.",
    a ? "Price moved " + (Math.abs(R.move) < 0.005 ? "0.00%" : pct(R.move, 2)) + " after you sold " + big + ". On an ordinary curve the same sale moves it " + pct(coin.O.move, 1) + "." : "Price $" + s.price.toFixed(6) + ". Nothing has been sold back yet.",
    "The reserve holds " + money(s.reserve) + ". The floor needs " + money(s.need) + " for the coins still out.",
    "You hold " + (R.you / 8).toFixed(1) + "% of the sale in " + (R.you / LOT) + " wallets.",
    "All " + SIZES.length + " attack sizes from 25M to 400M were run just now. " + broke() + " ended below the floor.",
    "If every other holder sold now, they would get back " + (s.crowdBack / R.crowdPaid * 100).toFixed(0) + "% of what they paid.",
    a ? (R.pl < 0 ? "The attack cost you " + money(-R.pl) : "The attack made you " + money(R.pl)) + ". On an ordinary curve it pays " + signed(coin.O.pl) + "." : "Not attacked yet. Press Attack it.",
    a ? "This run is saved in a link. Anyone can replay it in their own browser." : "Attack the coin to get a replay link.",
    W.tag + ".", "Reserve covers floor × coins out: " + (R.held ? "TRUE" : "FALSE") + ". Recomputed in your browser just now.", W.tag + ".", W.tag + "."][i]; }
const NOTE0 = $("wnote").innerHTML, TAG0 = $("simtag").innerHTML;
function paint(slow) { $("wlead").classList.toggle(cls("alive"), !!coin); const live = !!(coin && coin.real);
  if (live) { $("simtag").textContent = "LIVE CHECK"; $("wnote").textContent = "LIVE CHECK. These results come from the site\u2019s free check of this token, read just now. They are observations, not advice, and they can change. Worlds with no result stay dark."; }
  else { $("simtag").innerHTML = TAG0; $("wnote").innerHTML = NOTE0; } Array.from($("labels").children).forEach((el, k) => { const set = () => { const r = coin ? reading(k) : [""]; el.lastChild.textContent = r[0] ? " " + r[0] : ""; el.classList.toggle(cls("hot"), r[1] === 1); el.classList.toggle(cls("redl"), r[1] === 2); el.classList.toggle(cls("mutel"), r[1] === 3); };
  if (slow && !still) setTimeout(set, 90 * k); else set(); }); $("wR").textContent = coin ? detail(curWorld) : WD[curWorld].tag; }
function launch(name, you) { coin = { name, R: life(you), O: ordinary(you), hit: false }; $("csize").value = String(you); sizeLabel(); stage(1); setMode(true); sound.land(); paint(true); goWorld(0);
  say("> $" + name + " IS LIVE. 800M COINS SOLD AT $0.0001. NOW TRY TO KILL IT."); }
function sizeLabel() { const y = Number($("csize").value); $("csizeL").textContent = "YOU SNIPE " + y + "M · " + (y / 8).toFixed(1) + "% OF THE SALE"; }
function attack() { if (!coin || coin.real) return; const y = Number($("csize").value); coin.R = life(y); coin.O = ordinary(y); coin.hit = true; sound.shatter(); setTimeout(() => sound.land(), still ? 0 : 330);
  const R = coin.R, t = $("crecT"); t.textContent = "";
  const b = document.createElement("b"); b.textContent = "You dumped " + y + "M of $" + coin.name + ". " + (R.pl < 0 ? "It cost you " + money(-R.pl) + "." : "You made " + money(R.pl) + ".");
  t.append(b, " Price " + (Math.abs(R.move) < 0.005 ? "0.00%" : pct(R.move, 2)) + ". On an ordinary curve the same attack pays " + signed(coin.O.pl) + ". [s] Simulation.");
  stage(2); btns(); paint(true); goWorld(6); say("> ATTACK OVER. " + (R.pl < 0 ? "IT COST YOU " + money(-R.pl) : "YOU MADE " + money(R.pl)) + ". THE FLOOR " + (R.held ? "HELD." : "BROKE.")); }
/* ---------- a real coin: the worlds read the site's own free check ---------- */
const addrKind = (v) => /^0x[0-9a-fA-F]{40}$/.test(v) ? "evm" : /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v) ? "sol" : "";
const RANK = { fail: 3, caution: 2, pass: 1, info: 0 }, SEV = { fail: "Fail", caution: "Caution", pass: "Pass", info: "Note" };
const WORLD_OF = { supply: 0, trading: 1, liquidity: 2, reserve: 2, control: 3, launch: 3, holders: 5, history: 7 }; // anything else is shown under Proof
const norm = (x) => ({ id: String(x.id || ""), severity: RANK[x.severity] !== undefined ? x.severity : "info", title: String(x.title || "").slice(0, 120), detail: String(x.detail || "").slice(0, 240) });
function realReading(i) { if (!coin.W) return ["…", 3]; const a = coin.W[i]; if (!a.length) return ["", 3]; const w = a[0].severity, n = a.filter((x) => x.severity === w).length;
  return w === "fail" ? [n + " FAIL", 2] : w === "caution" ? [n + " CAUTION", 1] : w === "pass" ? ["PASS", 0] : ["NOTE", 3]; }
function realDetail(i) { if (!coin.W) return "Reading the token on the chain…"; const a = coin.W[i]; if (!a.length) return "No data from the free check for this world.";
  return SEV[a[0].severity] + ": " + a[0].title + ". " + a[0].detail + (a.length > 1 ? " (" + (a.length - 1) + " more here.)" : ""); }
const btns = () => { const r = !!(coin && coin.real); $("ccopy").textContent = r ? "Copy report link" : "Copy replay link"; $("cimg").textContent = r ? "Open the full check" : "Save image"; };
function scan(addr, chain) { const short = addr.slice(0, 5) + "…" + addr.slice(-4); coin = { real: true, addr, chain, short, W: null }; setMode(true); stage(2); btns();
  $("crecT").textContent = "Reading " + short + " on " + chain + "…"; paint(false); say("> READING THE TOKEN ON THE CHAIN…");
  const mine = () => coin && coin.real && coin.addr === addr;
  const fail = (msg) => { if (!mine()) return; coin.W = WD.map(() => []); $("crecT").textContent = msg; paint(false); say("> THE CHECK DID NOT RUN HERE."); };
  if (!/^https?:$/.test(location.protocol)) { fail("The live check runs on the website, not from a file on disk. Use Open the full check on landingpad.fun."); return; }
  fetch("/poef-api/v1/check?chain=" + encodeURIComponent(chain) + "&address=" + encodeURIComponent(addr)).then((r) => r.json()).then((d) => { if (!mine()) return;
    if (!d || d.error || !Array.isArray(d.findings)) { fail(String((d && d.detail) || "The check did not run. Try again in a minute.").slice(0, 200)); return; }
    const list = d.findings.slice(0, 60).map(norm);
    if (d.sell_test && !list.some((x) => x.id === "trading.sell")) list.unshift(norm({ id: "trading.sell", severity: d.sell_test.severity, title: "Sell test: " + (d.sell_test.title || ""), detail: d.sell_test.detail }));
    coin.W = WD.map(() => []); list.forEach((x) => { const w = WORLD_OF[x.id.split(".")[0]]; coin.W[w === undefined ? 9 : w].push(x); }); coin.W.forEach((a) => a.sort((x, y) => RANK[y.severity] - RANK[x.severity]));
    const cnt = (v) => list.filter((x) => x.severity === v).length, t = $("crecT"), b = document.createElement("b"); t.textContent = "";
    b.textContent = short + " on " + chain + ": " + list.length + " checks read."; t.append(b, " " + cnt("fail") + " fail, " + cnt("caution") + " caution, " + cnt("pass") + " pass." + (d.more > 0 ? " " + Number(d.more) + " more in the full check." : "") + " Source: the site's free check, read just now. Worlds with no result stay dark.");
    let worst = -1, at = 0; coin.W.forEach((a, k) => { if (a.length && RANK[a[0].severity] > worst) { worst = RANK[a[0].severity]; at = k; } });
    paint(true); goWorld(at); say("> " + list.length + " CHECKS READ. " + cnt("fail") + " FAIL, " + cnt("caution") + " CAUTION."); sound.land();
  }).catch(() => fail("The check service is not reachable from here. Use Open the full check on landingpad.fun.")); }
/* the receipt as a picture, drawn in the browser */
function shot() { const R = coin.R, c = document.createElement("canvas"), g = c.getContext("2d"); c.width = 1200; c.height = 630;
  g.fillStyle = "#05070A"; g.fillRect(0, 0, 1200, 630); g.fillStyle = "#F5A524"; g.fillRect(0, 618, 1200, 12);
  g.save(); g.translate(64, 56); g.scale(1.25, 1.25); const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
  g.fillStyle = "#0A0D14"; rr(0, 0, 64, 64, 14); g.fill(); g.strokeStyle = "#4C7DFF"; g.lineWidth = 7; g.beginPath(); g.arc(32, 43, 17.5, Math.PI, 0); g.stroke(); g.fillStyle = "#F5A524"; rr(9, 43, 46, 7, 2); g.fill(); g.restore();
  g.fillStyle = "#F2F5F7"; g.font = "500 30px 'Space Grotesk', sans-serif"; g.fillText("LANDING PAD", 164, 108);
  g.font = "500 62px 'Space Grotesk', sans-serif"; g.fillText("I tried to rug $" + coin.name + ".", 64, 268);
  g.fillStyle = R.pl < 0 ? "#F5A524" : "#FF5C7A"; g.font = "500 92px 'Space Grotesk', sans-serif"; g.fillText(R.pl < 0 ? "It cost me " + money(-R.pl) + "." : "I made " + money(R.pl) + ".", 64, 380);
  g.fillStyle = "#C9D2D9"; g.font = "400 30px Inter, sans-serif"; g.fillText("Dumped " + R.you + "M coins. Price " + (Math.abs(R.move) < 0.005 ? "0.00%" : pct(R.move, 2)) + ".", 64, 446); g.fillText("Same attack on an ordinary curve: " + signed(coin.O.pl) + ".", 64, 488);
  g.fillStyle = "#9AA7B2"; g.font = "400 24px 'JetBrains Mono', monospace"; g.fillText("[s] SIMULATION OF THE FIXED-PRICE SALE. NOT A REAL TOKEN.", 64, 552);
  const link = /^https?:$/.test(location.protocol) ? runLink().replace(/^https?:\/\//, "") : "landingpad.fun"; g.fillText("RE-RUN IT: " + link.slice(0, 60), 64, 588);
  const save = (url) => { const a = document.createElement("a"); a.href = url; a.download = "landingpad-" + coin.name.toLowerCase() + "-" + R.you + "m.png"; root.appendChild(a); a.click(); a.remove(); };
  try { c.toBlob((bl) => { if (!bl) return; const u = URL.createObjectURL(bl); save(u); setTimeout(() => URL.revokeObjectURL(u), 4000); }, "image/png"); } catch (e) { say("> THIS BROWSER CANNOT SAVE THE IMAGE."); } }
$("cimg").addEventListener("click", () => { if (!coin) return;
  if (coin.real) { const u = "check.html?ca=" + encodeURIComponent(coin.addr) + "&chain=" + encodeURIComponent(coin.chain); if (integrated) location.href = u; else say("> ON THE SITE THIS OPENS THE FULL CHECK PAGE."); return; }
  shot(); });
const runLink = () => location.href.split("#")[0] + (coin.real ? "#/scan/" + coin.chain + "/" + coin.addr : "#/run/" + coin.name + "/" + coin.R.you);
$("cname").addEventListener("input", () => { $("cchain").hidden = addrKind($("cname").value.trim()) !== "evm"; });
$("cform").addEventListener("submit", (e) => { e.preventDefault(); const raw = $("cname").value.trim(), kind = addrKind(raw); if (kind) { scan(raw, kind === "sol" ? "solana" : $("cchain").value); return; } const name = $("cname").value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10); if (!name) { say("> GIVE YOUR COIN A NAME FIRST. LETTERS AND NUMBERS."); return; } launch(name, 200); });
$("csize").addEventListener("input", sizeLabel);
$("cgo").addEventListener("click", attack);
$("cnew").addEventListener("click", () => { coin = null; stage(0); paint(false); $("cname").value = ""; $("cchain").hidden = true; say(PROMPT); });
$("ccopy").addEventListener("click", () => { const link = runLink(), ok = () => { $("ccopy").textContent = "Link copied"; setTimeout(btns, 1800); }, show = () => { const t = $("crecT"); t.textContent = link; };
  try { navigator.clipboard.writeText(link).then(ok, show); } catch (e) { show(); } });
let seen = false; try { seen = localStorage.getItem("lpe-seen") === "1"; } catch (e) { /* storage is optional */ }
const rp = /^#\/run\/([A-Za-z0-9]{1,10})\/(\d{2,3})$/.exec(location.hash || ""), rpYou = rp ? Number(rp[2]) : 0;
const sc = /^#\/scan\/(solana|ethereum|base|bnb|arbitrum)\/([0-9A-Za-z]{32,44})$/.exec(location.hash || "");
if (!(integrated && window.LPE_SKIP) && (seen || rp || sc)) { openWorlds();
  if (sc && addrKind(sc[2])) scan(sc[2], sc[1]); else if (!rp) welOnce();
  if (rp && SIZES.indexOf(rpYou) >= 0) { launch(rp[1].toUpperCase(), rpYou); say("> REPLAYING $" + rp[1].toUpperCase() + ". THE NUMBERS ARE COMPUTED IN YOUR BROWSER."); setTimeout(attack, still ? 0 : 2600); } }
render();
window.__sim = { L, O, life, ordinary };

})();
}
function boot(){var root=document.createElement("div");root.id="lpe";root.className="boot";root.innerHTML=TEMPLATE;document.body.appendChild(root);main();}
/* opened straight from disk, a browser will not let WebGL read picture files, so the portal pictures come from entry-art.js instead */
if(location.protocol==="file:"&&!window.LPE_ART){var s=document.createElement("script");s.src="next/entry-art.js";s.onload=boot;s.onerror=boot;document.body.appendChild(s);}else boot();
})();
