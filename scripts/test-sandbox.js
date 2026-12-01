/* Tests for the no-wallet simulator (web/sandbox.js), run with: node scripts/test-sandbox.js
   They cover the Ticket proposal: its prices, that it never leaves the reserve short, and what a whale can do
   with it. The simulator's own code is loaded, so what is tested is what the page runs. */
"use strict";
const assert = require("assert");
const path = require("path");
const sim = require(path.join(__dirname, "..", "web", "sandbox.js"));
const { COIN, USD, TICKET_CAP, MAX_WALLET, SALE_SUPPLY } = sim;

// a repeatable stand-in for Math.random, so a failing run can be replayed
function seed(n) { let a = n >>> 0; Math.random = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const usd = (u) => (Number(u) / 1e6).toFixed(2);
// prices round to a millionth of a dollar, so a buy sized by its budget can sit a crumb under a round number
const CRUMB = 100n, near = (a, b, what) => assert((a > b ? a - b : b - a) <= CRUMB, what + ": " + a + " against " + b);
let S;
function fresh(curve) { S = sim.start(); sim.launch("Test", "TST", curve); return S.coins[0]; }

// what must hold after every trade
function check(c, where) {
  const m = c.m, hs = Object.values(c.holders);
  const sum = (k) => hs.reduce((t, h) => t + h[k], 0n);
  assert(sim.cashHeld(m) >= 0n, where + ": the coin holds less than nothing");
  assert(m.floorReserve >= sim.floorOwed(m), where + ": the floor reserve no longer covers every coin at the floor price");
  assert.strictEqual(m.loans, sum("debt"), where + ": unpaid total does not match the tickets");
  assert.strictEqual(m.locked, sum("locked"), where + ": locked total does not match the tickets");
  assert(m.locked <= TICKET_CAP, where + ": more coins in tickets than allowed");
  assert.strictEqual(m.floorOut + m.curveOut, sum("coins") + sum("locked"), where + ": coins outstanding do not match the holders");
  for (const h of hs) assert(h.coins + h.locked <= MAX_WALLET || h.kept > 0n || h === c.holders.big, where + ": a wallet is over the 2.5% limit");
  // every test dollar is accounted for: paid in, less paid out, equals what the coin holds plus the fees it paid on
  assert.strictEqual(sum("paid") - sum("got"), sim.cashHeld(m) + m.creatorFees + m.platformFees, where + ": money appeared or vanished");
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test("inside the sale a $97.50 ticket holds a $1,000 buy", () => {
  const c = fresh(3);
  const q = sim.quoteTicket(c.m, 9500000n * COIN);
  assert.strictEqual(q.pay, 97500000n);
  assert.strictEqual(q.unpaid, 902500000n);
  assert.strictEqual(q.total, 1000n * USD);
  const r = sim.buy(c, "you", 97500000n, 0, true, true);
  assert(r && r.ticket);
  assert(r.coins <= 9500000n * COIN && r.coins > 9499999n * COIN);
  assert.strictEqual(usd(r.q.pay), "97.50");
  assert.strictEqual(usd(r.q.unpaid), "902.50");
  assert.strictEqual(S.cash, 10000n * USD - r.q.pay + r.q.creatorFee);
  check(c, "after the ticket");
});

test("closing at the floor returns nothing and leaves the reserve whole", () => {
  const c = fresh(3);
  sim.buy(c, "a", 97500000n, 0, false, true);
  const t = sim.closeTicket(c, "a", c.holders.a.locked, false);
  near(t.q.out, 0n, "paid out at the floor");
  assert.strictEqual(c.m.loans, 0n);
  assert.strictEqual(c.m.floorOut, 0n);
  check(c, "after the close");
});

test("paying the rest turns ticket coins into ordinary coins", () => {
  const c = fresh(3);
  sim.buy(c, "you", 97500000n, 0, true, true);
  const before = S.cash, r = sim.payRest(c, "you", true);
  assert.strictEqual(usd(r.due), "902.50");
  assert.strictEqual(S.cash, before - r.due);
  assert.strictEqual(c.holders.you.coins, r.coins);
  assert.strictEqual(c.holders.you.locked, 0n);
  check(c, "after paying the rest");
  // from here the holder is exactly a buyer who paid $1,000
  const paid = c.holders.you.paid, reserve = c.m.floorReserve;
  const full = fresh(3); sim.buy(full, "you", 1000n * USD, 0, true);
  near(full.m.floorReserve, reserve, "floor reserve");
  near(full.holders.you.paid, paid, "paid in");
});

test("a ticket makes or loses the same dollars as the full buy of the same coins", () => {
  for (const curve of [1, 3]) for (const target of [0n, 150000n, 400000n, 2000000n, 50000000n]) {
    const res = [true, false].map((ticket) => {
      const c = fresh(curve);
      sim.buy(c, "a", ticket ? 97500000n : 1000n * USD, 0, false, ticket);
      sim.bigBuy(c, 100000n * USD + 1n, 0); // the rest of the sale sells out
      if (target) sim.bigBuy(c, target * USD, 3000);
      const h = c.holders.a;
      if (ticket) sim.closeTicket(c, "a", h.locked, false); else sim.sell(c, "a", h.coins, false);
      check(c, "after the exit");
      return h.got - h.paid;
    });
    const gap = res[0] > res[1] ? res[0] - res[1] : res[1] - res[0], size = res[1] < 0n ? -res[1] : res[1];
    assert(gap <= CRUMB + size / 1000000n, "ticket and full buy differ at $" + target + ": " + res[0] + " against " + res[1]);
  }
});

test("above the threshold the premium is paid in full, so a ticket costs more as the price rises", () => {
  let last = 0n;
  for (const target of [150000n, 200000n, 500000n, 1000000n, 5000000n]) {
    const c = fresh(1);
    sim.bigBuy(c, 100000n * USD + 1n, 0);
    sim.bigBuy(c, target * USD, 3000);
    const coins = sim.coinsForBudget(c.m, 1000n * USD, 0n, 0), q = sim.quoteTicket(c.m, coins);
    assert(q.pay > last && q.pay < q.total, "ticket price out of order at $" + target);
    assert(q.pay >= q.premiumPart + q.creatorFee + q.platformFee + q.communityFee, "a ticket left part of the premium or the fee unpaid");
    last = q.pay;
  }
});

test("a ticket with protection: the same result as the protected full buy, for less money down", () => {
  for (const bps of [3000, 5000, 7000]) for (const target of [200000n, 1000000n]) for (const after of ["falls", "rises"]) {
    const run = (ticket, budget) => {
      const c = fresh(3);
      sim.bigBuy(c, 100000n * USD + 1n, 0);
      sim.bigBuy(c, target * USD, 3000);
      const m = c.m, full = sim.quoteBuy(m, sim.coinsForBudget(m, 1000n * USD, 0n, bps), bps);
      const coins = full.fromFloor + full.fromCurve, t = sim.quoteTicket(m, coins, bps);
      const r = sim.buy(c, "you", ticket ? t.pay : 1000n * USD, bps, false, ticket);
      assert(r && r.q.kept > 0n, "nothing was kept");
      check(c, "after the buy");
      if (after === "falls") sim.bigSell(c); else sim.bigBuy(c, target * 10n * USD, 3000);
      const h = c.holders.you;
      if (ticket) sim.closeTicket(c, "you", h.locked, false); else sim.sell(c, "you", h.coins, false);
      check(c, "after the exit");
      assert.strictEqual(h.kept, 0n);
      return { result: h.got - h.paid, paid: h.paid, kept: r.q.kept, unpaid: r.q.unpaid || 0n };
    };
    const t = run(true), f = run(false), where = bps / 100 + "% at $" + target + ", price " + after;
    const gap = t.result > f.result ? t.result - f.result : f.result - t.result, size = f.result < 0n ? -f.result : f.result;
    assert(gap <= CRUMB + size / 1000000n, "ticket and full buy differ, " + where + ": " + t.result + " against " + f.result);
    near(t.paid + t.unpaid, f.paid, "money down plus the unpaid part, " + where);
    near(t.kept, f.kept, "kept money, " + where);
    assert(t.result >= -(t.paid - t.kept), "a protected ticket lost more than its price less the kept money, " + where);
  }
});

test("inside the sale there is nothing to protect, with a ticket or without", () => {
  const c = fresh(3);
  const r = sim.buy(c, "you", 97500000n, 5000, false, true);
  assert(r && r.ticket && r.q.kept === 0n);
  assert.strictEqual(usd(r.q.unpaid), "902.50");
  check(c, "after the ticket");
});

test("a ticket never loses more than its price, whatever the market does", () => {
  let tried = 0;
  for (let run = 0; run < 40; run++) {
    seed(1000 + run);
    const c = fresh(run % 2 ? 1 : 3);
    sim.crowdBuys(c, Math.floor(Math.random() * 60));
    const r = sim.buy(c, "you", 500n * USD, 0, false, true); // the crowd never trades for "you"
    if (!r) continue;
    tried++;
    sim.crowdTrades(c, 80); sim.crowdBuys(c, Math.floor(Math.random() * 300)); sim.crowdSells(c, Math.random());
    const h = c.holders.you;
    sim.closeTicket(c, "you", h.locked, false);
    assert(h.got >= 0n && h.paid - h.got <= r.q.pay, "a ticket lost more than its price");
    check(c, "run " + run);
  }
  assert(tried >= 20, "too few runs had a ticket left to buy");
});

test("random markets with tickets, protection and a big buyer: nobody is ever left unpaid", () => {
  for (let run = 0; run < 60; run++) {
    seed(run + 1);
    const c = fresh(run % 2 ? 1 : 3);
    for (let step = 0; step < 14; step++) {
      const k = Math.random();
      if (k < 0.3) sim.crowdBuys(c, 40);
      else if (k < 0.6) sim.crowdTrades(c, 60);
      else if (k < 0.7) sim.crowdSells(c, Math.random());
      else if (k < 0.8) sim.bigBuy(c, [100000000n, 1000000000n][Math.floor(Math.random() * 2)] * USD, 3000);
      else if (k < 0.88) sim.bigSell(c);
      else {
        const who = Object.keys(c.holders).find((w) => c.holders[w].locked > 0n && w !== "big");
        if (who) sim.payRest(c, who, false);
      }
      check(c, "run " + run + " step " + step);
    }
    // everyone leaves, tickets last, then first
    sim.bigSell(c);
    const order = Object.keys(c.holders); if (run % 3 === 0) order.reverse();
    for (const who of order) {
      const h = c.holders[who];
      if (h.coins > 0n) assert(sim.sell(c, who, h.coins, false), "a sale was refused");
      if (h.locked > 0n) assert(sim.closeTicket(c, who, h.locked, false), "a ticket could not be closed");
      check(c, "run " + run + " exit of " + who);
    }
    assert.strictEqual(c.m.floorOut + c.m.curveOut, 0n);
    assert.strictEqual(c.m.loans, 0n);
    assert(sim.cashHeld(c.m) >= 0n);
  }
});

test("a whale with many wallets cannot take more than 200M coins in tickets, nor sell out the sale with them", () => {
  const c = fresh(3);
  let paid = 0n, wallets = 0;
  for (let i = 0; i < 40; i++) { const r = sim.buy(c, "whale" + i, 100000n * USD, 0, false, true); if (r) { paid += r.q.pay; wallets++; } }
  assert.strictEqual(c.m.locked, TICKET_CAP);
  assert.strictEqual(wallets, 8); // 8 wallets of 25M coins
  assert(!c.m.graduated && c.m.floorOut < SALE_SUPPLY);
  assert.strictEqual(sim.buy(c, "late", 100n * USD, 0, false, true), null);
  assert(sim.buy(c, "late", 100n * USD, 0, false), "paying in full must still work when tickets are gone");
  check(c, "after the whale");
  // a closed ticket frees room for the next buyer
  sim.closeTicket(c, "whale0", c.holders.whale0.locked, false);
  assert(sim.buy(c, "next", 100n * USD, 0, false, true));
  check(c, "after a ticket came free");
});

test("a whale that holds every ticket and sells first leaves the others their floor", () => {
  seed(7);
  const c = fresh(3);
  for (let i = 0; i < 8; i++) sim.buy(c, "whale" + i, 100000n * USD, 0, false, true);
  sim.crowdBuys(c, 600); // the crowd sells out the sale and climbs the curve
  assert(c.m.graduated);
  const floorAtPeak = c.m.floorPrice;
  for (let i = 0; i < 8; i++) sim.closeTicket(c, "whale" + i, c.holders["whale" + i].locked, false);
  check(c, "after the whale sold");
  assert(c.m.floorPrice >= floorAtPeak, "the floor went down");
  for (const [who, h] of Object.entries(c.holders)) {
    if (h.coins === 0n) continue;
    const owed = h.coins * floorAtPeak / (10n ** 18n) * 95n / 100n, r = sim.sell(c, who, h.coins, false);
    assert(r && r.q.net >= owed - 1n, who + " was paid less than the floor");
  }
  check(c, "after everyone sold");
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); console.log("ok   " + name); } catch (e) { failed++; console.log("FAIL " + name + "\n     " + (e && e.message)); }
}
console.log(failed ? failed + " of " + tests.length + " failed" : "all " + tests.length + " passed");
process.exit(failed ? 1 : 0);
