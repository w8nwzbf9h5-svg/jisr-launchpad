const { expect } = require("chai");
const { ethers } = require("hardhat");

// Optional protection (draft proposal): part of a buy above the sale is set aside in the buyer's name
// and comes back, with no fee, when the buyer sells.
const E18 = 10n ** 18n, M = 1_000_000n * E18, FAR = 2n ** 64n, MAXU = ethers.MaxUint256;

async function setup() {
  const [owner, platform, creator, ...users] = await ethers.getSigners();
  const cap = 100000n * 10n ** 6n, unit = cap / 100000n;
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, cap);
  const rc = await (await factory.connect(creator).createCoin("Camel Cash", "HUMP", "ipfs://meta")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const coin = await ethers.getContractAt("Coin", ev.args.coin);
  const market = await ethers.getContractAt("CoinMarket", ev.args.market);
  for (const u of users) {
    await stable.mint(u.address, 1_000_000_000n * unit);
    await stable.connect(u).approve(market.target, MAXU);
    await coin.connect(u).approve(market.target, MAXU);
  }
  for (let i = 0; i < 40; i++) await market.connect(users[i]).buy(20n * M, MAXU, FAR); // the sale sells out
  return { users, stable, coin, market, unit };
}
const held = async ({ stable, market }) => (await market.floorReserve()) + (await market.premiumReserve()) + (await market.creatorFees()) + (await market.platformFees()) + (await market.protectedTotal());

describe("Optional protection (draft)", function () {
  it("sets aside the chosen share without moving the price", async function () {
    const ctx = await setup(), { market, users, unit } = ctx, [a, b] = users.slice(40);
    const coins = 2n * M;
    const plain = await market.quoteBuy(coins);
    const [total, kept] = await market.quoteBuyProtected(coins, 5000);
    const base = plain.floorPart + plain.premiumPart;
    expect(kept).to.equal(base); // 50%: as much set aside as goes into the coins
    expect(total).to.equal((base + kept) * 10000n / 9875n + ((base + kept) * 10000n % 9875n ? 1n : 0n));

    const snap = await ethers.provider.send("evm_snapshot", []);
    await market.connect(b).buy(coins, MAXU, FAR);
    const curvePlain = await market.curveOut(), premiumPlain = await market.premiumReserve();
    await ethers.provider.send("evm_revert", [snap]);
    await market.connect(a).buyProtected(coins, 5000, MAXU, FAR);
    expect(await market.protectedOf(a.address)).to.equal(kept);
    // the set-aside money bought nothing: the curve and its premium reserve end exactly where the same
    // buy without protection leaves them (only the 2% community fee on it adds to the floor reserve)
    expect(await market.curveOut()).to.equal(curvePlain);
    expect(await market.premiumReserve()).to.equal(premiumPlain);
    expect(await ctx.stable.balanceOf(market.target)).to.equal(await held(ctx));
    void b; void unit;
  });

  it("gives the set-aside money back in full on a sale, and the same share on a partial sale", async function () {
    const ctx = await setup(), { market, stable, users } = ctx, a = users[40];
    const coins = 4n * M;
    await market.connect(a).buyProtected(coins, 7000, MAXU, FAR);
    const kept = await market.protectedOf(a.address);
    expect(await market.protectionReturnFor(a.address, coins / 4n)).to.equal(kept / 4n);

    const q = await market.quoteSell(coins / 4n);
    let before = await stable.balanceOf(a.address);
    await market.connect(a).sell(coins / 4n, 0, a.address, FAR);
    expect((await stable.balanceOf(a.address)) - before).to.equal(q.net + kept / 4n);

    const rest = await market.protectedOf(a.address), q2 = await market.quoteSell(coins - coins / 4n);
    before = await stable.balanceOf(a.address);
    await market.connect(a).sell(coins - coins / 4n, 0, a.address, FAR);
    expect((await stable.balanceOf(a.address)) - before).to.equal(q2.net + rest);
    expect(await market.protectedOf(a.address)).to.equal(0n);
    expect(await market.protectedTotal()).to.equal(0n);
    expect(await stable.balanceOf(market.target)).to.equal(await held(ctx));
  });

  it("keeps a late buyer's set-aside money when the price falls to the floor", async function () {
    const ctx = await setup(), { market, stable, users, unit } = ctx;
    const early = users.slice(41, 61), late = users[40];
    for (const u of early) await market.connect(u).buy(5n * M, MAXU, FAR); // push the price up the curve
    const plainCost = (await market.quoteBuy(M)).total;
    const [total] = await market.quoteBuyProtected(M, 5000);
    await market.connect(late).buyProtected(M, 5000, MAXU, FAR);
    for (const u of early) await market.connect(u).sell(5n * M, 0, u.address, FAR); // everyone before them leaves
    const before = await stable.balanceOf(late.address);
    await market.connect(late).sell(M, 0, late.address, FAR);
    const back = (await stable.balanceOf(late.address)) - before;
    // without protection the same 1M coins would fetch only their floor value now: about $95 less fees
    const plainBack = (await market.quoteSell(M)).net;
    gt(back, plainBack * 3n);
    gt(back, total * 45n / 100n);
    gt(plainCost, 0n);
    expect(await stable.balanceOf(market.target)).to.equal(await held(ctx));
    void unit;
  });

  it("accepts only 0%, 30%, 50% or 70%, and sets nothing aside inside the sale", async function () {
    const ctx = await setup(), { market, users } = ctx, a = users[40];
    await reverts(market.connect(a).buyProtected(M, 4000, MAXU, FAR), "BadProtection");
    await reverts(market.connect(a).buyProtected(M, 8000, MAXU, FAR), "BadProtection");
    // a fresh market: still in the sale, so a protected buy sets nothing aside
    const [owner, platform, creator] = await ethers.getSigners();
    const f = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(ctx.stable.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * 10n ** 6n);
    const rc = await (await f.connect(creator).createCoin("Two", "TWO", "ipfs://x")).wait();
    const ev = rc.logs.map((l) => { try { return f.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
    const m2 = await ethers.getContractAt("CoinMarket", ev.args.market);
    await ctx.stable.connect(a).approve(m2.target, MAXU);
    const [total, kept] = await m2.quoteBuyProtected(M, 7000);
    expect(kept).to.equal(0n);
    expect(total).to.equal((await m2.quoteBuy(M)).total);
  });

  it("lets a holder who moved every coin away take the set-aside money back", async function () {
    const ctx = await setup(), { market, stable, coin, users } = ctx, [a, b] = [users[40], users[41]];
    await market.connect(a).buyProtected(M, 3000, MAXU, FAR);
    const kept = await market.protectedOf(a.address);
    await reverts(market.connect(a).reclaimProtection(a.address), "NotOutstanding");
    await coin.connect(a).transfer(b.address, M);
    const before = await stable.balanceOf(a.address);
    await market.connect(a).reclaimProtection(a.address);
    expect((await stable.balanceOf(a.address)) - before).to.equal(kept);
    expect(await market.protectedTotal()).to.equal(0n);
    // the coins themselves now sell like any other coins, with nothing set aside
    expect(await market.protectionReturnFor(b.address, M)).to.equal(0n);
    expect(await stable.balanceOf(market.target)).to.equal(await held(ctx));
  });

  it("never lets reinforce() take the set-aside money into the floor reserve", async function () {
    const ctx = await setup(), { market, users } = ctx, a = users[40];
    await market.connect(a).buyProtected(2n * M, 5000, MAXU, FAR);
    const floor = await market.floorReserve();
    await market.reinforce();
    expect(await market.floorReserve()).to.equal(floor);
  });
  it("lets a protected buyer pass the 2.5% limit, while unprotected coins stay capped", async function () {
    const ctx = await setup(), { market, coin, users, stable } = ctx, [a, b, c] = [users[40], users[41], users[42]];
    // 30M coins in one protected buy: more than the 25M one wallet may otherwise hold
    await market.connect(a).buyProtected(30n * M, 3000, MAXU, FAR);
    expect(await coin.balanceOf(a.address)).to.equal(30n * M);
    expect(await market.uncappedOf(a.address)).to.equal(30n * M);
    // on top of that, unprotected coins up to the usual 25M, and not one more
    await market.connect(a).buy(25n * M, MAXU, FAR);
    await reverts(market.connect(a).buy(M, MAXU, FAR), "WalletLimit");
    // the same 30M without protection is refused
    await reverts(market.connect(b).buy(30n * M, MAXU, FAR), "WalletLimit");
    // a wallet cannot receive more than 25M from another wallet: the exemption does not travel
    await reverts(coin.connect(a).transfer(c.address, 26n * M), "WalletLimit");
    // moving coins away lowers the exemption by the same share, so it cannot be used twice
    await coin.connect(a).transfer(c.address, 11n * M); // a held 55M, moved a fifth
    expect(await market.uncappedOf(a.address)).to.equal(24n * M);
    await reverts(market.connect(a).buy(7n * M, MAXU, FAR), "WalletLimit"); // 44M + 7M > 25M + 24M
    // selling lowers it the same way; selling everything clears it
    await market.connect(a).sell(await coin.balanceOf(a.address), 0, a.address, FAR);
    expect(await market.uncappedOf(a.address)).to.equal(0n);
    expect(await market.protectedOf(a.address)).to.equal(0n);
    await reverts(market.connect(a).moved(a.address, a.address, 1n, 1n, 1n), "OnlyCoin");
    expect(await stable.balanceOf(market.target)).to.equal(await held(ctx));
  });
  it("re-inject: buys with set-aside money at the normal fee, keeps the rest protected, and the books still balance", async function () {
    const ctx = await setup(), { market, users, stable, coin } = ctx, [a, b] = users.slice(40);
    await market.connect(a).buyProtected(2n * M, 5000, MAXU, FAR);
    const kept0 = await market.protectedOf(a.address), coins0 = await coin.balanceOf(a.address), bal0 = await stable.balanceOf(a.address);
    await market.connect(b).buy(3n * M, MAXU, FAR); // the price moves up before the re-inject
    const q = await market.quoteBuy(1n * M), curve0 = await market.curveOut();
    gt(kept0, q.total);
    await market.connect(a).reinject(1n * M, q.total, FAR);
    expect(await market.protectedOf(a.address)).to.equal(kept0 - q.total);       // paid from the set-aside money, fee included
    expect(await stable.balanceOf(a.address)).to.equal(bal0);                    // nothing left the wallet
    expect(await coin.balanceOf(a.address)).to.equal(coins0 + 1n * M);
    expect(await market.curveOut()).to.equal(curve0 + 1n * M);                   // a real buy: it moves the curve
    expect(await market.uncappedOf(a.address)).to.equal(coins0);                 // the new coins are ordinary, capped coins
    expect(await stable.balanceOf(market.target)).to.equal(await held(ctx));     // holds exactly what it owes
    // selling everything returns what is still set aside, with no fee
    const left = await market.protectedOf(a.address), before = await stable.balanceOf(a.address);
    gt(left, 0n);
    await market.connect(a).sell(coins0 + 1n * M, 0, a.address, FAR);
    gt((await stable.balanceOf(a.address)) - before, left);
    expect(await market.protectedOf(a.address)).to.equal(0n);
    expect(await stable.balanceOf(market.target)).to.equal(await held(ctx));
  });

  it("re-inject: refuses more than is set aside, a price above the limit, and a wallet with nothing set aside", async function () {
    const ctx = await setup(), { market, users } = ctx, [a, b] = users.slice(40);
    await market.connect(a).buyProtected(1n * M, 3000, MAXU, FAR);
    const kept = await market.protectedOf(a.address), big = await market.quoteBuy(5n * M);
    gt(big.total, kept);
    await reverts(market.connect(a).reinject(5n * M, MAXU, FAR), "NotEnoughProtected");
    const small = await market.quoteBuy(M / 10n);
    await reverts(market.connect(a).reinject(M / 10n, small.total - 1n, FAR), "Slippage");
    await reverts(market.connect(b).reinject(M / 10n, MAXU, FAR), "NotEnoughProtected");
    await reverts(market.connect(a).reinject(M / 10n, MAXU, 1n), "Expired");
    expect(await market.protectedOf(a.address)).to.equal(kept);
  });

  it("re-inject: the coins it buys count toward the 2.5% wallet limit", async function () {
    const ctx = await setup(), { market, users, stable } = ctx, [a] = users.slice(40);
    await market.connect(a).buyProtected(40n * M, 7000, MAXU, FAR); // 4% of supply, allowed because it is protected
    const q = await market.quoteBuy(26n * M);
    gt(await market.protectedOf(a.address), q.total);
    let refused = false; try { await market.connect(a).reinject(26n * M, MAXU, FAR); } catch (e) { refused = true; }
    expect(refused).to.equal(true);                                               // 2.6% in ordinary coins: over the limit
    await market.connect(a).reinject(24n * M, MAXU, FAR);                         // 2.4%: within it
    expect(await stable.balanceOf(market.target)).to.equal(await held(ctx));
  });
});


function gt(a, b) { if (!(a > b)) throw new Error(`expected ${a} > ${b}`); }
async function reverts(p, name) { try { await p; } catch (e) { expect(String(e.message)).to.include(name); return; } throw new Error("expected revert: " + name); }
