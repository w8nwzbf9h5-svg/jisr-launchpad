// Stateful fuzzing: random sequences of buys, sells, fee changes, promotions, fee claims and time jumps,
// with the market's money rules checked after every step. Seeded, so any failure can be replayed
// with FUZZ_SEED=<seed>. FUZZ_RUNS and FUZZ_STEPS make the run longer.
const { expect } = require("chai");
const { ethers } = require("hardhat");

const E18 = 10n ** 18n, M = 1_000_000n * E18, FAR = 2n ** 64n, MAXU = ethers.MaxUint256, U = 10n ** 6n;
const RUNS = Number(process.env.FUZZ_RUNS || 6), STEPS = Number(process.env.FUZZ_STEPS || 60);
const BASE_SEED = Number(process.env.FUZZ_SEED || 20261203);

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

async function setup() {
  const [owner, platform, creator, a, b, c] = await ethers.getSigners();
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * U);
  const rc = await (await factory.connect(creator).createCoin("Fuzz", "FUZ", "")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const coin = await ethers.getContractAt("Coin", ev.args.coin), market = await ethers.getContractAt("CoinMarket", ev.args.market);
  const traders = [a, b, c];
  for (const u of traders) { await stable.mint(u.address, 50_000_000n * U); await stable.connect(u).approve(market.target, MAXU); await coin.connect(u).approve(market.target, MAXU); }
  return { owner, platform, creator, traders, stable, factory, coin, market };
}

async function checkInvariants(ctx, holders, minted) {
  const { stable, market, coin } = ctx;
  const held = await stable.balanceOf(market.target);
  const accounted = (await market.floorReserve()) + (await market.premiumReserve()) + (await market.creatorFees()) + (await market.platformFees()) + (await market.protectedTotal());
  // 1. The market always holds at least what it owes.
  expect(held >= accounted, `cash ${held} < owed ${accounted}`).to.equal(true);
  // 2. The floor reserve always covers every outstanding coin at the floor price.
  expect((await market.floorReserve()) >= (await market.floorLiability()), "floor reserve below floor liability").to.equal(true);
  // 3. Money is conserved: nothing is created or lost between the people and the market.
  let total = held;
  for (const h of holders) total += await stable.balanceOf(h);
  expect(total).to.equal(minted);
  // 4. Coins in people's hands equal the market's outstanding count.
  let coins = 0n;
  for (const h of holders) coins += await coin.balanceOf(h);
  expect(coins).to.equal(await market.outstanding());
  // 5. The floor price never falls.
  const fp = await market.floorPrice();
  expect(fp >= ctx.lastFloor, "floor price fell").to.equal(true);
  ctx.lastFloor = fp;
}

describe("Fuzzing the market's money rules (random trades, fees and promotions)", function () {
  this.timeout(0);
  for (let run = 0; run < RUNS; run++) {
    const seed = BASE_SEED + run;
    it(`run ${run + 1} (seed ${seed}): ${STEPS} random steps keep every rule`, async function () {
      const r = rng(seed), ctx = await setup();
      const { owner, platform, creator, traders, stable, factory, market, coin } = ctx;
      const holders = [platform.address, creator.address, owner.address, ...traders.map((t) => t.address)];
      const minted = 150_000_000n * U;
      ctx.lastFloor = await market.floorPrice();
      let sells = 0, buys = 0;
      for (let i = 0; i < STEPS; i++) {
        const t = traders[Math.floor(r() * traders.length)], x = r();
        try {
          if (x < 0.45) {
            const coinsOut = BigInt(Math.floor(r() * 120)) * M + BigInt(Math.floor(r() * 1e6)) * E18;
            if (coinsOut > 0n) { await market.connect(t).buy(coinsOut, MAXU, FAR); buys++; }
          } else if (x < 0.8) {
            const bal = await coin.balanceOf(t.address);
            const coinsIn = bal * BigInt(Math.floor(r() * 1001)) / 1000n;
            if (coinsIn > 0n) { await market.connect(t).sell(coinsIn, 0, t.address, FAR); sells++; }
          } else if (x < 0.88) {
            const c = Math.floor(r() * 80), p = Math.floor(r() * 80), q = Math.floor(r() * (201 - c - p));
            await factory.setFees(c, p, q);
          } else if (x < 0.93) {
            const now = BigInt((await ethers.provider.getBlock("latest")).timestamp);
            await factory.setPromotion(Math.floor(r() * 40), Math.floor(r() * 40), Math.floor(r() * 40), now + BigInt(Math.floor(r() * 10 * 86400)));
          } else if (x < 0.96) {
            await market.claimCreatorFees(); await market.sweepPlatformFees();
          } else {
            await ethers.provider.send("evm_increaseTime", [Math.floor(r() * 5 * 86400)]); await ethers.provider.send("evm_mine", []);
          }
        } catch (e) {
          // A refused trade is fine (for example, buying past the end of the curve); a broken rule is not.
          if (!/revert|Insufficient|Exceeds|Nothing|NoCoins|Zero|Sold|Max/i.test(String(e.message))) throw e;
        }
        await checkInvariants(ctx, holders, minted);
      }
      // Everyone sells everything: the market must be able to pay every holder.
      for (const t of traders) { const bal = await coin.balanceOf(t.address); if (bal > 0n) await market.connect(t).sell(bal, 0, t.address, FAR); }
      await checkInvariants(ctx, holders, minted);
      expect(buys + sells).to.be.greaterThan(0);
    });
  }
});
