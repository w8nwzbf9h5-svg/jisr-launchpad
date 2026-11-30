const { expect } = require("chai");
const { ethers } = require("hardhat");

// Plan 3: the curve rises fast for its first 100M coins, to a market cap near $100M, then trades like a
// constant-product pool about $10M deep, up to about $112B.
const E18 = 10n ** 18n, M = 1_000_000n * E18, FAR = 2n ** 64n, MAXU = ethers.MaxUint256, U = 10n ** 6n;

async function setup() {
  const [owner, platform, creator, ...users] = await ethers.getSigners();
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * U);
  const rc = await (await factory.connect(creator).createCoin("Two Phase", "TWO", "")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const coin = await ethers.getContractAt("Coin", ev.args.coin), market = await ethers.getContractAt("CoinMarket", ev.args.market);
  for (const u of users.slice(0, 45)) {
    await stable.mint(u.address, 10_000_000_000n * U);
    await stable.connect(u).approve(market.target, MAXU);
    await coin.connect(u).approve(market.target, MAXU);
  }
  for (let i = 0; i < 40; i++) await market.connect(users[i]).buy(20n * M, MAXU, FAR); // the sale sells out
  return { users, stable, coin, market };
}
const owed = async ({ market }) => (await market.floorReserve()) + (await market.premiumReserve()) + (await market.creatorFees()) + (await market.platformFees()) + (await market.protectedTotal());
const cap = async (market) => (await market.currentPrice()) * 1_000_000_000n * E18 / 10n ** 36n; // dollars, 6 decimals

describe("Plan 3: two-phase curve", function () {
  it("reports its version and reaches about $100M at the end of phase one", async function () {
    const ctx = await setup(), { market, users } = ctx, w = users[40];
    expect(await market.CURVE_VERSION()).to.equal(3n);
    await market.connect(w).buyProtected(100n * M, 3000, MAXU, FAR);
    const c = await cap(market);
    expect(c / U / 1_000_000n).to.be.oneOf([100n, 101n, 102n]); // ~$100.9M, plus the floor lift from the sale's fees
    expect((await ctx.stable.balanceOf(market.target)) >= (await owed(ctx))).to.equal(true);
  });

  it("moves slowly in phase two: $1M of buying moves the price by about 20%, not by multiples", async function () {
    const ctx = await setup(), { market, users } = ctx, w = users[40];
    await market.connect(w).buyProtected(100n * M, 3000, MAXU, FAR);
    const before = await market.currentPrice();
    // about 9.5M coins cost about $1M at the start of phase two
    const q = await market.quoteBuy(9n * M);
    expect(q.total / U < 1_200_000n).to.equal(true);
    await market.connect(users[41]).buy(9n * M, MAXU, FAR);
    const after = await market.currentPrice();
    const r = after * 100n / before; expect(r >= 118n && r <= 124n).to.equal(true); // (100/91)^2 = 1.21
  });

  it("goes past $100B and every coin can still be sold back, with the reserve covering all of it", async function () {
    const ctx = await setup(), { market, users, coin } = ctx, w = users[40];
    await market.connect(w).buyProtected(197n * M, 5000, MAXU, FAR);
    expect(await market.curveOut()).to.equal(197n * M);
    expect(await cap(market) / U / 1_000_000_000n >= 100n).to.equal(true);
    let failed = false; try { await market.connect(users[41]).buy(1n * M, MAXU, FAR); } catch (_) { failed = true; }
    expect(failed).to.equal(true); // the curve is sold out
    expect((await ctx.stable.balanceOf(market.target)) >= (await owed(ctx))).to.equal(true);
    await market.connect(w).sell(await coin.balanceOf(w.address), 0, w.address, FAR);
    for (let i = 0; i < 40; i++) await market.connect(users[i]).sell(await coin.balanceOf(users[i].address), 0, users[i].address, FAR);
    expect(await market.curveOut()).to.equal(0n);
    expect(await market.premiumReserve() <= 10n).to.equal(true); // rounding dust only
    expect((await ctx.stable.balanceOf(market.target)) >= (await owed(ctx))).to.equal(true);
  });

  it("prices a buy across the phase boundary the same as two buys on either side", async function () {
    const ctx = await setup(), { market, users } = ctx;
    await market.connect(users[40]).buyProtected(95n * M, 3000, MAXU, FAR);
    const one = await market.quoteBuy(10n * M);
    const snap = await ethers.provider.send("evm_snapshot", []);
    await market.connect(users[41]).buy(5n * M, MAXU, FAR);
    const a = await market.quoteBuy(5n * M);
    await ethers.provider.send("evm_revert", [snap]);
    const first = await market.quoteBuy(5n * M);
    const diff = one.premiumPart - (first.premiumPart + a.premiumPart);
    expect((diff < 0n ? -diff : diff) <= 2n).to.equal(true);
  });
});
