// Reading from Solana through the site's own cache, when there is one.
//
//   const conn = JISR_RPC.connection(web3, rpcUrl, "confirmed");
//
// The public endpoint allows each visitor about 100 requests in 10 seconds, and a coin's chart needs more
// (one per past trade). On landingpad.fun the reading requests the cache knows (rpc-cache/worker.mjs) go
// to  <site>/rpc/solana/devnet  first: past trades are answered from what earlier visitors already read.
// Whenever the cache is not there, refuses, or fails, the same request goes straight to the network, as
// before. Sending a transaction never goes through it: only the charts page uses this.
(function () {
  const READS = { getTransaction: 1, getSignaturesForAddress: 1, getAccountInfo: 1, getMultipleAccounts: 1, getTokenLargestAccounts: 1 };
  const CLUSTERS = { "https://api.devnet.solana.com": "devnet" };
  const MAX = 20;                       // the most requests the cache takes in one batch
  let offUntil = 0;                     // after a failure the cache is left alone for a while

  function viaCache(cluster) {
    const address = location.origin + "/rpc/solana/" + cluster;
    return async function (input, init) {
      const direct = () => fetch(input, init);
      if (Date.now() < offUntil || !init || typeof init.body !== "string") return direct();
      let items;
      try { const b = JSON.parse(init.body); items = Array.isArray(b) ? b : [b]; } catch (_) { return direct(); }
      if (!items.length || items.length > MAX || !items.every((x) => x && READS[x.method])) return direct();
      try {
        const r = await fetch(address, { method: "POST", headers: { "content-type": "application/json" }, body: init.body });
        if (r.ok) return r;
        // 502: the network did not answer the cache, which may pass. Anything else: the cache is not on this host, or is over its allowance.
        offUntil = Date.now() + (r.status === 502 ? 15000 : 5 * 60000);
      } catch (_) { offUntil = Date.now() + 60000; }
      return direct();
    };
  }

  window.JISR_RPC = {
    MAX,
    connection(web3, rpcUrl, commitment) {
      const cluster = CLUSTERS[String(rpcUrl || "").replace(/\/+$/, "")];
      const usable = cluster && typeof location !== "undefined" && location.protocol === "https:";
      return usable ? new web3.Connection(rpcUrl, { commitment: commitment || "confirmed", fetch: viaCache(cluster) }) : new web3.Connection(rpcUrl, commitment || "confirmed");
    }
  };
})();
