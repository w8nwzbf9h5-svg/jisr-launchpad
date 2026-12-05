// Regression tests for the findings of the internal security review of December 2026 (two independent
// reviewers). Each test reproduces the attack or the stuck state a reviewer found and shows it no longer works.
const { expect } = require("chai");
const { ethers } = require("hardhat");
const E18 = 10n ** 18n, M = 1_000_000n * E18, U = 10n ** 6n, FAR = 2n ** 64n, MAXU = ethers.MaxUint256;
const created = (factory, rc) => rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated").args;
async function reverts(p, name) { try { await p; } catch (e) { if (name && !String(e.message).includes(name)) throw new Error("expected " + name + ", got " + String(e.message).slice(0, 200)); return; } throw new Error("expected a revert" + (name ? " with " + name : "")); }

async function classic(planOf) {
  const s = await ethers.getSigners();
  const [owner, platform, creator, charity, a, b] = s;
  const usd = await (await ethers.getContractFactory("MockOddStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("ClassicFactory")).deploy(usd.target, platform.address, 4500n * U, owner.address);
  const rc = await (await factory.connect(creator).createCoinWith("Fee Cat", "FCAT", "", usd.target, planOf(s))).wait();
  const ev = created(factory, rc);
  const market = await ethers.getContractAt("ClassicMarket", ev.market), coin = await ethers.getContractAt("ClassicCoin", ev.coin);
  for (const u of [a, b]) { await usd.mint(u.address, 10_000_000n * U); await usd.connect(u).approve(market.target, MAXU); await coin.connect(u).approve(market.target, MAXU); }
  // everything the market holds is the pool, the creator-side fees and the platform's unpaid part
  const balanced = async () => expect(await usd.balanceOf(market.target)).to.equal((await market.realStable()) + (await market.feesHeld()) + (await market.platformOwed()));
  return { s, owner, platform, creator, charity, a, b, usd, factory, market, coin, balanced };
}

async function landingPad(plan) {
  const [owner, platform, creator, charity, a, b, c, d] = await ethers.getSigners();
  const stable = await (await ethers.getContractFactory("MockOddStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * U);
  const rc = await (await factory.connect(creator).createCoinWith("Review Coin", "RVW", "", stable.target, plan({ creator, charity }))).wait();
  const ev = created(factory, rc);
  const coin = await ethers.getContractAt("Coin", ev.coin), market = await ethers.getContractAt("CoinMarket", ev.market);
  const lane = await ethers.getContractAt("BatchLane", await factory.batchLane());
  for (const u of [a, b, c, d]) { await stable.mint(u.address, 10_000_000n * U); for (const t of [market.target, lane.target]) { await stable.connect(u).approve(t, MAXU); await coin.connect(u).approve(t, MAXU); } }
  return { owner, platform, creator, charity, a, b, c, d, stable, factory, coin, market, lane };
}

describe("Security review, December 2026", function () {
  it("H-3: a platform wallet that cannot be paid no longer stops classic trading; its part waits and the wallet can be changed", async function () {
    const x = await classic((s) => [[s[2].address], [10000], 0]);
    await x.market.connect(x.a).buy(1000n * U, 0, FAR);
    expect(await x.market.platformOwed()).to.equal(0n);
    expect(await x.usd.balanceOf(x.platform.address)).to.equal(5n * U); // 0.50% of 1,000
    await x.usd.setQuirk(x.platform.address, 1); // what an issuer's block list does
    const held = await x.coin.balanceOf(x.a.address);
    await x.market.connect(x.a).sell(held / 2n, 0, FAR);
    await x.market.connect(x.a).buy(100n * U, 0, FAR);
    const waiting = await x.market.platformOwed();
    expect(waiting > 0n).to.equal(true);
    await x.balanced();
    expect(await x.usd.balanceOf(x.platform.address)).to.equal(5n * U);
    // only the owner names a new wallet, and anyone can then send what waits
    await reverts(x.factory.connect(x.a).setPlatformWallet(x.b.address), "OwnableUnauthorizedAccount");
    await reverts(x.factory.setPlatformWallet(ethers.ZeroAddress), "ZeroAddress");
    await x.factory.setPlatformWallet(x.s[9].address);
    expect(await x.market.platform()).to.equal(x.s[9].address);
    await x.market.connect(x.b).sweepPlatformFees();
    expect(await x.usd.balanceOf(x.s[9].address)).to.equal(waiting);
    expect(await x.market.platformOwed()).to.equal(0n);
    await x.balanced();
  });

  it("M-1: holders can never claim more than was earned, and an unpaid fee wallet becoming payable cannot stop trading", async function () {
    const x = await classic((s) => [[s[3].address, s[2].address], [5000, 5000], 0]); // charity 50%, creator 50%, holders 0
    const { market, coin, usd, a, charity } = x;
    await usd.setQuirk(charity.address, 1); // the charity wallet cannot receive for now: its part stays owed
    await market.connect(a).buy(1000n * U, 0, FAR);
    for (let i = 0; i < 10; i++) await market.connect(a).buy(334n, 0, FAR); // the creator's part is 1 unit, which rounding sends to holders
    const ACC = 10n ** 30n, rpc0 = await market.rewardPerCoin();
    const B = (ACC - 1n) / rpc0; // balances chosen so each wallet's share so far is just under one unit
    const wallets = x.s.slice(10, 19);
    for (const w of wallets) await coin.connect(a).transfer(w.address, B);
    await market.connect(a).buy(334n, 0, FAR);
    for (const w of wallets) await market.connect(w).claimRewards();
    await market.connect(a).claimRewards();
    const earned = await market.rewardsEarned(), claimed = await market.rewardsClaimed();
    expect(claimed <= earned).to.equal(true);
    await x.balanced();
    // the charity's fee right moves to a wallet that can be paid: trades, and the payout, go through
    await market.connect(charity).moveFeeRight(0, x.s[9].address);
    await market.connect(a).sell(1n * M, 0, FAR);
    await market.connect(a).buy(100n * U, 0, FAR);
    expect((await market.feeSlots(0)).owed).to.equal(0n);
    expect(await usd.balanceOf(x.s[9].address) > 0n).to.equal(true);
    await x.balanced();
  });

  it("M-1: the same on a Landing Pad coin, with many small holders and many fees", async function () {
    const x = await landingPad(({ creator, charity }) => [[charity.address, creator.address], [3333, 3334], 3333]);
    const { market, coin, stable, a, b, c, d } = x;
    const s = await ethers.getSigners();
    await market.connect(a).buy(10n * M, MAXU, FAR);
    await ethers.provider.send("evm_mine", []);
    for (let i = 10; i < 18; i++) await coin.connect(a).transfer(s[i].address, 7n * E18 + BigInt(i) * 1234567n);
    for (let round = 0; round < 6; round++) {
      await market.connect(b).buy(M / 7n, MAXU, FAR);
      await market.connect(c).buy(3n * E18, MAXU, FAR);
      for (let i = 10; i < 18; i++) await market.connect(s[i]).claimRewards();
    }
    for (const u of [a, b, c, d]) await market.connect(u).claimRewards();
    expect((await market.rewardsClaimed()) <= (await market.rewardsEarned())).to.equal(true);
    // the market still holds everything it owes
    const owes = (await market.floorReserve()) + (await market.premiumReserve()) + (await market.creatorFees()) + (await market.platformFees()) + (await market.protectedTotal());
    expect(await stable.balanceOf(market.target) >= owes).to.equal(true);
  });

  it("M-2: the batch lane sends the creator's part of matched trades through the coin's fee plan", async function () {
    const x = await landingPad(() => [[], [], 10000]); // nothing to the creator, everything to holders
    const { market, lane, creator, a, c } = x;
    await market.connect(c).buy(10n * M, MAXU, FAR);
    await ethers.provider.send("evm_mine", []);
    const now = BigInt((await ethers.provider.getBlock("latest")).timestamp), w = await lane.WINDOW();
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number((now / w + 1n) * w)]); await ethers.provider.send("evm_mine", []);
    const id = await lane.currentBatch();
    await lane.connect(a).orderBuy(market.target, 5n * M, 5000n * U);
    await lane.connect(c).orderSell(market.target, 5n * M, 0);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(await lane.closesAt(id))]); await ethers.provider.send("evm_mine", []);
    const earnedBefore = await market.rewardsEarned();
    await lane.settle(market.target, id);
    expect(await lane.stableOwed(creator.address)).to.equal(0n);
    expect((await market.rewardsEarned()) - earnedBefore > 0n).to.equal(true);
  });

  it("M-2: anyone may add to the creator's part; it is split by the plan and must really arrive", async function () {
    const x = await landingPad(({ creator, charity }) => [[charity.address, creator.address], [2500, 2500], 5000]);
    const { market, stable, a, b, charity, creator } = x;
    await market.connect(a).buy(5n * M, MAXU, FAR);
    await reverts(market.connect(b).addCreatorFees(0), "ZeroAmount");
    const before = [await market.creatorFees(), await market.rewardsEarned(), (await market.feeSlots(0)).owed + (await market.feeSlots(0)).paid, (await market.feeSlots(1)).owed + (await market.feeSlots(1)).paid];
    await market.connect(b).addCreatorFees(1000n * U);
    expect((await market.rewardsEarned()) - before[1]).to.equal(500n * U);
    expect((await market.feeSlots(0)).owed + (await market.feeSlots(0)).paid - before[2]).to.equal(250n * U);
    expect((await market.feeSlots(1)).owed + (await market.feeSlots(1)).paid - before[3]).to.equal(250n * U);
    expect((await market.creatorFees()) - before[0]).to.equal(1000n * U);
    await market.claimCreatorFees();
    expect(await stable.balanceOf(charity.address) >= 250n * U).to.equal(true);
    expect(await stable.balanceOf(creator.address) >= 250n * U).to.equal(true);
  });

  it("M-3: a fee wallet that burns its payout gas costs one failed attempt, not one per trade", async function () {
    const x = await classic((s) => [[s[10].address, s[11].address, s[12].address, s[13].address, s[14].address], [2000, 2000, 2000, 2000, 2000], 0]);
    const gas = async (tx) => (await (await tx).wait()).gasUsed;
    const normal = await gas(x.market.connect(x.a).buy(1000n * U, 0, FAR));
    for (let i = 10; i < 15; i++) await x.usd.setQuirk(x.s[i].address, 3);
    const first = await gas(x.market.connect(x.a).buy(1000n * U, 0, FAR));
    expect(first < normal + 5n * 130_000n).to.equal(true); // each failing wallet gets at most its 120,000 gas, once
    const later = await gas(x.market.connect(x.a).buy(1000n * U, 0, FAR));
    expect(later < normal).to.equal(true); // the waiting wallets are not tried again by trades
    const sell = await gas(x.market.connect(x.a).sell(1n * M, 0, FAR));
    expect(sell < 300_000n).to.equal(true);
    for (let i = 0; i < 5; i++) expect((await x.market.feeSlots(i)).waiting).to.equal(true);
    // the wallets can be paid again: anyone asks for the payout, and trades pay them again afterwards
    for (let i = 10; i < 15; i++) await x.usd.setQuirk(x.s[i].address, 0);
    await x.market.payFees();
    for (let i = 0; i < 5; i++) { const s = await x.market.feeSlots(i); expect([s.waiting, s.owed]).to.deep.equal([false, 0n]); }
    const paid = await x.usd.balanceOf(x.s[10].address);
    await x.market.connect(x.a).buy(1000n * U, 0, FAR);
    expect((await x.usd.balanceOf(x.s[10].address)) > paid).to.equal(true);
    await x.balanced();
  });

  it("M-3: handing a waiting fee right to another wallet lets trades pay it again", async function () {
    const x = await classic((s) => [[s[3].address], [10000], 0]);
    await x.usd.setQuirk(x.charity.address, 1);
    await x.market.connect(x.a).buy(1000n * U, 0, FAR);
    expect((await x.market.feeSlots(0)).waiting).to.equal(true);
    await x.market.connect(x.charity).moveFeeRight(0, x.s[9].address);
    expect((await x.market.feeSlots(0)).waiting).to.equal(false);
    await x.market.connect(x.a).buy(1000n * U, 0, FAR);
    expect(await x.usd.balanceOf(x.s[9].address)).to.equal(6n * U); // 0.30% of both buys
  });

  it("L-1: one fee wallet that cannot be paid does not block the payout of the others", async function () {
    const x = await classic((s) => [[s[3].address, s[2].address], [5000, 5000], 0]);
    await x.usd.setQuirk(x.charity.address, 1);
    await x.usd.setQuirk(x.creator.address, 2); // refused once, so something waits for the creator too
    await x.market.connect(x.a).buy(1000n * U, 0, FAR);
    await x.usd.setQuirk(x.creator.address, 0);
    await x.market.payFees();
    expect((await x.market.feeSlots(1)).owed).to.equal(0n);
    expect(await x.usd.balanceOf(x.creator.address)).to.equal(15n * U / 10n);
    expect((await x.market.feeSlots(0)).owed).to.equal(15n * U / 10n);
    // when nothing at all can be paid, the caller is told
    await reverts(x.market.payFees(), "PayoutFailed");
    await x.balanced();
  });

  it("L-2: a pair asset cannot be listed with a virtual reserve the market's arithmetic cannot carry", async function () {
    const [owner, platform, creator, , a] = await ethers.getSigners();
    const usd = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
    const big = await (await ethers.getContractFactory("MockStable")).deploy("Big", "BIG", 18);
    const factory = await (await ethers.getContractFactory("ClassicFactory")).deploy(usd.target, platform.address, 4500n * U, owner.address);
    await reverts(factory.addPair(big.target, 10n ** 38n), "BadStart");
    await reverts((await ethers.getContractFactory("ClassicFactory")).deploy(big.target, platform.address, 10n ** 37n, owner.address), "BadStart");
    // the largest value allowed still trades
    await factory.addPair(big.target, 10n ** 36n);
    const rc = await (await factory.connect(creator).createCoinWith("Big Cat", "BCAT", "", big.target, [[creator.address], [10000], 0])).wait();
    const market = await ethers.getContractAt("ClassicMarket", created(factory, rc).market);
    const coin = await ethers.getContractAt("ClassicCoin", created(factory, rc).coin);
    await big.mint(a.address, 10n ** 40n); await big.connect(a).approve(market.target, MAXU); await coin.connect(a).approve(market.target, MAXU);
    await market.connect(a).buy(10n ** 35n, 0, FAR);
    await market.connect(a).buy(10n ** 38n, 0, FAR); // past graduation
    expect(await market.graduated()).to.equal(true);
    await market.connect(a).sell(await coin.balanceOf(a.address), 0, FAR);
  });

  it("L-4: a holder's rewards can be sent to another address", async function () {
    const x = await classic(() => [[], [], 10000]);
    await x.market.connect(x.a).buy(1000n * U, 0, FAR);
    await x.market.connect(x.b).buy(1000n * U, 0, FAR); // its fee goes to a, who already holds
    const due = await x.market.rewardsOf(x.a.address);
    expect(due > 0n).to.equal(true);
    await x.usd.setQuirk(x.a.address, 1); // the token refuses to pay a
    await reverts(x.market.connect(x.a).claimRewards(), "PayoutFailed");
    await reverts(x.market.connect(x.a).claimRewardsTo(ethers.ZeroAddress), "BadFeePlan");
    await x.market.connect(x.a).claimRewardsTo(x.s[9].address);
    expect(await x.usd.balanceOf(x.s[9].address)).to.equal(due);
    expect(await x.market.rewardsOf(x.a.address)).to.equal(0n);
    // nobody can take somebody else's rewards
    expect(await x.market.connect(x.s[9]).claimRewardsTo.staticCall(x.s[9].address)).to.equal(0n);
    await x.balanced();
  });
  it("O1: a wallet holding a speck of dust cannot collect the holders' part of somebody else's trade", async function () {
    for (const kind of ["classic", "pad"]) {
      let market, coin, bot, whale, U_;
      if (kind === "classic") {
        const x = await classic(() => [[], [], 10000]); // everything to holders
        ({ market, coin } = x); bot = x.a; whale = x.b;
        await market.connect(bot).buy(10n, 0, FAR); // a few coins for a fraction of a cent
        await market.connect(whale).buy(10_000n * U, 0, FAR);
      } else {
        const x = await landingPad(() => [[], [], 10000]);
        ({ market, coin } = x); bot = x.a; whale = x.b;
        await market.connect(bot).buy(2n * E18, MAXU, FAR);
        await market.connect(whale).buy(20n * M, MAXU, FAR);
      }
      expect(await coin.balanceOf(bot.address) >= E18).to.equal(true);
      const earned = await market.rewardsEarned(), toBot = await market.rewardsOf(bot.address), toWhale = await market.rewardsOf(whale.address);
      expect(earned > 1_000_000n).to.equal(true);
      // the buyer's own coins took their share; the bot's share is in proportion to its dust
      expect(toWhale * 1000n > earned * 999n).to.equal(true);
      expect(toBot * 1000n < earned).to.equal(true);
      // and on a sale the seller's coins share too: the dust holder cannot collect the fee of a large exit
      const before = await market.rewardsOf(bot.address), earnedBefore = await market.rewardsEarned();
      if (kind === "classic") await market.connect(whale).sell(await coin.balanceOf(whale.address), 0, FAR);
      else { await ethers.provider.send("evm_mine", []); await market.connect(whale).sell(await coin.balanceOf(whale.address), 0, whale.address, FAR); }
      const fromSale = (await market.rewardsEarned()) - earnedBefore;
      expect(((await market.rewardsOf(bot.address)) - before) * 1000n < fromSale).to.equal(true);
      // buying and selling at once gains nothing: the fee paid is far more than what came back
      expect(await market.rewardsOf(whale.address) < (fromSale + earned) ).to.equal(true);
    }
  });

  it("O2: a classic curve left a few units short of its end no longer refuses every buy", async function () {
    const [owner, platform, creator, a, g] = await ethers.getSigners();
    const tok = await (await ethers.getContractFactory("MockStable")).deploy("Cheap Coin", "CHEAP", 18);
    const V = 450_000_000n * E18, VC = 73_000_000n * E18; // the virtual reserve of a token worth 0.00001 dollars
    const factory = await (await ethers.getContractFactory("ClassicFactory")).deploy(tok.target, platform.address, V, owner.address);
    const ev = created(factory, await (await factory.connect(creator).createCoin("Cat", "CAT", "")).wait());
    const market = await ethers.getContractAt("ClassicMarket", ev.market), coin = await ethers.getContractAt("ClassicCoin", ev.coin);
    for (const u of [a, g]) { await tok.mint(u.address, 100_000_000_000n * E18); await tok.connect(u).approve(market.target, MAXU); await coin.connect(u).approve(market.target, MAXU); }
    const ceilDiv = (x, y) => (x + y - 1n) / y;
    const sqrtCeil = (n) => { if (n < 2n) return n; let x = n, y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n; } return x * x === n ? x : x + 1n; };
    // the buy that leaves the stable side a few units under the end of the curve
    const S = await market.stableSide(), C = await market.coinSide();
    const after = (inp) => { const net = inp - (inp * 125n) / 10000n, k = S * C; const C2 = ceilDiv(k, S + net); const S2 = S + inp - (inp * 30n) / 10000n - (inp * 50n) / 10000n; return { gap: sqrtCeil((S2 * C2 * V) / VC) - S2, S2, C2 }; };
    let lo = 1n, hi = 10n ** 30n;
    while (lo < hi) { const mid = (lo + hi) / 2n; if (after(mid).gap > 3n) lo = mid + 1n; else hi = mid; }
    let amt = lo; for (let i = 0n; i < 50n; i++) { const r = after(lo - i); if (r.gap >= 1n && r.gap <= 5n && r.S2 * VC < V * r.C2) { amt = lo - i; break; } }
    await market.connect(g).buy(amt, 0, FAR);
    expect(await market.graduated()).to.equal(false);
    // the page's quote and the buy agree, and the buy goes through on the pool
    const [quoted] = await market.quoteBuy(1_000_000n * E18);
    expect(quoted > 0n).to.equal(true);
    const before = await coin.balanceOf(a.address);
    await market.connect(a).buy(1_000_000n * E18, quoted, FAR);
    expect((await coin.balanceOf(a.address)) - before).to.equal(quoted);
    expect(await market.graduated()).to.equal(true);
    expect(await tok.balanceOf(market.target)).to.equal((await market.realStable()) + (await market.feesHeld()) + (await market.platformOwed()));
    // and everyone can still leave
    await market.connect(a).sell(await coin.balanceOf(a.address), 0, FAR);
    await market.connect(g).sell(await coin.balanceOf(g.address), 0, FAR);
  });

  it("N1, N2: a market deployed on its own pays a contract wallet; an asked-for platform payout gets all the gas", async function () {
    const s = await ethers.getSigners();
    const [, , creator, , a] = s;
    const usd = await (await ethers.getContractFactory("MockOddStable")).deploy("Mock USD", "mUSD", 6);
    // a contract with no platformWallet() function stands in for a multi-signature wallet
    const safe = await (await ethers.getContractFactory("MockStable")).deploy("Not a factory", "SAFE", 6);
    const market = await (await ethers.getContractFactory("ClassicMarket")).deploy(usd.target, "Solo Cat", "SOLO", creator.address, safe.target, [4500n * U, 125, 30, 50], [[creator.address], [10000], 0]);
    expect(await market.platform()).to.equal(safe.target);
    await usd.mint(a.address, 1_000_000n * U); await usd.connect(a).approve(market.target, MAXU);
    await market.connect(a).buy(1000n * U, 0, FAR);
    expect(await usd.balanceOf(safe.target)).to.equal(5n * U);
    // quirk 3 burns the gas a trade gives the payout, so it waits; the asked-for payout is not capped at that amount
    await usd.setQuirk(safe.target, 3);
    await market.connect(a).buy(1000n * U, 0, FAR);
    expect(await market.platformOwed()).to.equal(5n * U);
    await usd.setQuirk(safe.target, 0);
    await market.sweepPlatformFees();
    expect(await market.platformOwed()).to.equal(0n);
    expect(await usd.balanceOf(safe.target)).to.equal(10n * U);
  });

  it("S1: the bridge helper refuses a coin that is not paired with the stablecoin it bridges", async function () {
    const [owner, platform, creator, , a] = await ethers.getSigners();
    const usd = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
    const stock = await (await ethers.getContractFactory("MockStable")).deploy("Mock Stock", "mTSLA", 18);
    const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(usd.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * U);
    await factory.addPair(stock.target, 400n * E18);
    const ev = created(factory, await (await factory.connect(creator).createCoinWith("Stock Cat", "SCAT", "", stock.target, [[creator.address], [10000], 0])).wait());
    const messenger = await (await ethers.getContractFactory("MockMessenger")).deploy();
    const seller = await (await ethers.getContractFactory("BridgeSeller")).deploy(factory.target, messenger.target);
    await reverts(seller.connect(a).flush(ev.coin), "UnknownCoin");
    await reverts(seller.connect(a).sellAndBridge(ev.coin, 1n * E18, 0, 6, ethers.zeroPadValue(a.address, 32), 0, 2000, false, FAR), "UnknownCoin");
  });
});
