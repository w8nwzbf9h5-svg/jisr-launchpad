// Model of the optional batch lane, priced with the real curve (CoinMarket quotes on a local chain).
// Compares one window of orders traded instantly (in arrival order, with a sandwich bot) against the
// same orders settled as one batch: buys and sells are matched with each other first, only the
// difference goes to the curve, and everybody in the batch gets the same price.
//   npx hardhat run scripts/model-batch-lane.js
const { ethers } = require("hardhat");
const E18 = 10n ** 18n, M = 1_000_000n * E18, U = 10n ** 6n, FAR = 2n ** 64n, MAXU = ethers.MaxUint256;
const usd = (x) => Number(x) / 1e6, mc = (x) => Number(x / E18) / 1e6;

async function wallet(stable, market, coin) {
  const w = ethers.Wallet.createRandom().connect(ethers.provider);
  await ethers.provider.send("hardhat_setBalance", [w.address, "0x56BC75E2D63100000"]);
  await stable.mint(w.address, 10_000_000n * U);
  await stable.connect(w).approve(market.target, MAXU); await coin.connect(w).approve(market.target, MAXU);
  return w;
}

async function fresh(prefillCoins) {
  const s = await ethers.getSigners();
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("USD", "USD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, s[1].address, s[0].address, 100000n * U);
  const rc = await (await factory.connect(s[2]).createCoin("Model Coin", "MODEL", "")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const market = await ethers.getContractAt("CoinMarket", ev.args.market), coin = await ethers.getContractAt("Coin", ev.args.coin);
  const w = [];
  for (let i = 0; i < 20; i++) w.push(await wallet(stable, market, coin));
  // earlier holders: fill the sale and part of the curve, 20M coins per wallet (the wallet cap is 25M)
  let left = prefillCoins;
  while (left > 0n) { const n = left > 20n * M ? 20n * M : left; await market.connect(await wallet(stable, market, coin)).buy(n, MAXU, FAR); left -= n; }
  await ethers.provider.send("evm_mine", []);
  return { s: w, stable, market, coin };
}

// Buyers state coins wanted at about the current price; sellers state coins to sell.
const window = [
  { who: 3, side: "buy", coins: 8n * M }, { who: 4, side: "sell", coins: 5n * M }, { who: 5, side: "buy", coins: 12n * M },
  { who: 6, side: "buy", coins: 3n * M }, { who: 7, side: "sell", coins: 9n * M }, { who: 8, side: "buy", coins: 6n * M },
];

async function main() {
  const PREFILL = 880n * M; // the sale (800M) is sold out and 80M coins are on the curve
  async function instantRun(withBot) {
  // ---------------- instant, with a bot that buys just before the biggest buy and sells a block later
  const c = await fresh(PREFILL);
  for (const o of window.filter((o) => o.side === "sell")) await c.market.connect(c.s[10 + o.who]).buy(o.coins, MAXU, FAR); // sellers' coins
  await ethers.provider.send("evm_mine", []);
  const bot = c.s[19];
  const botStart = await c.stable.balanceOf(bot.address);
  const instant = [];
  const big = window.reduce((a, o) => (o.side === "buy" && o.coins > a.coins ? o : a), { coins: 0n });
  for (const o of window) {
    if (withBot && o === big) await c.market.connect(bot).buy(15n * M, MAXU, FAR);
    if (o.side === "buy") { const q = await c.market.quoteBuy(o.coins); await c.market.connect(c.s[o.who]).buy(o.coins, MAXU, FAR); instant.push({ ...o, price: usd(q.total) / mc(o.coins) }); }
    else { const q = await c.market.quoteSell(o.coins); await c.market.connect(c.s[10 + o.who]).sell(o.coins, 0, c.s[10 + o.who].address, FAR); instant.push({ ...o, price: usd(q.net) / mc(o.coins) }); }
  }
  await ethers.provider.send("evm_mine", []);
  if (withBot) await c.market.connect(bot).sell(await c.coin.balanceOf(bot.address), 0, bot.address, FAR);
  return { instant, botProfit: usd((await c.stable.balanceOf(bot.address)) - botStart) };
  }
  const plain = (await instantRun(false)).instant;
  const { instant, botProfit } = await instantRun(true);
  let c;

  // ---------------- batch: match buys with sells, send only the difference to the curve
  c = await fresh(PREFILL);
  for (const o of window.filter((o) => o.side === "sell")) await c.market.connect(c.s[10 + o.who]).buy(o.coins, MAXU, FAR); // same starting state
  await ethers.provider.send("evm_mine", []);
  const B = window.filter((o) => o.side === "buy").reduce((a, o) => a + o.coins, 0n);
  const S = window.filter((o) => o.side === "sell").reduce((a, o) => a + o.coins, 0n);
  const fee = Number(await c.market.FEE_BPS()) / 1e4;
  let mid, net;
  if (B >= S) { const q = await c.market.quoteBuy(B - S); mid = usd(q.floorPart + q.premiumPart) / mc(B - S); net = `buy ${mc(B - S)}M on the curve`; }
  else { const q = await c.market.quoteSell(S - B); mid = usd(q.gross) / mc(S - B); net = `sell ${mc(S - B)}M on the curve`; }
  const batch = window.map((o) => ({ ...o, price: o.side === "buy" ? mid * (1 + fee) : mid * (1 - fee) }));

  console.log(`Window: buys ${mc(B)}M coins, sells ${mc(S)}M coins. Batch sends to the curve: ${net}.`);
  console.log("order          instant, no bot   instant + bot      batch   ($ per 1M coins)");
  window.forEach((o, i) => {
    console.log(`${o.side.padEnd(4)} ${String(mc(o.coins)).padStart(3)}M (w${o.who})   ${plain[i].price.toFixed(0).padStart(12)}   ${instant[i].price.toFixed(0).padStart(12)}   ${batch[i].price.toFixed(0).padStart(8)}`);
  });
  const total = (arr) => arr.reduce((a, o) => a + (o.side === "buy" ? -1 : 1) * o.price * mc(o.coins), 0);
  console.log(`Net USD for all six traders together: instant ${total(plain).toFixed(0)}, instant + bot ${total(instant).toFixed(0)}, batch ${total(batch).toFixed(0)}`);
  console.log(`Sandwich bot in the instant market: ${botProfit >= 0 ? "+" : ""}${botProfit.toFixed(2)} USD. In the batch it has no earlier or later order to stand between.`);
}
main().catch((e) => { console.error(e); process.exit(1); });
