const { expect } = require("chai");
const { ethers } = require("hardhat");

// Pair assets, the fee plan, holders' rewards and fee rights, on both options (Landing Pad and classic curve).
const E18 = 10n ** 18n, M = 1_000_000n * E18, U = 10n ** 6n, FAR = 2n ** 64n;
function gt(a, b) { if (!(a > b)) throw new Error(`expected ${a} > ${b}`); }
function near(a, b, tol) { const d = a > b ? a - b : b - a; if (d > tol) throw new Error(`expected ${a} within ${tol} of ${b}`); }
async function reverts(p, name) { try { await p; } catch (e) { expect(String(e.message)).to.include(name); return; } throw new Error("expected revert: " + name); }
const created = (factory, rc) => rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated").args;

async function base() {
  const [owner, platform, creator, charity, a, b, c, d] = await ethers.getSigners();
  const usd = await (await ethers.getContractFactory("MockOddStable")).deploy("Mock USD", "mUSD", 6);
  const stock = await (await ethers.getContractFactory("MockStable")).deploy("Mock Tesla Stock", "mTSLA", 18);
  for (const u of [a, b, c, d]) { await usd.mint(u.address, 10_000_000n * U); await stock.mint(u.address, 1_000_000n * E18); }
  return { owner, platform, creator, charity, a, b, c, d, usd, stock };
}
async function pad() {
  const x = await base();
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(x.usd.target, ethers.ZeroAddress, x.platform.address, x.owner.address, 100_000n * U);
  const launch = async (pair, plan, who) => {
    const rc = await (await factory.connect(who || x.creator).createCoinWith("Fee Coin", "FEE", "", pair, plan)).wait();
    const ev = created(factory, rc);
    const market = await ethers.getContractAt("CoinMarket", ev.market), coin = await ethers.getContractAt("Coin", ev.coin);
    const token = pair === x.usd.target ? x.usd : x.stock;
    for (const u of [x.a, x.b, x.c, x.d]) { await token.connect(u).approve(market.target, ethers.MaxUint256); await coin.connect(u).approve(market.target, ethers.MaxUint256); }
    return { market, coin, token };
  };
  return { ...x, factory, launch };
}
async function classic() {
  const x = await base();
  const factory = await (await ethers.getContractFactory("ClassicFactory")).deploy(x.usd.target, x.platform.address, 4500n * U, x.owner.address);
  const launch = async (pair, plan, who) => {
    const rc = await (await factory.connect(who || x.creator).createCoinWith("Fee Cat", "FCAT", "", pair, plan)).wait();
    const ev = created(factory, rc);
    const market = await ethers.getContractAt("ClassicMarket", ev.market), coin = await ethers.getContractAt("ClassicCoin", ev.coin);
    const token = pair === x.usd.target ? x.usd : x.stock;
    for (const u of [x.a, x.b, x.c, x.d]) { await token.connect(u).approve(market.target, ethers.MaxUint256); await coin.connect(u).approve(market.target, ethers.MaxUint256); }
    return { market, coin, token };
  };
  return { ...x, factory, launch };
}
const mine = (x) => [[x.creator.address], [10000], 0];

describe("Pair assets", function () {
  it("Landing Pad: the owner lists a stock token, a creator launches a coin paired with it, priced and paid in it", async function () {
    const x = await pad();
    await reverts(x.factory.connect(x.creator).createCoinWith("No", "NO", "", x.stock.target, mine(x)), "BadPair"); // not listed yet
    await reverts(x.factory.connect(x.a).addPair(x.stock.target, 400n * E18), "OwnableUnauthorizedAccount");
    await x.factory.connect(x.owner).addPair(x.stock.target, 400n * E18); // the whole supply is worth 400 shares at the sale price
    await reverts(x.factory.connect(x.owner).addPair(x.stock.target, 400n * E18), "BadPair");
    expect(await x.factory.pairCount()).to.equal(2n);
    const { market, coin, token } = await x.launch(x.stock.target, mine(x));
    expect(await market.stable()).to.equal(x.stock.target);
    expect(await x.factory.coinCountOf(x.stock.target)).to.equal(1n);
    expect(await x.factory.coinCountOf(x.usd.target)).to.equal(0n);
    const before = await token.balanceOf(x.a.address);
    await market.connect(x.a).buy(10n * M, ethers.MaxUint256, FAR); // 1% of supply: 4 shares plus the fee
    near(before - (await token.balanceOf(x.a.address)), 4n * E18 * 10000n / 9875n, E18 / 1000n);
    expect(await coin.balanceOf(x.a.address)).to.equal(10n * M);
    gt(await token.balanceOf(x.creator.address), 0n); // the creator is paid in the stock token
    expect(await token.balanceOf(market.target)).to.equal((await market.floorReserve()) + (await market.premiumReserve()) + (await market.creatorFees()) + (await market.platformFees()) + (await market.protectedTotal()));
    // closing the asset stops new launches and nothing else
    await x.factory.connect(x.owner).setPairOpen(x.stock.target, false);
    await reverts(x.factory.connect(x.creator).createCoinWith("No", "NO", "", x.stock.target, mine(x)), "BadPair");
    await market.connect(x.a).sell(5n * M, 0, x.a.address, FAR);
  });

  it("Classic: a coin paired with a stock token trades and pays its fees in it", async function () {
    const x = await classic();
    await x.factory.connect(x.owner).addPair(x.stock.target, 18n * E18); // the curve starts from a virtual 18 shares
    const { market, coin, token } = await x.launch(x.stock.target, mine(x));
    expect(await market.stable()).to.equal(x.stock.target);
    await market.connect(x.a).buy(E18, 0, FAR); // one share
    gt(await coin.balanceOf(x.a.address), 0n);
    expect(await token.balanceOf(x.creator.address)).to.equal(E18 * 30n / 10000n);
    expect(await token.balanceOf(x.platform.address)).to.equal(E18 * 50n / 10000n);
    expect(await token.balanceOf(market.target)).to.equal((await market.realStable()) + (await market.feesHeld()));
    expect(await x.factory.coinCountOf(x.stock.target)).to.equal(1n);
  });

  it("the batch lane of the first asset refuses a market paired with another asset", async function () {
    const x = await pad();
    await x.factory.connect(x.owner).addPair(x.stock.target, 400n * E18);
    const { market } = await x.launch(x.stock.target, mine(x));
    const lane = await ethers.getContractAt("BatchLane", await x.factory.batchLane());
    await x.usd.connect(x.a).approve(lane.target, ethers.MaxUint256);
    await reverts(lane.connect(x.a).orderBuy(market.target, M, 1000n * U), "UnknownMarket");
    expect(await market.lane()).to.equal(ethers.ZeroAddress);
  });
});

for (const [name, setup, pay] of [["Landing Pad", pad, "claimCreatorFees"], ["Classic curve", classic, "payFees"]]) {
  describe("Fee plan and holders' rewards: " + name, function () {
    const held = async (x, market) => name === "Landing Pad" ? await market.creatorFees() : await market.feesHeld();
    const buy = (market, who, usd) => name === "Landing Pad" ? market.connect(who).buy(usd * 10n ** 7n * E18 / 1000n, ethers.MaxUint256, FAR) : market.connect(who).buy(usd * U, 0, FAR);

    it("splits the creator's part between wallets as planned, pays them with every trade, and keeps the books", async function () {
      const x = await setup();
      const { market, token } = await x.launch(x.usd.target, [[x.creator.address, x.charity.address], [6000, 4000], 0]);
      await buy(market, x.a, 1000n);
      const c = await token.balanceOf(x.creator.address), ch = await token.balanceOf(x.charity.address);
      gt(c, 0n);
      near(c * 4000n, ch * 6000n, 10_000n); // 60 / 40
      const s0 = await market.feeSlots(0), s1 = await market.feeSlots(1);
      expect([s0.wallet, s0.share, s0.owed, s0.paid]).to.deep.equal([x.creator.address, 6000n, 0n, c]);
      expect([s1.wallet, s1.share, s1.owed, s1.paid]).to.deep.equal([x.charity.address, 4000n, 0n, ch]);
      expect(await market.feeSlotCount()).to.equal(2n);
      near(await held(x, market), 0n, 2n); // nothing waits but rounding dust
    });

    it("refuses a plan that does not add up, repeats a wallet, or names more than five", async function () {
      const x = await setup();
      await reverts(x.launch(x.usd.target, [[x.creator.address], [9000], 0]), "BadFeePlan");
      await reverts(x.launch(x.usd.target, [[x.creator.address, x.creator.address], [5000, 5000], 0]), "BadFeePlan");
      await reverts(x.launch(x.usd.target, [[x.creator.address, x.charity.address], [10000], 0]), "BadFeePlan");
      const six = [x.creator, x.charity, x.a, x.b, x.c, x.d].map((s) => s.address);
      await reverts(x.launch(x.usd.target, [six, [2000, 2000, 2000, 2000, 1000, 1000], 0]), "BadFeePlan");
      await x.launch(x.usd.target, [[], [], 10000]); // everything to holders is a valid plan
    });

    it("gives the holders' share to those who hold when the fee comes in, in proportion, claimed in the pair asset", async function () {
      const x = await setup();
      const { market, coin, token } = await x.launch(x.usd.target, [[x.creator.address], [5000], 5000]);
      // The trader's own coins share in the holders' part of the fee of their trade (a wallet holding a speck
      // of dust cannot collect the holders' part of somebody else's buy: security review, finding O1).
      await buy(market, x.a, 1000n); // a is the first holder: the holders' part of this fee goes to a's coins
      expect(await market.rewardsParked()).to.equal(0n);
      const first = await market.rewardsOf(x.a.address);
      gt(first, 0n);
      near(first, await market.rewardsEarned(), 5n);
      await buy(market, x.b, 1000n); // a and b share this fee by the coins each holds once b has bought
      const balA = await coin.balanceOf(x.a.address), balB = await coin.balanceOf(x.b.address);
      const gotB = await market.rewardsOf(x.b.address), gotA1 = (await market.rewardsOf(x.a.address)) - first;
      gt(gotB, 0n);
      near(gotA1 * balB, gotB * balA, balA + balB); // the same reward per coin
      await buy(market, x.c, 2000n); // all three share
      const balC = await coin.balanceOf(x.c.address), gotC = await market.rewardsOf(x.c.address), gotB2 = (await market.rewardsOf(x.b.address)) - gotB;
      gt(gotC, 0n);
      near(gotB2 * balC, gotC * balB, balB + balC);
      const forA = await market.rewardsOf(x.a.address), gotA2 = 0n;
      // the creator's own half was paid; the holders' half is held until claimed
      near(await held(x, market), (await market.rewardsEarned()) - (await market.rewardsClaimed()), 5n);
      const before = await token.balanceOf(x.a.address);
      await market.connect(x.a).claimRewards();
      near((await token.balanceOf(x.a.address)) - before, forA + gotA2, 2n);
      expect(await market.rewardsOf(x.a.address)).to.equal(0n);
      expect(await market.rewardPaid(x.a.address)).to.equal((await token.balanceOf(x.a.address)) - before);
      await market.connect(x.a).claimRewards(); // nothing more: no revert, no payment
      if ((await token.balanceOf(market.target)) < (await held(x, market))) throw new Error("the market holds less than the fees it owes");
    });

    it("rewards follow the coins: a transfer keeps what was earned with the sender and what comes next goes to the receiver", async function () {
      const x = await setup();
      const { market, coin } = await x.launch(x.usd.target, [[], [], 10000]);
      await buy(market, x.a, 500n);
      await buy(market, x.b, 500n);
      const earnedA = await market.rewardsOf(x.a.address);
      gt(earnedA, 0n);
      await ethers.provider.send("evm_mine", []);
      await coin.connect(x.a).transfer(x.d.address, await coin.balanceOf(x.a.address)); // a moves every coin to d
      expect(await market.rewardsOf(x.a.address)).to.equal(earnedA);
      expect(await market.rewardsOf(x.d.address)).to.equal(0n);
      await buy(market, x.c, 500n);
      expect(await market.rewardsOf(x.a.address)).to.equal(earnedA); // a holds nothing now
      gt(await market.rewardsOf(x.d.address), 0n);
      // everyone claims and sells: the market never pays out more than it holds
      for (const u of [x.a, x.b, x.d]) await market.connect(u).claimRewards();
      near(await market.rewardsEarned(), (await market.rewardsClaimed()) + (await market.rewardsParked()) + (await market.rewardsOf(x.c.address)), 10n);
    });

    it("a fee wallet can hand over its right, and give part of its share away for good", async function () {
      const x = await setup();
      const { market, token } = await x.launch(x.usd.target, mine(x));
      await reverts(market.connect(x.a).moveFeeRight(0, x.a.address), "NotFeeOwner");
      await reverts(market.connect(x.a).giveFeeShare(0, x.a.address, 100), "NotFeeOwner");
      await market.connect(x.creator).moveFeeRight(0, x.b.address); // the creator sells the fee right to b
      expect((await market.feeSlots(0)).wallet).to.equal(x.b.address);
      const b0 = await token.balanceOf(x.b.address), c0 = await token.balanceOf(x.creator.address);
      await buy(market, x.a, 1000n);
      gt((await token.balanceOf(x.b.address)) - b0, 0n);
      expect(await token.balanceOf(x.creator.address)).to.equal(c0); // the creator earns nothing more
      await reverts(market.connect(x.creator).giveFeeShare(0, x.charity.address, 100), "NotFeeOwner");
      await market.connect(x.b).giveFeeShare(0, x.charity.address, 2500); // b gives a quarter to a charity
      await market.connect(x.b).giveFeeShare(0, ethers.ZeroAddress, 2500); // and a quarter to holders
      expect((await market.feeSlots(0)).share).to.equal(5000n);
      expect((await market.feeSlots(1)).wallet).to.equal(x.charity.address);
      expect(await market.holdersShare()).to.equal(2500n);
      await reverts(market.connect(x.b).giveFeeShare(0, x.charity.address, 5001), "BadFeePlan"); // more than it has
      const ch0 = await token.balanceOf(x.charity.address);
      await buy(market, x.c, 1000n);
      gt((await token.balanceOf(x.charity.address)) - ch0, 0n);
      gt(await market.rewardsOf(x.a.address), 0n);
      // all of it can go: up to 100% to others
      await market.connect(x.b).giveFeeShare(0, ethers.ZeroAddress, 5000);
      expect((await market.feeSlots(0)).share).to.equal(0n);
    });

    it("a wallet that cannot receive never stops a trade: its fee waits, is shown as owed, and is paid later", async function () {
      const x = await setup();
      const { market, token } = await x.launch(x.usd.target, [[x.creator.address, x.charity.address], [5000, 5000], 0]);
      await token.setQuirk(x.charity.address, 1); // the token refuses transfers to this wallet
      await buy(market, x.a, 1000n); // goes through
      const s1 = await market.feeSlots(1);
      gt(s1.owed, 0n); expect(s1.paid).to.equal(0n);
      gt((await market.feeSlots(0)).paid, 0n);
      await reverts(market[pay](), "PayoutFailed");
      await token.setQuirk(x.charity.address, 0);
      await market[pay]();
      const after = await market.feeSlots(1);
      expect(after.owed).to.equal(0n); expect(after.paid).to.equal(s1.owed);
      expect(await token.balanceOf(x.charity.address)).to.equal(s1.owed);
    });
  });
}
