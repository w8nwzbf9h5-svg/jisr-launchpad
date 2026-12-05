// Drives the real program on a local Solana node through the same client file the web page uses
// (web/solana/jisr-solana.js), and checks every result against the page's own price math.
// Run by .github/workflows/solana.yml. Needs: a local node with the program loaded, and PROGRAM_ID.
const assert = require("assert");
const web3 = require("@solana/web3.js");
const J = require("../../web/solana/jisr-solana.js");
J.setCurveVersion(3); // the program in this repository has the two-phase curve (plan 3)
J.setHookProgram(process.env.HOOK_PROGRAM_ID); // and Token-2022 coins with the transfer check
J.setStamps(true); // and per-wallet stamps (R-20 hold window)
const { Connection, Keypair, PublicKey, Transaction, LAMPORTS_PER_SOL } = web3;

const programId = new PublicKey(process.env.PROGRAM_ID);
const conn = new Connection(process.env.RPC_URL || "http://127.0.0.1:8899", "confirmed");
const U = 1000000n, M = 1000000n * J.COIN; // one test dollar; one million coins
let steps = 0;
const step = (name) => { steps++; console.log("  ok  " + name); };

async function send(ixs, payer, extraSigners) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = payer.publicKey;
  const bh = await conn.getLatestBlockhash();
  tx.recentBlockhash = bh.blockhash;
  tx.sign(payer, ...(extraSigners || []));
  const sig = await conn.sendRawTransaction(tx.serialize());
  const res = await conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error("transaction failed: " + JSON.stringify(res.value.err));
  for (let i = 0; i < 60 && (await conn.getSlot("confirmed")) <= res.context.slot + 10; i++) await new Promise((r) => setTimeout(r, 200)); // R-20: past the 10-slot hold before the next transaction
  return sig;
}
async function fails(promise, what) {
  try { await promise; } catch (e) { return String(e.message || e); }
  throw new Error("expected a failure: " + what);
}
async function fund(kp, sol) {
  const sig = await conn.requestAirdrop(kp.publicKey, sol * LAMPORTS_PER_SOL);
  const bh = await conn.getLatestBlockhash();
  await conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
}
const dollars = (kp, amount) => send(J.testDollarFaucetIxs(kp.publicKey, kp.publicKey, amount), kp, [J.TEST_DOLLAR.faucetKey()]);
const stableMint = J.TEST_DOLLAR.mintKey().publicKey;
// SPL Token Transfer (instruction 3): move `amount` from one token account to another
const transferIx = (from, to, owner, amount) => { const d = new Uint8Array(9); d[0] = 3; new DataView(d.buffer).setBigUint64(1, amount, true);
  return new web3.TransactionInstruction({ programId: J.TOKEN_PROGRAM, keys: [{ pubkey: from, isWritable: true, isSigner: false }, { pubkey: to, isWritable: true, isSigner: false }, { pubkey: owner, isWritable: false, isSigner: true }], data: d }); };
const bal = (kp, coinMint) => J.getBalances(conn, kp.publicKey, stableMint, coinMint);
const market = (coinMint) => J.getMarket(conn, programId, coinMint);
// A market account's money fields, for comparing with what the page's math predicts.
const state = (m) => [m.floorOut, m.curveOut, m.floorReserve, m.premiumReserve, m.creatorFees, m.platformFees, m.floorPrice, m.graduated].map(String);
function afterBuy(m, q) {
  const n = Object.assign({}, m, { floorOut: m.floorOut + q.fromFloor, curveOut: m.curveOut + q.fromCurve, floorReserve: m.floorReserve + q.floorPart + q.communityFee,
    premiumReserve: m.premiumReserve + q.premiumPart, creatorFees: m.creatorFees + q.creatorFee, platformFees: m.platformFees + q.platformFee });
  if (!n.graduated && n.floorOut === J.SALE_SUPPLY) n.graduated = true;
  return raise(n);
}
function afterSell(m, q) {
  return raise(Object.assign({}, m, { floorOut: m.floorOut - q.fromFloor, curveOut: m.curveOut - q.fromCurve, floorReserve: m.floorReserve - q.floorPart + q.communityFee,
    premiumReserve: m.premiumReserve - q.premiumPart, creatorFees: m.creatorFees + q.creatorFee, platformFees: m.platformFees + q.platformFee }));
}
function raise(n) {
  if (!n.graduated) return n;
  const out = n.floorOut + n.curveOut, coins = out > J.SALE_SUPPLY ? out : J.SALE_SUPPLY, price = n.floorReserve * J.PRICE_SCALE / coins;
  if (price > n.floorPrice) n.floorPrice = price;
  return n;
}

(async () => {
  for (let i = 0; ; i++) { try { await conn.getVersion(); break; } catch (e) { if (i > 60) throw new Error("the local Solana node did not start"); await new Promise((r) => setTimeout(r, 1000)); } }
  const admin = Keypair.generate(), platform = Keypair.generate(), creator = Keypair.generate(), alice = Keypair.generate(), bob = Keypair.generate();
  for (const k of [admin, creator, alice, bob]) await fund(k, 50);

  // 1. the test dollar and one-time setup
  assert.equal(await J.getConfig(conn, programId), null, "nothing is set up before initialize");
  const rent = await conn.getMinimumBalanceForRentExemption(82);
  await send(J.createTestDollarIxs(admin.publicKey, rent), admin, [J.TEST_DOLLAR.mintKey()]);
  const mintInfo = J.decodeMint(await conn.getAccountInfo(stableMint));
  assert.deepEqual([mintInfo.decimals, mintInfo.authority.toBase58()], [6, J.TEST_DOLLAR.faucetKey().publicKey.toBase58()]);
  await send([J.initializeIx(programId, admin.publicKey, stableMint, platform.publicKey)], admin);
  let cfg = await J.getConfig(conn, programId);
  assert.deepEqual([cfg.admin.toBase58(), cfg.platformWallet.toBase58(), cfg.stableMint.toBase58(), cfg.coinCount, cfg.salePrice].map(String),
    [admin.publicKey.toBase58(), platform.publicKey.toBase58(), stableMint.toBase58(), 0n, J.PRICE_SCALE / (10000n)].map(String), "config as written; the price is $0.0001 a coin");
  await fails(send([J.initializeIx(programId, alice.publicKey, stableMint, alice.publicKey)], alice), "a second initialize");
  step("setup: test dollar created, program initialized once, config reads back");

  // 2. launch a coin with details
  const details = J.packMeta({ description: "The first coin on the local node.", image: "https://example.org/camel.png", x: "https://x.com/camel", telegram: "https://t.me/camel", website: "https://camel.example" });
  assert(J.byteLength(details) <= J.MAX_URI_BYTES);
  const service = "https://meta.example", site = "https://site.example/solana.html";
  const link = J.metadataUri(service + "/", J.marketAddress(programId, J.coinMintAddress(programId, cfg.coinCount)));
  const creatorSol = await conn.getBalance(creator.publicKey);
  const made = J.createCoinIxs(programId, creator.publicKey, stableMint, cfg.coinCount, "Camel Cash", "HUMP", details, link);
  await send(made.ixs, creator);
  const launchCost = (creatorSol - (await conn.getBalance(creator.publicKey))) / LAMPORTS_PER_SOL;
  console.log("      launching a coin cost the creator " + launchCost.toFixed(4) + " SOL");
  assert(launchCost < 0.04, "the page tells creators a launch costs about 0.03 SOL");
  cfg = await J.getConfig(conn, programId);
  assert.equal(cfg.coinCount, 1n);
  const [listed] = await J.getMarkets(conn, programId, cfg.coinCount, 10);
  assert.deepEqual([listed.name, listed.symbol, listed.uri, listed.creator.toBase58(), listed.coinMint.toBase58(), listed.address.toBase58(), listed.index].map(String),
    ["Camel Cash", "HUMP", details, creator.publicKey.toBase58(), made.coinMint.toBase58(), made.market.toBase58(), 0n].map(String));
  assert.deepEqual(J.unpackMeta(listed.uri), { description: "The first coin on the local node.", image: "https://example.org/camel.png", x: "https://x.com/camel", telegram: "https://t.me/camel", website: "https://camel.example" });
  const coin = made.coinMint;
  const coinMintInfo = J.decodeMint(await conn.getAccountInfo(coin));
  assert.deepEqual([coinMintInfo.decimals, coinMintInfo.supply, coinMintInfo.authority], [6, J.TOTAL_SUPPLY, null], "the whole supply exists and nobody can mint more");
  assert.equal(J.tokenAmount(await conn.getAccountInfo(J.coinAta(made.market, coin))), J.TOTAL_SUPPLY, "every coin starts in the market; the creator has none");
  await fails(send(J.createCoinIxs(programId, creator.publicKey, stableMint, 1n, "Too Long", "LONG", "x".repeat(401), "").ixs, creator), "details over 400 bytes");
  await fails(send(J.createCoinIxs(programId, creator.publicKey, stableMint, 1n, "Long Link", "LINK", "", "https://meta.example/" + "x".repeat(180)).ixs, creator), "a metadata link over 200 bytes");
  if (!J.hookProgram()) await fails(send(J.createCoinIxs(programId, creator.publicKey, stableMint, 1n, "No Meta", "NOMETA", "").ixs, creator), "a launch without the metadata accounts");
  // what wallets and explorers show: written by the real Metaplex program, once, and unchangeable
  assert.equal(link, service + "/" + made.market.toBase58() + ".json");
  const md = await J.getCoinMetadata(conn, coin);
  assert(!md.missing, "the coin has wallet metadata");
  assert.deepEqual([md.name, md.symbol, md.uri, md.mint.toBase58(), md.isMutable, md.sellerFee, md.hasCreators],
    ["Camel Cash", "HUMP", link, coin.toBase58(), false, 0, false], "name, ticker and link as given; it cannot be edited");
  if (!J.hookProgram()) assert.equal(md.updateAuthority.toBase58(), made.market.toBase58(), "only the market, which has no key, is its authority");
  else assert.equal(md.updateAuthority, null, "nobody can edit the metadata");
  // the metadata service answers that link from the chain alone
  const { handle } = await import("../../metadata-service/worker.mjs");
  const svcEnv = { RPC_URL: conn.rpcEndpoint, PROGRAM_ID: programId.toBase58(), SITE_URL: site };
  let res = await handle(new Request(md.uri), svcEnv);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { name: "Camel Cash", symbol: "HUMP", description: "The first coin on the local node.", image: "https://example.org/camel.png", external_url: "https://camel.example",
    extensions: { website: "https://camel.example", twitter: "https://x.com/camel", telegram: "https://t.me/camel", launchpad: site + "#coin/" + coin.toBase58() } });
  res = await handle(new Request(service + "/" + J.configAddress(programId).toBase58()), svcEnv);
  assert.equal(res.status, 404, "an account of the program that is not a market gets no answer");
  res = await handle(new Request(service + "/" + creator.publicKey.toBase58()), svcEnv);
  assert.equal(res.status, 404, "a wallet address gets no answer");
  step("launch: coin created with its details, listed, whole supply in the market; wallet metadata written and unchangeable; the metadata service answers its link");

  // 3. the white paper example: $1,000 buys 9.875M coins; selling them returns $975.16 (1.25% each way)
  await dollars(alice, 5000n * U);
  let m = await market(coin);
  let q = J.quoteBuy(m, 9875000n * J.COIN);
  assert.equal(q.total, 1000n * U);
  await send(J.buyIxs(programId, alice.publicKey, stableMint, coin, 9875000n * J.COIN, q.total), alice);
  let b = await bal(alice, coin);
  assert.deepEqual([b.stable, b.coin], [4000n * U, 9875000n * J.COIN]);
  let predicted = afterBuy(m, q); m = await market(coin);
  assert.deepEqual(state(m), state(predicted), "the market after the buy is what the page's math says");
  await fails(send(J.buyIxs(programId, alice.publicKey, stableMint, coin, M, J.quoteBuy(m, M).total - 1n), alice), "paying less than the price");
  q = J.quoteSell(m, 9875000n * J.COIN);
  assert.equal(q.net, 975156250n);
  await fails(send(J.sellIxs(programId, alice.publicKey, stableMint, coin, 9875000n * J.COIN, q.net + 1n), alice), "asking for more than the sale returns");
  await send(J.sellIxs(programId, alice.publicKey, stableMint, coin, 9875000n * J.COIN, q.net), alice);
  b = await bal(alice, coin);
  assert.deepEqual([b.stable, b.coin], [4000n * U + 975156250n, 0n]);
  predicted = afterSell(m, q); m = await market(coin);
  assert.deepEqual(state(m), state(predicted));
  step("trade: $1,000 buys 9.875M coins and sells back for $975.16, to the cent");

  // 4. fees are paid out only to the creator and the platform wallet, whoever sends the transaction
  const creatorDue = m.creatorFees, platformDue = m.platformFees;
  const gap = platformDue * 3n - creatorDue * 5n; // 0.50% and 0.30% of the same trades, rounded per trade
  assert(creatorDue > 0n && (gap < 0n ? -gap : gap) <= 8n);
  await send(J.claimCreatorFeesIxs(programId, bob.publicKey, stableMint, coin, creator.publicKey), bob);
  await send(J.sweepPlatformFeesIxs(programId, bob.publicKey, stableMint, coin, platform.publicKey), bob);
  assert.equal((await bal(creator)).stable, creatorDue);
  assert.equal((await bal(platform)).stable, platformDue);
  assert.equal((await bal(bob)).stable, 0n, "the sender of the payout gets nothing");
  await fails(send(J.sweepPlatformFeesIxs(programId, bob.publicKey, stableMint, coin, bob.publicKey), bob), "sweeping to a wallet that is not the platform wallet");
  await fails(send(J.claimCreatorFeesIxs(programId, bob.publicKey, stableMint, coin, bob.publicKey), bob), "claiming creator fees to someone else");
  // the admin can change the platform wallet, and nobody else can
  await fails(send([J.setPlatformWalletIx(programId, alice.publicKey, alice.publicKey)], alice), "a stranger changing the platform wallet");
  await send([J.setPlatformWalletIx(programId, admin.publicKey, bob.publicKey)], admin);
  assert.equal((await J.getConfig(conn, programId)).platformWallet.toBase58(), bob.publicKey.toBase58());
  await send([J.setPlatformWalletIx(programId, admin.publicKey, platform.publicKey)], admin);
  // handing the admin role on: the admin names the next one, and only that wallet can accept
  await fails(send([J.proposeAdminIx(programId, alice.publicKey, alice.publicKey)], alice), "a stranger naming the next admin");
  await send([J.proposeAdminIx(programId, admin.publicKey, bob.publicKey)], admin);
  cfg = await J.getConfig(conn, programId);
  assert.deepEqual([cfg.admin.toBase58(), cfg.pendingAdmin.toBase58()], [admin.publicKey.toBase58(), bob.publicKey.toBase58()], "naming the next admin changes nothing until they accept");
  await fails(send([J.acceptAdminIx(programId, alice.publicKey)], alice), "a wallet that was not named accepting the admin role");
  await send([J.acceptAdminIx(programId, bob.publicKey)], bob);
  cfg = await J.getConfig(conn, programId);
  assert.deepEqual([cfg.admin.toBase58(), cfg.pendingAdmin.toBase58()], [bob.publicKey.toBase58(), web3.PublicKey.default.toBase58()]);
  await fails(send([J.setPlatformWalletIx(programId, admin.publicKey, admin.publicKey)], admin), "the old admin changing the platform wallet");
  await send([J.proposeAdminIx(programId, bob.publicKey, admin.publicKey)], bob);
  await send([J.acceptAdminIx(programId, admin.publicKey)], admin);
  step("fees: paid to the creator and the platform wallet only; the admin alone changes the platform wallet and hands the role on in two steps");

  // 5. the 2.5% wallet limit
  await dollars(alice, 10000n * U);
  m = await market(coin);
  await send(J.buyIxs(programId, alice.publicKey, stableMint, coin, J.MAX_WALLET, J.quoteBuy(m, J.MAX_WALLET).total), alice);
  m = await market(coin);
  await fails(send(J.buyIxs(programId, alice.publicKey, stableMint, coin, 1n, J.quoteBuy(m, 1n).total), alice), "one coin over the wallet limit");
  assert.equal(J.coinsForBudget(m, 100n * U, J.MAX_WALLET), 0n, "the page offers nothing more to a full wallet");
  step("limit: a wallet holds 25M coins and not one more");

  // 6. sell out the sale, graduate, and trade on the curve; every step must match the page's math
  const crowd = [];
  for (let i = 0; i < 31; i++) crowd.push(Keypair.generate());
  for (let i = 0; i < crowd.length; i += 8) await Promise.all(crowd.slice(i, i + 8).map(async (k) => { await fund(k, 2); await dollars(k, 60000n * U); }));
  for (const k of crowd) {
    m = await market(coin);
    q = J.quoteBuy(m, J.MAX_WALLET);
    await send(J.buyIxs(programId, k.publicKey, stableMint, coin, J.MAX_WALLET, q.total), k);
    predicted = afterBuy(m, q);
  }
  m = await market(coin);
  assert.deepEqual(state(m), state(predicted));
  assert.equal(m.graduated, true, "32 full wallets is the whole sale");
  assert(m.floorPrice > m.salePrice, "the floor rose at graduation");
  assert.equal(J.currentPrice(m), m.floorPrice);
  await fund(bob, 2); await dollars(bob, 500000n * U);
  let seed = 12345;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return BigInt(seed) % BigInt(n); };
  const traders = [bob].concat(crowd.slice(0, 6));
  for (let i = 0; i < 40; i++) {
    const who = traders[Number(rnd(traders.length))];
    m = await market(coin);
    const held = (await bal(who, coin)).coin, before = (await bal(who, coin)).stable;
    if (rnd(2) === 0n && held < J.MAX_WALLET) {
      const want = 1n + rnd((J.MAX_WALLET - held) / 2n + 1n);
      q = J.quoteBuy(m, want);
      if (q.total > before) continue;
      await send(J.buyIxs(programId, who.publicKey, stableMint, coin, want, q.total), who);
      assert.equal(before - (await bal(who, coin)).stable, q.total, "a buy costs exactly the quoted amount");
      predicted = afterBuy(m, q);
    } else if (held > 0n) {
      const give = 1n + rnd(held);
      q = J.quoteSell(m, give);
      await send(J.sellIxs(programId, who.publicKey, stableMint, coin, give, q.net), who);
      assert.equal((await bal(who, coin)).stable - before, q.net, "a sale pays exactly the quoted amount");
      predicted = afterSell(m, q);
    } else continue;
    m = await market(coin);
    assert.deepEqual(state(m), state(predicted), "market state after random trade " + i);
    const vault = J.tokenAmount(await conn.getAccountInfo(J.ata(m.address, stableMint)));
    assert(vault >= m.floorReserve + m.premiumReserve + m.creatorFees + m.platformFees, "the vault holds everything the market owes");
    assert(m.floorReserve * J.PRICE_SCALE >= (m.floorOut + m.curveOut) * m.floorPrice, "the floor reserve covers every coin outside the market");
  }
  assert(m.curveOut > 0n || m.floorOut < J.SALE_SUPPLY, "the random trading moved the market");
  step("curve: sale sold out, graduated, and 40 random trades each matched the page's math exactly");

  // 7. a second coin: listing order and independent markets
  cfg = await J.getConfig(conn, programId);
  // a coin launched with no wallet metadata: the Metaplex program is not called, and the coin is a normal coin
  const bare = J.createCoinIxs(programId, alice.publicKey, stableMint, cfg.coinCount, "Bare Coin", "BARE", "", null);
  await send(bare.ixs, alice);
  assert((await J.getCoinMetadata(conn, bare.coinMint)).missing, "no metadata was written");
  assert.deepEqual([J.decodeMint(await conn.getAccountInfo(bare.coinMint)).authority, (await market(bare.coinMint)).symbol], [null, "BARE"]);
  cfg = await J.getConfig(conn, programId);
  const second = J.createCoinIxs(programId, alice.publicKey, stableMint, cfg.coinCount, "Second Coin", "TWO", "", "");
  // a stranger creates the new market's stablecoin account first and puts $3 in it; the launch must still work
  await send(J.testDollarFaucetIxs(bob.publicKey, second.market, 3n * U), bob, [J.TEST_DOLLAR.faucetKey()]);
  await send(second.ixs, alice);
  assert.equal(J.tokenAmount(await conn.getAccountInfo(J.ata(second.market, stableMint))), 3n * U);
  await send([J.reinforceIx(programId, stableMint, second.coinMint)], bob);
  assert.equal((await market(second.coinMint)).floorReserve, 3n * U, "money sent to a market outside a trade can only become floor reserve");
  const list = await J.getMarkets(conn, programId, 3n, 10);
  assert.deepEqual(list.map((x) => x.symbol), ["TWO", "BARE", "HUMP"], "newest first");
  assert.deepEqual(state(list[0]).slice(0, 6), ["0", "0", "3000000", "0", "0", "0"]);
  const md2 = await J.getCoinMetadata(conn, second.coinMint);
  assert.deepEqual([md2.name, md2.symbol, md2.uri, md2.isMutable], ["Second Coin", "TWO", "", false], "a coin with no metadata service still has its name and ticker for wallets");
  step("listing: a second coin appears first; an account made for it in advance cannot block its launch");

  // 8. plan 2: a protected buy sets money aside in the buyer's name and it comes back with the sale
  const carol = Keypair.generate();
  await fund(carol, 2); await dollars(carol, 20000n * U);
  // first refill the sale, so the next buy is on the curve
  for (m = await market(coin); m.floorOut < J.SALE_SUPPLY; m = await market(coin)) {
    const k = Keypair.generate(), want = J.SALE_SUPPLY - m.floorOut < J.MAX_WALLET ? J.SALE_SUPPLY - m.floorOut : J.MAX_WALLET;
    await fund(k, 1); await dollars(k, 5000n * U);
    await send(J.buyIxs(programId, k.publicKey, stableMint, coin, want, J.quoteBuy(m, want).total), k);
  }
  q = J.quoteBuyProtected(m, 3n * M, 5000);
  assert(q.kept > 0n, "a buy on the curve sets money aside");
  await fails(send(J.buyProtectedIxs(programId, carol.publicKey, stableMint, coin, 3n * M, 4000, q.total), carol), "a protection level other than 0/30/50/70%");
  let cash = (await bal(carol, coin)).stable;
  await send(J.buyProtectedIxs(programId, carol.publicKey, stableMint, coin, 3n * M, 5000, q.total), carol);
  assert.equal(cash - (await bal(carol, coin)).stable, q.total, "a protected buy costs exactly the quoted amount");
  assert.equal(await J.getProtection(conn, programId, coin, carol.publicKey), q.kept, "the money set aside is recorded in the buyer's name");
  let after = await market(coin);
  assert.equal(after.protectedTotal, q.kept);
  assert.equal(after.curveOut, m.curveOut + q.fromCurve);
  assert.equal(after.premiumReserve, m.premiumReserve + q.premiumPart, "the set-aside money bought nothing and sits in neither reserve");
  // sell a third: a third of the set-aside money comes back with the sale, with no fee
  m = after; const held = (await bal(carol, coin)).coin, part = held / 3n, back = J.protectionReturn(q.kept, part, held), sq = J.quoteSell(m, part);
  cash = (await bal(carol, coin)).stable;
  await send(J.sellProtectedIxs(programId, carol.publicKey, stableMint, coin, part, sq.net + back), carol);
  assert.equal((await bal(carol, coin)).stable - cash, sq.net + back, "the sale pays the market's share plus the seller's share of the protection");
  // move the rest away, then reclaim what is left
  const left = await J.getProtection(conn, programId, coin, carol.publicKey);
  await send([J.ensureCoinAtaIx(carol.publicKey, bob.publicKey, coin), J.coinTransferIx(programId, coin, carol.publicKey, bob.publicKey, held - part)], carol);
  cash = (await bal(carol, coin)).stable;
  await send(J.reclaimProtectionIxs(programId, carol.publicKey, stableMint, coin), carol);
  assert.equal((await bal(carol, coin)).stable - cash, left, "an empty wallet takes back everything set aside");
  assert.equal((await market(coin)).protectedTotal, 0n);
  // a protected buy is outside the 2.5% wallet limit; a plain buy is not
  m = await market(coin);
  const big = J.MAX_WALLET + M, bq = J.quoteBuyProtected(m, big, 3000);
  await fails(send(J.buyIxs(programId, carol.publicKey, stableMint, coin, big, J.quoteBuy(m, big).total), carol), "a plain buy over the wallet limit");
  await send(J.buyProtectedIxs(programId, carol.publicKey, stableMint, coin, big, 3000, bq.total), carol);
  assert.equal((await bal(carol, coin)).coin, big, "a protected buy passed the 2.5% limit");
  assert.equal(J.coinsForBudget(await market(coin), 10000n * U, big, 3000) > 0n, true, "the page lets a protected buyer keep buying");
  step("protection: a protected buy keeps money in the buyer's name, a sale returns its share, and an empty wallet reclaims the rest");

  // the transfer check: carol holds more than 2.5% (a protected buy); she cannot pass them on to one wallet past the limit
  if (J.hookProgram()) {
    const dave = Keypair.generate(); await fund(dave, 1);
    await send([J.ensureCoinAtaIx(carol.publicKey, dave.publicKey, coin), J.coinTransferIx(programId, coin, carol.publicKey, dave.publicKey, J.MAX_WALLET)], carol);
    assert.equal((await bal(dave, coin)).coin, J.MAX_WALLET, "a transfer up to the limit goes through");
    await fails(send([J.coinTransferIx(programId, coin, carol.publicKey, dave.publicKey, 1n)], carol), "a transfer past the 2.5% limit");
    step("transfer check: wallet-to-wallet transfers stop at 2.5%, enforced by the Token-2022 hook");
  }

  // re-inject: the money set aside in carol's name buys coins at the current price; no stablecoin moves
  {
    m = await market(coin);
    const pa = await J.getProtectionAccount(conn, programId, coin, carol.publicKey), rq = J.quoteBuy(m, M), was = await bal(carol, coin);
    assert(pa.amount >= rq.total, "the set-aside money covers the re-inject");
    const most = J.reinjectCoins(m, rq.total, pa.reinjected);
    assert(most >= M && J.quoteBuy(m, most).total <= rq.total && J.quoteBuy(m, most + 1n).total > rq.total, "the page finds the most coins a set-aside budget buys");
    await fails(send(J.reinjectIxs(programId, carol.publicKey, coin, M, rq.total - 1n), carol), "a re-inject past the buyer's limit");
    await fails(send(J.reinjectIxs(programId, bob.publicKey, coin, M, rq.total), bob), "a re-inject by a wallet with nothing set aside");
    await send(J.reinjectIxs(programId, carol.publicKey, coin, M, rq.total), carol);
    const now = await bal(carol, coin), pb = await J.getProtectionAccount(conn, programId, coin, carol.publicKey), after2 = await market(coin);
    assert.equal(now.coin - was.coin, M, "the re-injected coins arrive");
    assert.equal(now.stable, was.stable, "a re-inject takes nothing from the wallet");
    assert.equal(pa.amount - pb.amount, rq.total, "the set-aside money paid the price and the fee");
    assert.equal(pb.reinjected, M, "the account counts the coins bought by re-inject");
    assert.equal(m.protectedTotal - after2.protectedTotal, rq.total);
    assert.equal(after2.curveOut - m.curveOut, M, "recorded like any other buy");
    step("re-inject: set-aside money buys coins at the current price with the normal fee, and no stablecoin moves");
  }

  // launch rules: the creator's own wallet may buy, but sells and moves nothing in the first 30 days
  if (J.hookProgram()) {
    await dollars(creator, 200000n * U);
    m = await market(coin);
    await send(J.buyIxs(programId, creator.publicKey, stableMint, coin, M, J.quoteBuy(m, M).total), creator);
    const mc = await market(coin);
    assert.equal(mc.creatorBought, M, "the market counts what the creator bought");
    assert(mc.launchedAt > 0n, "the market records when the coin was launched");
    await fails(send(J.sellIxs(programId, creator.publicKey, stableMint, coin, M, 0n), creator), "a creator sale in the first 30 days");
    await fails(send([J.ensureCoinAtaIx(creator.publicKey, bob.publicKey, coin), J.coinTransferIx(programId, coin, creator.publicKey, bob.publicKey, 1n)], creator), "a creator transfer before day 64");
    step("launch rules: the creator's wallet is counted, and cannot sell or move coins in the first 30 days");
  }

  // the fair lane: a buy and a sell in one batch, settled after its window, each claimed by its owner
  if (J.hookProgram()) {
    const chainNow = async () => Number(await conn.getBlockTime(await conn.getSlot("confirmed")));
    const e1 = Keypair.generate(), e2 = Keypair.generate();
    for (const k of [e1, e2]) { await fund(k, 5); await dollars(k, 100000n * U); }
    m = await market(coin);
    await send(J.buyIxs(programId, e2.publicKey, stableMint, coin, 3n * M, J.quoteBuy(m, 3n * M).total), e2);
    let t = await chainNow();
    if (t % J.LANE_WINDOW > J.LANE_WINDOW - 40) { while ((await chainNow()) % J.LANE_WINDOW > J.LANE_WINDOW - 40) await new Promise((r) => setTimeout(r, 2000)); t = await chainNow(); }
    const id = J.laneBatchNow(t);
    m = await market(coin);
    const deposit = J.quoteBuy(m, 2n * M).total * 2n;
    await send(J.laneOrderBuyIxs(programId, e1.publicKey, stableMint, coin, id, 2n * M, deposit), e1);
    await send(J.laneOrderSellIxs(programId, e2.publicKey, coin, id, M, 0n), e2);
    const mk = J.marketAddress(programId, coin);
    let batch = J.decodeLaneBatch((await conn.getAccountInfo(J.laneBatchAddress(programId, mk, id))).data);
    assert.deepEqual([batch.buys.length, batch.sells.length, batch.settled], [1, 1, false], "the batch holds one buy and one sell");
    await fails(send(J.laneSettleIxs(programId, stableMint, coin, id), e1), "settling before the window closes");
    while ((await chainNow()) < (id + 1) * J.LANE_WINDOW) await new Promise((r) => setTimeout(r, 2000));
    await send(J.laneSettleIxs(programId, stableMint, coin, id), e1);
    batch = J.decodeLaneBatch((await conn.getAccountInfo(J.laneBatchAddress(programId, mk, id))).data);
    assert(batch.settled && batch.filledBuys === 1 && batch.filledSells === 1, "both orders filled");
    const s1 = (await bal(e1, coin)).stable, s2 = (await bal(e2, coin)).stable;
    await send(J.laneClaimIxs(programId, e1.publicKey, stableMint, coin, id, true, 0), e1);
    await send(J.laneClaimIxs(programId, e2.publicKey, stableMint, coin, id, false, 0), e2);
    const cost = (2n * M * batch.buyNum + batch.den - 1n) / batch.den, got = (M * batch.sellNum) / batch.den;
    assert.equal((await bal(e1, coin)).coin, 2n * M, "the buyer has its coins");
    assert.equal((await bal(e1, coin)).stable - s1, deposit - cost, "and the rest of its deposit back");
    assert.equal((await bal(e2, coin)).stable - s2, got, "the seller has the batch price");
    await fails(send(J.laneClaimIxs(programId, e1.publicKey, stableMint, coin, id, true, 0), e1), "claiming twice");
    step("fair lane: one buy and one sell matched in a batch, the 1M difference bought from the market, each order claimed once at one price");
  }

  console.log("\n  " + steps + " client steps passed against the program " + programId.toBase58());
})().catch((e) => { console.error(e); process.exit(1); });
