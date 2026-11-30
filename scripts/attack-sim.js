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
    await stable.mint(u.address, 100_000_000_000n * U);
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
    // curve coins needed for a market cap (plan 3): phase one price = a(V/(V-s))^2, phase two = P1 (X/(X-t))^2
    curveFor(capUsd) {
      const r = capUsd / 100000, V = 103.25e6, R2 = (103.25 / 3.25) ** 2;
      if (r <= R2) return BigInt(Math.floor(V - V / Math.sqrt(r))) * E18;
      return BigInt(Math.floor(100e6 + 100e6 * (1 - Math.sqrt(R2 / r)))) * E18;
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
  const crowd = 3, late = 43, whaleA = 50, whaleB = 51;
  const pump = async (ctx, u, name, capUsd, bps) => { const need = ctx.curveFor(capUsd) - (await ctx.market.curveOut()); if (need > 0n) await ctx.buy(u, name, need, bps); };
  const crowdOut = async (ctx) => { for (let k = 0; k < 40; k++) await ctx.sell(signers[crowd + k], "Early crowd (sale price)", await ctx.held(signers[crowd + k])); };

  /* 1. Ordinary wallets (no protection, 25M limit) pump to $100M, then everyone sells, the late buyers first */
  {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    let left = ctx.curveFor(100_000_000), i = 0;
    while (left > 0n) { const c = left > 25n * M ? 25n * M : left; await ctx.buy(signers[late + i++], "Late crowd (no protection)", c, 0); left -= c; }
    const peak = await ctx.mcap();
    for (let k = 0; k < i; k++) await ctx.sell(signers[late + k], "Late crowd (no protection)", await ctx.held(signers[late + k]));
    const after = await ctx.mcap();
    await crowdOut(ctx);
    report("1. " + i + " ordinary wallets pump to $100M, then everyone sells (late buyers first)", ctx, ["Peak: " + usd(peak), "After the late buyers sold: " + usd(after), "Solvent: " + await ctx.solvent()]);
  }

  /* 2. A whale with 30% protection pumps to $1B, then dumps at once or in 10 parts */
  for (const parts of [1, 10]) {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    const w = signers[whaleA], name = "Whale (30% protected)";
    await pump(ctx, w, name, 1_000_000_000, 3000);
    const peak = await ctx.mcap(), kept = await ctx.market.protectedOf(w.address), coins = await ctx.held(w), steps = [];
    for (let k = 0; k < parts; k++) { await ctx.sell(w, name, k === parts - 1 ? await ctx.held(w) : coins / BigInt(parts)); steps.push(usd(await ctx.mcap())); }
    await crowdOut(ctx);
    report("2. Whale 30% pumps to $1B, sells " + (parts === 1 ? "all at once" : "in 10 equal parts"), ctx, [
      "Whale coins: " + mil(coins) + ", kept in its name: " + usd(kept), "Peak: " + usd(peak), "Market cap after each sale: " + steps.join(" → "), "Solvent: " + await ctx.solvent()]);
  }

  /* 3. Whale A to $1B; whale B chases to $2B; whale A dumps first, then B */
  {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    const a = signers[whaleA], b = signers[whaleB];
    await pump(ctx, a, "First whale (30%)", 1_000_000_000, 3000);
    await pump(ctx, b, "Second whale chases to $2B (30%)", 2_000_000_000, 3000);
    const peak = await ctx.mcap();
    await ctx.sell(a, "First whale (30%)", await ctx.held(a)); const after = await ctx.mcap();
    await ctx.sell(b, "Second whale chases to $2B (30%)", await ctx.held(b));
    await crowdOut(ctx);
    report("3. Whale to $1B, a second whale chases to $2B, the first dumps first", ctx, ["Peak: " + usd(peak), "After the first whale dumped: " + usd(after), "Solvent: " + await ctx.solvent()]);
  }

  /* 4. Ordinary wallets to $100M, a 50% protected whale buys up to $1B, the crowd sells first */
  {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    let left = ctx.curveFor(100_000_000), i = 0;
    while (left > 0n) { const c = left > 25n * M ? 25n * M : left; await ctx.buy(signers[late + i++], "Late crowd (no protection)", c, 0); left -= c; }
    const w = signers[whaleB];
    await pump(ctx, w, "Whale buys $100M → $1B (50%)", 1_000_000_000, 5000);
    const peak = await ctx.mcap();
    for (let k = 0; k < i; k++) await ctx.sell(signers[late + k], "Late crowd (no protection)", await ctx.held(signers[late + k]));
    await crowdOut(ctx);
    const before = await ctx.mcap();
    await ctx.sell(w, "Whale buys $100M → $1B (50%)", await ctx.held(w));
    report("4. Crowd to $100M, a 50% protected whale buys up to $1B, everyone else sells first", ctx, ["Peak: " + usd(peak), "Market cap when the whale finally sells: " + usd(before), "Solvent: " + await ctx.solvent()]);
  }

  /* 5. To the top (~$112B) and a full dump */
  {
    const ctx = await freshCoin(); await crowdSale(ctx, crowd);
    const w = signers[whaleA];
    await ctx.buy(w, "Whale to the top (50%)", 197n * M, 5000);
    const peak = await ctx.mcap();
    await ctx.sell(w, "Whale to the top (50%)", await ctx.held(w));
    await crowdOut(ctx);
    report("5. Whale to the top of the curve, then a full dump", ctx, ["Peak: " + usd(peak), "Solvent: " + await ctx.solvent()]);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
