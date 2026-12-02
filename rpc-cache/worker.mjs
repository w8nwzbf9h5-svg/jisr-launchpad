// A small cache in front of a public Solana endpoint, for the pages that only read (the charts).
//
//   POST https://<site>/rpc/solana/devnet      body: one JSON-RPC request, or a batch of up to 20
//
// Why: the public endpoint allows each visitor about 100 requests in 10 seconds, and one coin's chart
// needs more than that (one request per past trade). Past trades never change, so the answer for each
// is kept here and every later visitor gets it without asking the network again. Account balances are
// kept for a few seconds only.
//
// What it will not do: it passes on reading requests only (the five in TTL below). It never sends a
// transaction and holds no key. The pages ask the network directly whenever this service fails, is
// over its daily allowance, or is not there, so the site never depends on it.
//
// Setting up: the public Solana endpoints refuse requests from Cloudflare ("Your IP or provider is blocked"),
// so the cache needs an address from an RPC provider. Put it in the Worker's secrets as SOLANA_DEVNET_RPC
// (Cloudflare dashboard: the landingpad Worker, Settings, Variables and Secrets), then set readCache: true
// for the network in web/solana/config.js. Until then it answers 503 and the pages do not use it.
// The address stays on Cloudflare: it is never sent to a visitor.
//
// Published with the site by wrangler.jsonc (Cloudflare Workers; the site's files are served without it).
// Test: node rpc-cache/test.mjs

const NETWORKS = { devnet: "SOLANA_DEVNET_RPC", mainnet: "SOLANA_MAINNET_RPC" };     // network -> the secret that holds its address
// seconds an answer is kept, by request
const TTL = { getTransaction: 7 * 24 * 3600, getSignaturesForAddress: 8, getAccountInfo: 3, getMultipleAccounts: 3, getTokenLargestAccounts: 60 };
const MAX_ITEMS = 20, MAX_BODY = 16000;
// the site, its own preview addresses on workers.dev (not any account's), and local testing
const ORIGINS = [/^https:\/\/(www\.)?landingpad\.fun$/, /^https:\/\/([a-z0-9-]+-)?landingpad\.[a-z0-9-]+\.workers\.dev$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];

const json = (status, body, origin, extra) => new Response(typeof body === "string" ? body : JSON.stringify(body), {
  status, headers: Object.assign({ "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": origin || "null", vary: "Origin" }, extra || {})
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function keyOf(cluster, item) {
  const bytes = new TextEncoder().encode(cluster + "\n" + item.method + "\n" + JSON.stringify(item.params));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return "https://landingpad.fun/__rpc-cache/" + cluster + "/" + Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
}
// an answer worth keeping: a transaction the network does not know yet (null) may appear a moment later
const keeps = (method, result) => result !== undefined && !(method === "getTransaction" && result === null);

/* deps: { fetch, cache: { match(url), put(url, response) }, waitUntil(promise), env: { SOLANA_DEVNET_RPC } } */
export async function handle(request, deps) {
  const url = new URL(request.url), m = /^\/rpc\/solana\/([a-z0-9]+)\/?$/.exec(url.pathname);
  const origin = request.headers.get("origin") || "", allowed = ORIGINS.some((re) => re.test(origin));
  if (!m || !NETWORKS[m[1]]) return json(404, { error: "no such network" }, allowed ? origin : "");
  const upstream = String((deps.env && deps.env[NETWORKS[m[1]]]) || "");
  if (!/^https:\/\//.test(upstream)) return json(503, { error: "this cache has no network address yet" }, allowed ? origin : "");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": allowed ? origin : "null", "access-control-allow-methods": "POST", "access-control-allow-headers": "content-type, solana-client", "access-control-max-age": "86400", vary: "Origin" } });
  if (request.method !== "POST") return json(405, { error: "POST only" }, allowed ? origin : "");
  if (!allowed) return json(403, { error: "this address serves the site's own pages only" }, "");
  // A header can be faked outside a browser, so each visitor address also has a request budget (LIMITER in
  // wrangler.jsonc). Calls from the PoEF service come through a service binding and carry no visitor address.
  const ip = request.headers.get("cf-connecting-ip");
  if (ip && deps.limit) { try { const r = await deps.limit(ip); if (r && r.success === false) return json(429, { error: "too many requests from this address; try again in a minute" }, origin, { "retry-after": "60" }); } catch (_) { /* best effort */ } }
  const cluster = m[1], text = await request.text();
  if (text.length > MAX_BODY) return json(413, { error: "request too large" }, origin);
  let body; try { body = JSON.parse(text); } catch (_) { return json(400, { error: "not JSON" }, origin); }
  const batch = Array.isArray(body), items = batch ? body : [body];
  if (!items.length || items.length > MAX_ITEMS) return json(400, { error: "1 to " + MAX_ITEMS + " requests at a time" }, origin);
  for (const it of items) {
    if (!it || typeof it !== "object" || typeof it.method !== "string" || !Object.prototype.hasOwnProperty.call(TTL, it.method) || !Array.isArray(it.params)) return json(400, { error: "reading requests only: " + Object.keys(TTL).join(", ") }, origin);
  }

  const keys = await Promise.all(items.map((it) => keyOf(cluster, it)));
  const kept = await Promise.all(keys.map(async (k) => { try { const r = await deps.cache.match(k); return r ? await r.text() : null; } catch (_) { return null; } }));
  const missing = []; kept.forEach((v, i) => { if (v == null) missing.push(i); });

  const fresh = {};                       // index -> { result } or { error }
  if (missing.length) {
    const ask = JSON.stringify(missing.map((i, n) => ({ jsonrpc: "2.0", id: n, method: items[i].method, params: items[i].params })));
    let answers = null, said = "";
    for (let attempt = 0; attempt < 2 && !answers; attempt++) {
      if (attempt) await sleep(400);
      try {
        const r = await deps.fetch(upstream, { method: "POST", headers: { "content-type": "application/json", "user-agent": "landingpad-rpc-cache/1 (+https://landingpad.fun)" }, body: ask });
        said = String(r.status);
        if (r.ok) { const a = await r.json(); if (Array.isArray(a)) answers = a; else said += " not a list"; }
      } catch (_) { answers = null; said = "no connection"; }
    }
    // the network did not answer: say so, and the page asks it directly
    if (!answers) return json(502, { error: "the network did not answer", network: said }, origin, { "x-rpc-cache": (items.length - missing.length) + "/" + items.length });
    for (const a of answers) {
      const i = missing[a && a.id];
      if (i === undefined) continue;
      if (a.error || !("result" in a)) { fresh[i] = { error: a.error || { code: -32603, message: "no result" } }; continue; }
      fresh[i] = { result: JSON.stringify(a.result) };
      if (keeps(items[i].method, a.result)) {
        const put = deps.cache.put(keys[i], new Response(fresh[i].result, { headers: { "content-type": "application/json", "cache-control": "public, s-maxage=" + TTL[items[i].method] } }));
        if (deps.waitUntil) deps.waitUntil(Promise.resolve(put).catch(() => {}));
      }
    }
    if (missing.some((i) => !fresh[i])) return json(502, { error: "the network answered only in part" }, origin);
  }

  const id = (it) => JSON.stringify(it.id === undefined ? null : it.id);
  const out = items.map((it, i) => kept[i] != null ? '{"jsonrpc":"2.0","result":' + kept[i] + ',"id":' + id(it) + "}"
    : fresh[i].error ? '{"jsonrpc":"2.0","error":' + JSON.stringify(fresh[i].error) + ',"id":' + id(it) + "}"
    : '{"jsonrpc":"2.0","result":' + fresh[i].result + ',"id":' + id(it) + "}");
  return json(200, batch ? "[" + out.join(",") + "]" : out[0], origin, { "x-rpc-cache": (items.length - missing.length) + "/" + items.length });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/rpc/")) return handle(request, { fetch: (u, o) => fetch(u, o), cache: caches.default, waitUntil: (p) => ctx.waitUntil(p), env, limit: env.LIMITER ? (key) => env.LIMITER.limit({ key }) : null });
    return env.ASSETS.fetch(request);      // every other address is a file of the site
  }
};
