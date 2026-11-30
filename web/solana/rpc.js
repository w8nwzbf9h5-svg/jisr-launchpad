// Reading a coin's history from Solana without tripping the public endpoint's limits.
//
//   const conn = JISR_RPC.connection(web3, rpcUrl, "confirmed", useCache);
//   const quick = JISR_RPC.connection(web3, rpcUrl, "confirmed", useCache, true);   // gives up at once when refused
//
// The public endpoint allows each visitor 100 requests in 10 seconds, and only 40 of one kind. A coin's
// chart needs one request per past trade, so a busy coin goes over. Two things here keep it under:
//
//   pacing   requests for past transactions are held back so that no more than 36 leave in any 10 seconds.
//            A coin with fewer trades than that is not slowed at all.
//   a cache  when useCache is set and the site has one (rpc-cache/worker.mjs, at <site>/rpc/solana/devnet),
//            the reading requests it knows go there first, and past trades are answered from what earlier
//            visitors already read. Whenever it is not there, refuses or fails, the request goes straight
//            to the network, as before.
//
// Sending a transaction never goes through either: only the charts page uses this.
(function () {
  const READS = { getTransaction: 1, getSignaturesForAddress: 1, getAccountInfo: 1, getMultipleAccounts: 1, getTokenLargestAccounts: 1 };
  const CLUSTERS = { "https://api.devnet.solana.com": "devnet", "https://api.mainnet-beta.solana.com": "mainnet" };
  const BATCH = 18;                     // past transactions asked for at a time: two batches fit in the allowance
  const ALLOW = 36, WINDOW = 10500;     // of one kind, in ten seconds (the endpoint's limit is 40)
  const sent = [];                      // when each recent request for a past transaction left
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function pace(n) {
    if (!n) return;
    for (;;) {
      const now = Date.now();
      while (sent.length && now - sent[0] > WINDOW) sent.shift();
      if (sent.length + Math.min(n, ALLOW) <= ALLOW) break;
      await sleep(Math.max(50, sent[0] + WINDOW - now));
    }
    const t = Date.now(); for (let i = 0; i < n; i++) sent.push(t);
  }

  let offUntil = 0;                     // after a failure the cache is left alone for a while
  function reader(cluster, useCache) {
    const address = location.origin + "/rpc/solana/" + cluster;
    return async function (input, init) {
      let items = null;
      try { if (init && typeof init.body === "string") { const b = JSON.parse(init.body); items = Array.isArray(b) ? b : [b]; } } catch (_) { items = null; }
      const direct = async () => { await pace(items ? items.filter((x) => x && x.method === "getTransaction").length : 0); return fetch(input, init); };
      if (!useCache || Date.now() < offUntil || !items || !items.length || items.length > 20 || !items.every((x) => x && READS[x.method])) return direct();
      try {
        const r = await fetch(address, { method: "POST", headers: { "content-type": "application/json" }, body: init.body });
        if (r.ok) return r;
        // 502: the network did not answer the cache, which may pass. Anything else: the cache is not on this host, not set up, or over its allowance.
        offUntil = Date.now() + (r.status === 502 ? 15000 : 10 * 60000);
      } catch (_) { offUntil = Date.now() + 60000; }
      return direct();
    };
  }

  window.JISR_RPC = {
    BATCH,
    connection(web3, rpcUrl, commitment, useCache, noRetry) {
      const cluster = CLUSTERS[String(rpcUrl || "").replace(/\/+$/, "")];
      // noRetry: a refused request fails at once instead of being tried again for up to 15 seconds
      const opts = { commitment: commitment || "confirmed", disableRetryOnRateLimit: !!noRetry };
      // any other address (a local test node, a provider of your own) is used as it is
      if (!cluster) return new web3.Connection(rpcUrl, opts);
      const cache = !!useCache && typeof location !== "undefined" && location.protocol === "https:";
      return new web3.Connection(rpcUrl, Object.assign(opts, { fetch: reader(cluster, cache) }));
    }
  };
})();
