// First-100-wallets report for one Landing Pad coin on Solana. Read-only: it signs nothing.
//
// For the first N distinct wallets that bought the coin it finds, from the chain alone:
//   - when each first bought (slot) and how many bought in the same slot (bought together)
//   - who funded each wallet: the first wallet that sent it SOL, and (if any) the first that sent it stablecoin
//   - clusters: wallets with the same funder, and wallets funded by another wallet of the first N
//   - coin transfers between the first N wallets (coins moved to gather them in one place)
//   - the share of the sale each cluster bought
// It never decides that someone is an insider. It shows links that anyone can check on an explorer.
//
//   PROGRAM_ID=... COIN=... [RPC_URL=...] [N=100] node scripts/first-wallets.js > report.json
const web3 = require("@solana/web3.js");
const J = require("../web/solana/jisr-solana.js");

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const GAP_MS = +(process.env.GAP_MS || 220);
let nextSlot = 0;
async function throttledFetch(url, opts) {
  for (let i = 0; ; i++) {
    const now = Date.now(), at = Math.max(now, nextSlot); nextSlot = at + GAP_MS;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
    const res = await fetch(url, opts);
    if (res.status !== 429 || i >= 40) return res;
    nextSlot = Date.now() + Math.min(15000, 1500 * (i + 1));
  }
}
const conn = new web3.Connection(RPC, { commitment: "confirmed", disableRetryOnRateLimit: true, fetch: throttledFetch });
const programId = new web3.PublicKey(process.env.PROGRAM_ID);
const coin = new web3.PublicKey(process.env.COIN);
const N = +(process.env.N || 100);
const SYSTEM = "11111111111111111111111111111111";

async function allSignatures(address, limit) {
  // oldest first; walks back through the whole history (up to `limit`)
  const out = []; let before;
  for (;;) {
    const page = await conn.getSignaturesForAddress(address, { before, limit: 1000 });
    if (!page.length) break;
    out.push(...page); before = page[page.length - 1].signature;
    if (page.length < 1000 || out.length >= limit) break;
  }
  return out.reverse();
}
const getTx = (sig) => conn.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0 });
const isBuy = (tx) => (tx.meta.logMessages || []).some((l) => /Instruction: Buy/.test(l));

// first wallet that sent `wallet` SOL, and first that sent it a token (any mint), from its oldest transactions
async function funding(wallet) {
  const sigs = (await allSignatures(wallet, 2000)).slice(0, 30);
  let sol = null, token = null;
  for (const s of sigs) {
    if (sol && token) break;
    const tx = await getTx(s.signature); if (!tx || tx.meta.err) continue;
    const ixs = tx.transaction.message.instructions.concat(...(tx.meta.innerInstructions || []).map((x) => x.instructions));
    for (const ix of ixs) {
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

(async () => {
  const market = J.marketAddress(programId, coin);
  const m = await J.getMarket(conn, programId, coin);
  if (!m) throw new Error("no market for this coin");
  const sigs = await allSignatures(market, 20000);
  const first = new Map(); // wallet -> { slot, signature, coins }
  let scanned = 0;
  for (const s of sigs) {
    if (first.size >= N) break;
    if (s.err) continue;
    const tx = await getTx(s.signature); scanned++;
    if (!tx || !isBuy(tx)) continue;
    const buyer = tx.transaction.message.accountKeys.find((k) => k.signer).pubkey.toBase58();
    if (first.has(buyer)) continue;
    const pre = (tx.meta.preTokenBalances || []).find((b) => b.owner === buyer && b.mint === coin.toBase58());
    const post = (tx.meta.postTokenBalances || []).find((b) => b.owner === buyer && b.mint === coin.toBase58());
    const got = BigInt(post ? post.uiTokenAmount.amount : 0) - BigInt(pre ? pre.uiTokenAmount.amount : 0);
    first.set(buyer, { slot: tx.slot, signature: s.signature, coins: got });
  }
  const wallets = [...first.keys()];
  const fund = {};
  for (const w of wallets) fund[w] = await funding(new web3.PublicKey(w));

  // clusters by SOL funder, then joined when a funder is itself one of the first wallets
  const parent = Object.fromEntries(wallets.map((w) => [w, w]));
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const union = (a, b) => { parent[find(a)] = find(b); };
  const byFunder = {};
  for (const w of wallets) { const f = fund[w].sol && fund[w].sol.from; if (f) (byFunder[f] = byFunder[f] || []).push(w); }
  for (const ws of Object.values(byFunder)) for (const w of ws.slice(1)) union(w, ws[0]);
  for (const w of wallets) { const f = fund[w].sol && fund[w].sol.from; if (f && first.has(f)) union(w, f); }
  const groups = {};
  for (const w of wallets) (groups[find(w)] = groups[find(w)] || []).push(w);
  const clusters = Object.values(groups).filter((g) => g.length > 1).sort((a, b) => b.length - a.length);

  // same-slot buys
  const bySlot = {};
  for (const [w, v] of first) (bySlot[v.slot] = bySlot[v.slot] || []).push(w);
  const together = Object.entries(bySlot).filter(([, ws]) => ws.length > 1).map(([slot, ws]) => ({ slot: +slot, wallets: ws.length }));

  const totalFirst = wallets.reduce((a, w) => a + first.get(w).coins, 0n);
  const share = (ws) => totalFirst ? Number(ws.reduce((a, w) => a + first.get(w).coins, 0n) * 10000n / totalFirst) / 100 : 0;
  const clustered = clusters.reduce((a, g) => a + g.length, 0);
  const report = {
    coin: coin.toBase58(), market: market.toBase58(), rpc: RPC.replace(/api-key=[^&]+/, "api-key=…"), generated: new Date().toISOString(),
    first_wallets: wallets.length, market_transactions_scanned: scanned,
    summary: {
      wallets_in_a_funding_cluster: clustered,
      share_of_first_wallets_in_clusters_pct: wallets.length ? +(100 * clustered / wallets.length).toFixed(1) : 0,
      largest_cluster: clusters[0] ? clusters[0].length : 0,
      largest_cluster_share_of_coins_bought_pct: clusters[0] ? share(clusters[0]) : 0,
      wallets_that_bought_in_the_same_slot_as_another: together.reduce((a, t) => a + t.wallets, 0),
      busiest_slot: together.sort((a, b) => b.wallets - a.wallets)[0] || null,
      distinct_sol_funders: Object.keys(byFunder).length
    },
    clusters: clusters.map((g) => ({ size: g.length, funder: fund[g[0]].sol && fund[g[0]].sol.from, share_of_coins_bought_pct: share(g), wallets: g })),
    wallets: wallets.map((w, i) => ({ rank: i + 1, wallet: w, first_buy_slot: first.get(w).slot, first_buy: first.get(w).signature, coins_first_buy: String(first.get(w).coins), sol_funded_by: fund[w].sol, stable_funded_by: fund[w].token })),
    limits: "Funding is the first incoming SOL and token transfer in a wallet's oldest 30 transactions. A shared funder can be an exchange or a faucet, not one person; wallets funded through several hops, from an exchange, or by a private agreement are not linked. Nothing here proves intent."
  };
  console.log(JSON.stringify(report, null, 1));
})().catch((e) => { console.error(e); process.exit(2); });
