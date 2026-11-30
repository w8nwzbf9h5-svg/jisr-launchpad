// Attack and dump scenarios against the real EVM contracts on a local Hardhat chain.
// Run: npx hardhat run scripts/attack-sim.js
// Every scenario starts from a fresh coin. Amounts are in test dollars (6 decimals).
const { ethers } = require("hardhat");

const E18 = 10n ** 18n, M = 1_000_000n * E18, FAR = 2n ** 64n, MAXU = ethers.MaxUint256, U = 10n ** 6n;
const usd = (x) => "$" + (Number(x) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 0 });
const mil = (x) => (Number(x / E18) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "M";

let signers;
async function freshCoin() {
  const [owner, platform, creator] = signers;
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * U);
  const rc = await (await factory.connect(creator).createCoin("Test", "TEST", "")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const coin = await ethers.getContractAt("Coin", ev.args.coin), market = await ethers.getContractAt("CoinMarket", ev.args.market);
  const ready = new Set();
  const prep = async (u) => {
    if (ready.has(u.address)) return;
    await stable.mint(u.address, 100_000_000n * U);
    await stable.connect(u).approve(market.target, MAXU);
    await coin.connect(u).approve(market.target, MAXU);
    ready.add(u.address);
  };
  const book = new Map(); // address -> { name, spent, got }
  const acct = (u, name) => { if (!book.has(u.address)) book.set(u.address, { name, spent: 0n, got: 0n }); return book.get(u.address); };
  const bal = (u) => stable.balanceOf(u.address);
  const ctx = {
    stable, coin, market, book,
    async mcap() { return (await market.currentPrice()) * 1_000_000_000n * E18 / 10n ** 36n; },
    async buy(u, name, coins, bps) {
      await prep(u); const b0 = await bal(u);
      if (bps) await market.connect(u).buyProtected(coins, bps, MAXU, FAR); else await market.connect(u).buy(coins, MAXU, FAR);
      acct(u, name).spent += b0 - await bal(u);
    },
    async sell(u, name, coins) {
      const b0 = await bal(u);
      await market.connect(u).sell(coins, 0, u.address, FAR);
      acct(u, name).got += (await bal(u)) - b0;
    },
    held: (u) => coin.balanceOf(u.address),
    // the dollars the contract holds must equal everything it owes
    async solvent() {
      const owed = (await market.floorReserve()) + (await market.premiumReserve()) + (await market.creatorFees()) + (await market.platformFees()) + (await market.protectedTotal());
      return (await stable.balanceOf(market.target)) >= owed;
    },
    // coins of the curve needed for a market cap: price = a(1 + s(2C-s)/(C-s)^2)  =>  C/(C-s) = sqrt(cap / 100k)
    curveFor(capUsd) {
      const C = 200_000_000; const r = Math.sqrt(capUsd / 100000);
      return BigInt(Math.floor(C - C / r)) * E18;
    }
  };
  return ctx;
}

function report(title, ctx, lines) {
  console.log("\n=== " + title + " ===");
  for (const l of lines) console.log("  " + l);
  const groups = new Map();
  for (const v of ctx.book.values()) { const g = groups.get(v.name) || { n: 0, spent: 0n, got: 0n }; g.n++; g.spent += v.spent; g.got += v.got; groups.set(v.name, g); }
  for (const [name, g] of groups) {
    const pl = g.got - g.spent;
    console.log("  " + name + (g.n > 1 ? " (" + g.n + " wallets)" : "") + ": paid " + usd(g.spent) + ", got back " + usd(g.got) + ", result " + (pl >= 0n ? "+" : "") + usd(pl) + " (" + (g.spent ? (Number(pl * 10000n / g.spent) / 100).toFixed(1) : "0") + "%)");
  }
}

// the sale, 800M coins at $0.0001, bought by 40 ordinary wallets of 20M each
async function crowdSale(ctx, from) {
  for (let i = 0; i < 40; i++) await ctx.buy(signers[from + i], "Early crowd (sale price)", 20n * M, 0);
}

async function main() {
  signers = await ethers.getSigners();
  const crowd = 3, whaleA = 50, whaleB = 51, late = 43;
  const out = [];

  /* 1. Crowd pumps to $25M with no protection (wallet limit applies), then the late buyers all dump */
  {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    const target = ctx.curveFor(25_000_000); let left = target, i = 0;
    while (left > 0n) { const c = left > 25n * M ? 25n * M : left; await ctx.buy(signers[late + i++], "Late crowd (curve, no protection)", c, 0); left -= c; }
    const peak = await ctx.mcap();
    for (let k = 0; k < i; k++) await ctx.sell(signers[late + k], "Late crowd (curve, no protection)", await ctx.held(signers[late + k]));
    const afterLate = await ctx.mcap(), floor = await ctx.market.floorPrice();
    for (let k = 0; k < 40; k++) await ctx.sell(signers[crowd + k], "Early crowd (sale price)", await ctx.held(signers[crowd + k]));
    report("1. Crowd pump to $25M without protection, then everyone sells (late buyers first)", ctx, [
      "Late buyers needed: " + i + " wallets (25M limit each)", "Peak market cap: " + usd(peak), "After the late buyers sold: " + usd(afterLate),
      "Floor price after: $" + (Number(floor) / 1e24).toFixed(6), "Contract solvent: " + await ctx.solvent()]);
  }

  /* 2. A whale with 50% protection pumps from the end of the sale to $25M, then dumps all at once */
  for (const [bps, how] of [[5000, "all at once"], [5000, "in 10 equal parts"], [3000, "all at once"], [7000, "all at once"]]) {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    const w = signers[whaleA], name = "Whale (" + bps / 100 + "% protected)";
    await ctx.buy(w, name, ctx.curveFor(25_000_000), bps);
    const peak = await ctx.mcap(), kept = await ctx.market.protectedOf(w.address), coins = await ctx.held(w);
    if (how === "all at once") await ctx.sell(w, name, coins);
    else for (let k = 0; k < 10; k++) await ctx.sell(w, name, k === 9 ? await ctx.held(w) : coins / 10n);
    const after = await ctx.mcap();
    for (let k = 0; k < 40; k++) await ctx.sell(signers[crowd + k], "Early crowd (sale price)", await ctx.held(signers[crowd + k]));
    report("2. Whale " + bps / 100 + "% protection pumps to $25M, sells " + how + ", then the crowd sells", ctx, [
      "Whale holds " + mil(coins) + " coins (" + (Number(coins * 10000n / (1_000_000_000n * E18)) / 100) + "% of supply)", "Set aside in the whale's name: " + usd(kept),
      "Peak market cap: " + usd(peak), "Market cap after the whale sold: " + usd(after), "Contract solvent: " + await ctx.solvent()]);
  }

  /* 3. Whale pumps to the top of the curve (~$40M) with 30% protection; a second whale follows in at the top; first whale dumps */
  {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    const a = signers[whaleA], b = signers[whaleB];
    await ctx.buy(a, "First whale (30%)", ctx.curveFor(25_000_000), 3000);
    const mid = await ctx.mcap();
    const rest = 190n * M - (await ctx.market.curveOut());
    await ctx.buy(b, "Second whale, buys the top (no protection; 25M limit)", rest > 25n * M ? 25n * M : rest, 0);
    const peak = await ctx.mcap();
    await ctx.sell(a, "First whale (30%)", await ctx.held(a));
    const after = await ctx.mcap();
    await ctx.sell(b, "Second whale, buys the top (no protection; 25M limit)", await ctx.held(b));
    for (let k = 0; k < 40; k++) await ctx.sell(signers[crowd + k], "Early crowd (sale price)", await ctx.held(signers[crowd + k]));
    report("3. Whale 30% to $25M, a second buyer chases the top, the first whale dumps", ctx, [
      "After the first whale: " + usd(mid), "Peak: " + usd(peak), "After the first whale dumped: " + usd(after), "Contract solvent: " + await ctx.solvent()]);
  }

  /* 4. Highest possible market cap: the curve stops at 190M of its 200M coins */
  {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    const w = signers[whaleA];
    await ctx.buy(w, "Whale (50%) to the end of the curve", 190n * M, 5000);
    const peak = await ctx.mcap();
    await ctx.sell(w, "Whale (50%) to the end of the curve", await ctx.held(w));
    for (let k = 0; k < 40; k++) await ctx.sell(signers[crowd + k], "Early crowd (sale price)", await ctx.held(signers[crowd + k]));
    report("4. The highest market cap the curve allows, then a full dump", ctx, ["Peak market cap: " + usd(peak), "Contract solvent: " + await ctx.solvent()]);
  }

  /* 5. The crowd pumps to $20M, a protected whale buys the top, and the crowd sells first: the whale is the last one out */
  {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    let left = ctx.curveFor(20_000_000), i = 0;
    while (left > 0n) { const c = left > 25n * M ? 25n * M : left; await ctx.buy(signers[late + i++], "Late crowd (curve, no protection)", c, 0); left -= c; }
    const w = signers[whaleB];
    const top = 190n * M - (await ctx.market.curveOut());
    await ctx.buy(w, "Whale buys the top (50% protected)", top, 5000);
    const peak = await ctx.mcap(), kept = await ctx.market.protectedOf(w.address);
    for (let k = 0; k < i; k++) await ctx.sell(signers[late + k], "Late crowd (curve, no protection)", await ctx.held(signers[late + k]));
    await ctx.sell(w, "Whale buys the top (50% protected)", await ctx.held(w));
    for (let k = 0; k < 40; k++) await ctx.sell(signers[crowd + k], "Early crowd (sale price)", await ctx.held(signers[crowd + k]));
    report("5. Crowd to $20M, a 50% protected whale buys the top, the crowd sells first", ctx, [
      "Whale bought " + mil(top) + " coins at the top", "Set aside in the whale's name: " + usd(kept), "Peak: " + usd(peak), "Contract solvent: " + await ctx.solvent()]);
  }
  void out;
}
main().catch((e) => { console.error(e); process.exit(1); });
