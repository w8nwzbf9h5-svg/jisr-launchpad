// The fair lane: orders collected for two minutes, matched with each other, the difference traded on the
// market, one price per side for the whole batch.
const { expect } = require("chai");
const { ethers } = require("hardhat");

const E18 = 10n ** 18n, M = 1_000_000n * E18, FAR = 2n ** 64n, MAXU = ethers.MaxUint256, U = 10n ** 6n;
async function reverts(p, name) { try { await p; } catch (e) { expect(String(e.message)).to.include(name); return; } throw new Error("expected revert: " + name); }
const mine = () => ethers.provider.send("evm_mine", []);

async function setup() {
  const [owner, platform, creator, ...users] = await ethers.getSigners();
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * U);
  const rc = await (await factory.connect(creator).createCoin("Fair Coin", "FAIR", "")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const coin = await ethers.getContractAt("Coin", ev.args.coin), market = await ethers.getContractAt("CoinMarket", ev.args.market);
  const lane = await ethers.getContractAt("BatchLane", await factory.batchLane());
  for (const u of [creator, ...users.slice(0, 12)]) {
    await stable.mint(u.address, 10_000_000n * U);
    for (const t of [market.target, lane.target]) { await stable.connect(u).approve(t, MAXU); await coin.connect(u).approve(t, MAXU); }
  }
  return { owner, platform, creator, users, stable, factory, coin, market, lane };
}

async function nextWindow(lane) {
  const now = BigInt((await ethers.provider.getBlock("latest")).timestamp);
  const w = await lane.WINDOW();
  await ethers.provider.send("evm_setNextBlockTimestamp", [Number((now / w + 1n) * w)]);
  await mine();
}
async function closeBatch(lane, id) {
  await ethers.provider.send("evm_setNextBlockTimestamp", [Number(await lane.closesAt(id))]);
  await mine();
}

describe("Fair lane (batches)", function () {
  it("matches buys with sells, trades only the difference, and gives one price per side", async function () {
    const { users: [a, b, c, d], stable, coin, market, lane, platform, creator } = await setup();
    for (const u of [c, d]) await market.connect(u).buy(10n * M, MAXU, FAR); // sellers hold coins
    await mine();
    await nextWindow(lane);
    const id = await lane.currentBatch();
    await lane.connect(a).orderBuy(market.target, 8n * M, 5000n * U);
    await lane.connect(b).orderBuy(market.target, 4n * M, 5000n * U);
    await lane.connect(c).orderSell(market.target, 5n * M, 0);
    await lane.connect(d).orderSell(market.target, 3n * M, 0);
    await reverts(lane.settle(market.target, id), "NotClosed");
    const outBefore = await market.outstanding();
    const q = await market.quoteBuy(4n * M); // 12M bought, 8M sold: 4M go to the market
    await closeBatch(lane, id);
    await lane.settle(market.target, id);
    await reverts(lane.settle(market.target, id), "AlreadySettled");
    expect(await market.outstanding()).to.equal(outBefore + 4n * M);
    // every buyer pays the market's all-in price per coin for the 4M
    const paidA = 5000n * U - (await lane.stableOwed(a.address)), paidB = 5000n * U - (await lane.stableOwed(b.address));
    expect(paidA).to.equal((8n * q.total + 3n) / 4n);
    expect(paidB).to.equal(q.total);
    // every seller gets the same price per coin
    const gotC = await lane.stableOwed(c.address), gotD = await lane.stableOwed(d.address);
    expect(gotC * 3n / 5n - gotD <= 1n && gotD - gotC * 3n / 5n <= 1n).to.equal(true);
    // coins are taken from the next block on
    await lane.connect(a).withdrawCoins(coin.target, a.address, 0);
    expect(await coin.balanceOf(a.address)).to.equal(8n * M);
    await lane.connect(c).withdrawStable(c.address);
    // the fee on the 8M matched inside the batch: the platform part owed here, the creator's part booked in the
    // market by the coin's own fee plan (review finding M-2), the reserve part in the market
    expect(await lane.platformOwed() > 0n).to.equal(true);
    expect(await lane.stableOwed(creator.address)).to.equal(0n);
    const slot = await market.feeSlots(0);
    expect(slot.wallet).to.equal(creator.address);
    expect(slot.owed > 0n).to.equal(true);
    const creatorBefore = await stable.balanceOf(creator.address);
    await market.claimCreatorFees();
    expect((await stable.balanceOf(creator.address)) - creatorBefore).to.equal(slot.owed);
    const before = await stable.balanceOf(platform.address);
    await lane.sweepPlatform();
    expect(await stable.balanceOf(platform.address) > before).to.equal(true);
    expect(await market.floorReserve() >= await market.floorLiability()).to.equal(true);
  });

  it("sends the difference to the market when sells are larger", async function () {
    const { users: [a, b, c], coin, market, lane } = await setup();
    for (const u of [b, c]) await market.connect(u).buy(20n * M, MAXU, FAR);
    await mine(); await nextWindow(lane);
    const id = await lane.currentBatch();
    await lane.connect(a).orderBuy(market.target, 2n * M, 5000n * U);
    await lane.connect(b).orderSell(market.target, 10n * M, 1n);
    await lane.connect(c).orderSell(market.target, 6n * M, 1n);
    const out = await market.outstanding();
    await closeBatch(lane, id); await lane.settle(market.target, id);
    expect(await market.outstanding()).to.equal(out - 14n * M);
    const gb = await lane.stableOwed(b.address), gc = await lane.stableOwed(c.address);
    expect(gb * 6n / 10n - gc <= 1n && gc - gb * 6n / 10n <= 1n).to.equal(true);
    await lane.connect(a).withdrawCoins(coin.target, a.address, 0);
    expect(await coin.balanceOf(a.address)).to.equal(2n * M);
  });

  it("trades at the current price when both sides are equal, touching nothing in the market", async function () {
    const { users: [a, b], market, lane } = await setup();
    await market.connect(b).buy(5n * M, MAXU, FAR); await mine(); await nextWindow(lane);
    const id = await lane.currentBatch();
    await lane.connect(a).orderBuy(market.target, 5n * M, 5000n * U);
    await lane.connect(b).orderSell(market.target, 5n * M, 0);
    const out = await market.outstanding(), fr = await market.floorReserve();
    await closeBatch(lane, id); await lane.settle(market.target, id);
    expect(await market.outstanding()).to.equal(out);
    expect(await market.floorReserve() > fr).to.equal(true); // only the reserve part of the fee arrives
  });

  it("leaves out an order whose limit the batch price does not meet, and refunds it in full", async function () {
    const { users: [a, b], coin, market, lane } = await setup();
    await nextWindow(lane);
    const id = await lane.currentBatch();
    await lane.connect(a).orderBuy(market.target, 10n * M, 5000n * U);
    await lane.connect(b).orderBuy(market.target, 10n * M, 1n * U); // far too low
    await closeBatch(lane, id); await lane.settle(market.target, id);
    expect(await lane.stableOwed(b.address)).to.equal(1n * U);
    expect(await lane.coinsOwed(coin.target, b.address)).to.equal(0n);
    expect(await lane.coinsOwed(coin.target, a.address)).to.equal(10n * M);
  });

  it("refuses the coin's creator, unknown markets and tiny orders; a full side keeps the larger orders", async function () {
    const { creator, users, market, lane } = await setup();
    await reverts(lane.connect(creator).orderBuy(market.target, 2n * M, 100n * U), "CreatorNotAllowed");
    await reverts(lane.connect(users[0]).orderBuy(users[1].address, 2n * M, 100n * U), "");
    await reverts(lane.connect(users[0]).orderBuy(market.target, 10n, 100n * U), "TooSmall");
    await nextWindow(lane);
    const id = await lane.currentBatch();
    for (let i = 0; i < 25; i++) await lane.connect(users[i % 12]).orderBuy(market.target, 1n * M, BigInt(100 + i) * U);
    await reverts(lane.connect(users[0]).orderBuy(market.target, 1n * M, 50n * U), "BatchFull");
    await lane.connect(users[1]).orderBuy(market.target, 1n * M, 200n * U); // replaces the 100 USD order
    expect(await lane.stableOwed(users[0].address)).to.equal(100n * U);
    const [buys] = await lane.ordersOf(market.target, id);
    expect(buys.length).to.equal(25);
  });

  it("an empty batch settles to nothing", async function () {
    const { market, lane } = await setup();
    const id = await lane.currentBatch();
    await closeBatch(lane, id);
    await lane.settle(market.target, id);
  });
});
