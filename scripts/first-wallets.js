// First-100-wallets report for one Landing Pad coin on Solana. Read-only: it signs nothing.
//
// For the first N distinct wallets that bought the coin it finds, from the chain alone:
//   - when each first bought (slot), and which bought in the same slot as others (bought together)
//   - who funded each wallet: the first wallet that sent it SOL, and the first that sent it stablecoin
//   - clusters: wallets with the same funder, or funded by another wallet of the first N
//   - coins moved between the first N wallets after buying (gathering coins in one place)
//   - whether a cluster is linked to the coin's creator
//   - the share of the coins bought by each cluster, and a level: low, medium or high, by published thresholds
// A funder that is a known shared source (an exchange, a faucet, the site's own test-SOL helper) links nobody:
// many unrelated people are funded by it. It never decides that someone is an insider; it shows links anyone
// can check on an explorer.
//
//   PROGRAM_ID=... COIN=... [HOOK_PROGRAM_ID=...] [RPC_URL=...] [N=100] node scripts/first-wallets.js > report.json
// or, from another script:  const { report } = require("./first-wallets.js")
const web3 = require("@solana/web3.js");
const J = require("../web/solana/jisr-solana.js");

const SYSTEM = "11111111111111111111111111111111";
/* Thresholds, published on the coin page. */
const LEVELS = {
  high: { share: 10, sameFunder: 5 }, // one linked group bought 10% or more of what the first wallets bought, or 5+ wallets share a funder
  medium: { share: 5, sameFunder: 3 }
};

function throttled(gapMs) {
  let next = 0;
  return async (url, opts) => {
    for (let i = 0; ; i++) {
      const now = Date.now(), at = Math.max(now, next); next = at + gapMs;
      if (at > now) await new Promise((r) => setTimeout(r, at - now));
      const res = await fetch(url, opts);
      if (res.status !== 429 || i >= 40) return res;
      next = Date.now() + Math.min(15000, 1500 * (i + 1));
    }
  };
}

async function report(conn, programId, coin, opts) {
  opts = opts || {};
  const N = opts.n || 100, known = opts.known || {};
  const getTx = (sig) => conn.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0 });
  // oldest first, walking back at most `pages` pages of 1000; `complete` is false when the history is longer
  async function oldest(address, pages) {
    const out = []; let before, complete = true;
    for (let p = 0; ; p++) {
      const page = await conn.getSignaturesForAddress(address, { before, limit: 1000 });
      if (!page.length) break;
      out.push(...page); before = page[page.length - 1].signature;
      if (page.length < 1000) break;
      if (p + 1 >= pages) { complete = false; break; }
    }
    return { sigs: out.reverse(), complete };
  }
  const ixsOf = (tx) => tx.transaction.message.instructions.concat(...(tx.meta.innerInstructions || []).map((x) => x.instructions));
  async function funding(wallet) {
    const { sigs, complete } = await oldest(wallet, 3);
    if (!complete) return { sol: null, token: null, note: "long history: first funding not read" };
    let sol = null, token = null;
    for (const s of sigs.slice(0, 12)) {
      if (sol && token) break;
      const tx = await getTx(s.signature); if (!tx || tx.meta.err) continue;
      for (const ix of ixsOf(tx)) {
        const p = ix.parsed; if (!p || !p.info) continue;
        if (!sol && ix.programId.toBase58() === SYSTEM && p.type === "transfer" && p.info.destination === wallet.toBase58() && p.info.source !== wallet.toBase58())
          sol = { from: p.info.source, lamports: p.info.lamports, slot: tx.slot, signature: s.signature };
        if (!token && (p.type === "transfer" || p.type === "transferChecked" || p.type === "mintTo")) {
          const auth = p.info.authority || p.info.multisigAuthority || p.info.mintAuthority;
          const post = (tx.meta.postTokenBalances || []).find((b) => b.owner === wallet.toBase58());
          if (auth && auth !== wallet.toBase58() && post && post.mint !== coin.toBase58())
            token = { from: auth, kind: p.type === "mintTo" ? "minted to it" : "sent", mint: post.mint, slot: tx.slot, signature: s.signature };
        }
      }
    }
    return { sol, token };
  }

  const market = J.marketAddress(programId, coin);
  const m = await J.getMarket(conn, programId, coin);
  if (!m) throw new Error("no market for this coin");
  const { sigs } = await oldest(market, 20);
  const first = new Map(); let scanned = 0;
  for (const s of sigs) {
    if (first.size >= N) break;
    if (s.err) continue;
    const tx = await getTx(s.signature); scanned++;
    if (!tx || !(tx.meta.logMessages || []).some((l) => /Instruction: Buy/.test(l))) continue;
    const buyer = tx.transaction.message.accountKeys.find((k) => k.signer).pubkey.toBase58();
    if (first.has(buyer)) continue;
    const pre = (tx.meta.preTokenBalances || []).find((b) => b.owner === buyer && b.mint === coin.toBase58());
    const post = (tx.meta.postTokenBalances || []).find((b) => b.owner === buyer && b.mint === coin.toBase58());
    first.set(buyer, { slot: tx.slot, signature: s.signature, coins: BigInt(post ? post.uiTokenAmount.amount : 0) - BigInt(pre ? pre.uiTokenAmount.amount : 0) });
  }
  const wallets = [...first.keys()], set = new Set(wallets);
  const creator = m.creator.toBase58();
  const fund = {};
  for (const w of wallets) fund[w] = await funding(new web3.PublicKey(w));
  const creatorFund = set.has(creator) ? fund[creator] : await funding(m.creator);

  // coins moved between the first wallets: the recent transfers of each wallet's coin account
  const moves = [];
  for (const w of wallets) {
    const acct = J.coinAta(new web3.PublicKey(w), coin);
    const list = await conn.getSignaturesForAddress(acct, { limit: 40 });
    for (const s of list) {
      if (s.err) continue;
      const tx = await getTx(s.signature); if (!tx) continue;
      if ((tx.meta.logMessages || []).some((l) => /Instruction: (Buy|Sell)/.test(l))) continue; // trades with the market
      const pre = tx.meta.preTokenBalances || [], post = tx.meta.postTokenBalances || [];
      const delta = (owner) => {
        const a = pre.find((b) => b.owner === owner && b.mint === coin.toBase58()), b = post.find((x) => x.owner === owner && x.mint === coin.toBase58());
        return BigInt(b ? b.uiTokenAmount.amount : 0) - BigInt(a ? a.uiTokenAmount.amount : 0);
      };
      const outs = wallets.filter((x) => delta(x) < 0n), ins = wallets.filter((x) => delta(x) > 0n);
      for (const from of outs) for (const to of ins) if (from !== to && !moves.some((mv) => mv.signature === s.signature && mv.from === from && mv.to === to))
        moves.push({ from, to, coins: String(-delta(from)), signature: s.signature, slot: tx.slot });
    }
  }

  // linked groups: same funder (unless it is a known shared source), funded by one of the first wallets, or coins moved between them
  const parent = Object.fromEntries(wallets.map((w) => [w, w]));
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const union = (a, b) => { parent[find(a)] = find(b); };
  const byFunder = {}, shared = {};
  for (const w of wallets) {
    const f = fund[w].sol && fund[w].sol.from; if (!f) continue;
    if (known[f]) { (shared[f] = shared[f] || []).push(w); continue; }
    (byFunder[f] = byFunder[f] || []).push(w);
  }
  for (const ws of Object.values(byFunder)) for (const w of ws.slice(1)) union(w, ws[0]);
  for (const w of wallets) { const f = fund[w].sol && fund[w].sol.from; if (f && set.has(f)) union(w, f); }
  for (const mv of moves) union(mv.from, mv.to);
  const groups = {};
  for (const w of wallets) (groups[find(w)] = groups[find(w)] || []).push(w);
  const clusters = Object.values(groups).filter((g) => g.length > 1);

  const totalFirst = wallets.reduce((a, w) => a + first.get(w).coins, 0n);
  const share = (ws) => (totalFirst ? Number(ws.reduce((a, w) => a + first.get(w).coins, 0n) * 10000n / totalFirst) / 100 : 0);
  const creatorFunder = creatorFund.sol && creatorFund.sol.from;
  const linked = (g) => g.includes(creator) || g.some((w) => { const f = fund[w].sol && fund[w].sol.from; return f === creator || (creatorFunder && !known[creatorFunder] && f === creatorFunder); });
  const out = clusters.map((g) => {
    const funders = [...new Set(g.map((w) => fund[w].sol && fund[w].sol.from).filter(Boolean))];
    return { size: g.length, funders, creator_linked: linked(g), share_of_coins_bought_pct: share(g), wallets: g };
  }).sort((a, b) => b.share_of_coins_bought_pct - a.share_of_coins_bought_pct || b.size - a.size);

  // how much of what each group bought it still holds (a group selling together shows here)
  const held = {};
  for (let i = 0; i < wallets.length; i += 100) {
    const infos = await conn.getMultipleAccountsInfo(wallets.slice(i, i + 100).map((w) => J.coinAta(new web3.PublicKey(w), coin)));
    infos.forEach((a, k) => { held[wallets[i + k]] = J.tokenAmount(a); });
  }
  for (const c of out) {
    const bought = c.wallets.reduce((a, w) => a + first.get(w).coins, 0n), still = c.wallets.reduce((a, w) => a + (held[w] || 0n), 0n);
    c.still_holds_pct = bought ? Number((still > bought ? bought : still) * 10000n / bought) / 100 : 0;
  }
  const bySlot = {};
  for (const [w, v] of first) (bySlot[v.slot] = bySlot[v.slot] || []).push(w);
  const together = Object.entries(bySlot).filter(([, ws]) => ws.length > 1).map(([slot, ws]) => ({ slot: +slot, wallets: ws.length }));
  const largest = out[0] || null, maxSameFunder = Math.max(0, ...Object.values(byFunder).map((ws) => ws.length));
  let level = wallets.length ? "low" : "none";
  for (const lv of wallets.length ? ["medium", "high"] : []) {
    const t = LEVELS[lv];
    if ((largest && largest.share_of_coins_bought_pct >= t.share) || maxSameFunder >= t.sameFunder) level = lv;
  }
  const reasons = [];
  if (largest) reasons.push(`the largest linked group of ${largest.size} wallets bought ${largest.share_of_coins_bought_pct}% of what the first ${wallets.length} wallets bought`);
  if (maxSameFunder >= 2) reasons.push(`${maxSameFunder} wallets were funded by the same wallet`);
  const creatorWallets = out.filter((c) => c.creator_linked).flatMap((c) => c.wallets);
  if (set.has(creator) && !creatorWallets.includes(creator)) creatorWallets.push(creator);

  const rep = {
    coin: coin.toBase58(), market: market.toBase58(), creator, generated: new Date().toISOString(),
    first_wallets: wallets.length, market_transactions_scanned: scanned,
    level, thresholds: LEVELS, reasons,
    risk: null,
    summary: {
      wallets_in_linked_groups: out.reduce((a, c) => a + c.size, 0),
      largest_group: largest ? largest.size : 0,
      largest_group_share_pct: largest ? largest.share_of_coins_bought_pct : 0,
      creator_linked_share_pct: share(creatorWallets),
      wallets_bought_in_same_slot: together.reduce((a, t) => a + t.wallets, 0),
      coin_moves_between_first_wallets: moves.length,
      max_same_funder: maxSameFunder,
      funded_by_shared_sources: Object.entries(shared).map(([f, ws]) => ({ source: known[f], address: f, wallets: ws.length }))
    },
    clusters: out, moves, same_slot: together,
    wallets: wallets.map((w, i) => ({ rank: i + 1, wallet: w, first_buy_slot: first.get(w).slot, first_buy: first.get(w).signature, coins_first_buy: String(first.get(w).coins), sol_funded_by: fund[w].sol, stable_funded_by: fund[w].token, note: fund[w].note })),
    limits: "Funding is the first incoming SOL and token transfer in a wallet's oldest transactions. A shared funder can be an exchange or a faucet; known shared sources are listed and link nobody. Wallets funded through several hops, from an exchange, or by a private agreement are not linked. Nothing here proves intent."
  };
  rep.risk = require("../web/solana/risk.js").score(rep);
  return rep;
}

module.exports = { report, LEVELS, throttled };

if (require.main === module) {
  const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
  const conn = new web3.Connection(RPC, { commitment: "confirmed", disableRetryOnRateLimit: true, fetch: throttled(+(process.env.GAP_MS || 220)) });
  J.setHookProgram(process.env.HOOK_PROGRAM_ID || null);
  const known = process.env.KNOWN ? JSON.parse(process.env.KNOWN) : {};
  report(conn, new web3.PublicKey(process.env.PROGRAM_ID), new web3.PublicKey(process.env.COIN), { n: +(process.env.N || 100), known })
    .then((r) => { r.rpc = RPC.replace(/api-key=[^&]+/, "api-key=…"); console.log(JSON.stringify(r, null, 1)); })
    .catch((e) => { console.error(e); process.exit(2); });
}
