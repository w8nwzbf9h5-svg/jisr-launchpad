/* PoEF batch rules 0.2, exactly as the Solana program applies them (chain/solana/crates/poef-core in the PoEF
   repository): the clearing price and the fill of every order. The rules are public; this file lets the page work
   out the one settlement the program accepts. Integer arithmetic with BigInt, so it matches the program to the lot. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PoEFSolanaRules = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  // orders: [{ buy: bool, lots: BigInt, limit: number, id: Uint8Array(32) }], replaced orders already left out
  const demand = (os, t) => os.reduce((s, o) => (o.buy && o.limit >= t ? s + o.lots : s), 0n);
  const supply = (os, t) => os.reduce((s, o) => (!o.buy && o.limit <= t ? s + o.lots : s), 0n);
  function clearing(os, minTick, maxTick, reference) {
    if (!os.length) return null;
    let best = null;
    const consider = (t) => {
      if (t < minTick || t > maxTick) return;
      const d = demand(os, t), s = supply(os, t), v = d < s ? d : s, imb = (d > s ? d : s) - v, dist = Math.abs(t - reference);
      if (best === null || v > best[0] || (v === best[0] && (imb < best[1] || (imb === best[1] && (dist < best[2] || (dist === best[2] && t < best[3])))))) best = [v, imb, dist, t];
    };
    consider(reference);
    for (const o of os) { consider(Math.max(0, o.limit - 1)); consider(o.limit); consider(o.limit + 1); }
    return best && best[0] > 0n ? { tick: best[3], volume: best[0] } : null;
  }
  const cmpId = (a, b) => { for (let i = 0; i < 32; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  function allocate(os, tick, volume) {
    const fills = os.map(() => 0n);
    for (const buy of [true, false]) {
      const ok = (o) => o.buy === buy && (buy ? o.limit >= tick : o.limit <= tick);
      let remaining = volume; const done = os.map(() => false);
      for (;;) {
        let lim = null;
        os.forEach((o, i) => { if (ok(o) && !done[i]) lim = lim === null ? o.limit : buy ? Math.max(lim, o.limit) : Math.min(lim, o.limit); });
        if (lim === null) break;
        const tier = os.map((o, i) => i).filter((i) => ok(os[i]) && !done[i] && os[i].limit === lim);
        const total = tier.reduce((s, i) => s + os[i].lots, 0n);
        tier.forEach((i) => { done[i] = true; });
        if (remaining >= total) { tier.forEach((i) => { fills[i] = os[i].lots; }); remaining -= total; }
        else if (remaining > 0n) {
          let given = 0n;
          tier.forEach((i) => { const f = (os[i].lots * remaining) / total; fills[i] = f; given += f; });
          const rank = tier.slice().sort((a, b) => { const ra = (os[a].lots * remaining) % total, rb = (os[b].lots * remaining) % total; return rb > ra ? 1 : rb < ra ? -1 : cmpId(os[a].id, os[b].id); });
          for (let k = 0n; k < remaining - given; k++) fills[rank[Number(k)]] += 1n;
          remaining = 0n;
        }
      }
    }
    return fills;
  }
  /* The settlement the program accepts for a batch: slots as read from the batch account (with .replaced), in order. */
  function settlement(slots, minTick, maxTick, reference) {
    const at = [], os = [];
    slots.forEach((s, i) => { if (!s.replaced) { at.push(i); os.push({ buy: s.side === "buy", lots: BigInt(s.lots), limit: s.limit_tick, id: s.idBytes }); } });
    const c = clearing(os, minTick, maxTick, reference) || { tick: 0, volume: 0n };
    const want = c.volume > 0n ? allocate(os, c.tick, c.volume) : os.map(() => 0n);
    const fills = slots.map(() => 0n); at.forEach((i, k) => { fills[i] = want[k]; });
    return { tick: c.tick, volume: c.volume, fills };
  }
  return { clearing, allocate, settlement };
});
