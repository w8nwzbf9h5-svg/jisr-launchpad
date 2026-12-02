// Checks the cache in front of the Solana endpoint, with the network and the store stubbed out.
// Run: node rpc-cache/test.mjs   (no packages needed; the Solana workflow runs it)
import assert from "assert";
import { handle } from "./worker.mjs";

const store = new Map(), asked = [];
let network = "up";
const deps = {
  cache: { match: async (k) => (store.has(k) ? new Response(store.get(k).body) : undefined), put: async (k, r) => { store.set(k, { body: await r.text(), cc: r.headers.get("cache-control") }); } },
  waitUntil: () => {}, env: { SOLANA_DEVNET_RPC: "https://rpc.example/key-123" },
  fetch: async (url, init) => {
    const items = JSON.parse(init.body); asked.push({ url, items });
    if (network === "down") return new Response("busy", { status: 429 });
    return new Response(JSON.stringify(items.slice().reverse().map((it) =>           // out of order, as a network may answer
      it.method === "getTransaction" && it.params[0] === "unknown" ? { jsonrpc: "2.0", id: it.id, result: null }
      : it.method === "getTransaction" && it.params[0] === "bad" ? { jsonrpc: "2.0", id: it.id, error: { code: -32602, message: "Invalid param" } }
      : { jsonrpc: "2.0", id: it.id, result: { echo: it.method + ":" + JSON.stringify(it.params) } })), { status: 200 });
  }
};
const SITE = "https://landingpad.fun";
const post = (body, o = {}) => handle(new Request(SITE + (o.path || "/rpc/solana/devnet"), { method: o.method || "POST", headers: Object.assign({ "content-type": "application/json" }, o.origin === null ? {} : { origin: o.origin || SITE }), body: o.method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body) }), deps);
const tx = (sig, id) => ({ jsonrpc: "2.0", id, method: "getTransaction", params: [sig, { encoding: "jsonParsed" }] });

// a batch is passed on once, answered in the caller's order with the caller's ids, and kept
let r = await post([tx("a", "x1"), tx("b", "x2"), tx("c", "x3")]);
assert.equal(r.status, 200); assert.equal(r.headers.get("x-rpc-cache"), "0/3");
let out = await r.json();
assert.deepEqual(out.map((o) => o.id), ["x1", "x2", "x3"]);
assert.equal(out[1].result.echo, 'getTransaction:["b",{"encoding":"jsonParsed"}]');
assert.equal(asked.length, 1); assert.equal(asked[0].url, "https://rpc.example/key-123"); assert.equal(asked[0].items.length, 3);
assert.equal(store.size, 3); assert.ok([...store.values()].every((v) => /s-maxage=604800/.test(v.cc)), "a past trade is kept for a week");

// the second visitor: two answers come from the store, only the new one goes to the network
r = await post([tx("b", 7), tx("d", 8), tx("a", 9)]);
out = await r.json();
assert.equal(r.headers.get("x-rpc-cache"), "2/3"); assert.deepEqual(out.map((o) => o.id), [7, 8, 9]);
assert.equal(out[0].result.echo, 'getTransaction:["b",{"encoding":"jsonParsed"}]'); assert.equal(out[1].result.echo, 'getTransaction:["d",{"encoding":"jsonParsed"}]');
assert.equal(asked.length, 2); assert.deepEqual(asked[1].items.map((i) => i.params[0]), ["d"]);

// all kept: the network is not asked at all, even when it is down
network = "down";
r = await post([tx("a", 1), tx("d", 2)]);
assert.equal(r.status, 200); assert.equal(r.headers.get("x-rpc-cache"), "2/2"); assert.equal(asked.length, 2);
// something missing while the network is down: 502, so the page asks the network itself (tried twice here)
r = await post([tx("a", 1), tx("zz", 2)]);
assert.equal(r.status, 502); assert.equal(asked.length, 4);
network = "up";

// a single request (not a batch) gets a single answer; balances are kept for seconds only
r = await post({ jsonrpc: "2.0", id: "one", method: "getAccountInfo", params: ["Acc", { encoding: "base64" }] });
out = await r.json();
assert.equal(out.id, "one"); assert.ok(!Array.isArray(out)); assert.ok(out.result.echo.startsWith("getAccountInfo"));
assert.ok([...store.values()].some((v) => /s-maxage=3$/.test(v.cc)));

// a transaction the network does not know yet is not kept; an error is passed on and not kept
const before = store.size;
r = await post([tx("unknown", 1), tx("bad", 2)]);
out = await r.json();
assert.equal(out[0].result, null); assert.equal(out[1].error.code, -32602); assert.equal(store.size, before);

// reading requests only, from the site's own pages only
assert.equal((await post({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: ["AAAA"] })).status, 400);
assert.equal((await post([tx("a", 1), { jsonrpc: "2.0", id: 2, method: "requestAirdrop", params: ["x", 1] }])).status, 400);
assert.equal((await post(Array.from({ length: 21 }, (_, i) => tx("s" + i, i)))).status, 400);
assert.equal((await post("not json")).status, 400);
assert.equal((await post("[" + " ".repeat(17000) + "]")).status, 413);
assert.equal((await post(tx("a", 1), { origin: "https://evil.example" })).status, 403);
assert.equal((await post(tx("a", 1), { origin: null })).status, 403);
assert.equal((await post(tx("a", 1), { origin: "https://www.landingpad.fun" })).status, 200);
assert.equal((await post(tx("a", 1), { path: "/rpc/solana/testnet" })).status, 404);
// a network with no address set: 503 at once
r = await post(tx("a", 1), { path: "/rpc/solana/mainnet" });
assert.equal(r.status, 503);
// the address is never shown to a visitor, even when the network fails
network = "down"; r = await post(tx("never-seen", 1)); network = "up";
assert.equal(r.status, 502); assert.ok(!/rpc\.example|key-123/.test(await r.text()));
assert.equal((await post(null, { method: "GET" })).status, 405);
assert.equal(asked.length, 8, "refused requests never reach the network");
console.log("rpc-cache: all checks passed");

// review 3 Dec 2026: other accounts' workers.dev pages are refused, and a visitor over the budget gets 429
{
  const r1 = await post(tx("o1", 1), { origin: "https://evil.attacker.workers.dev" }); assert.equal(r1.status, 403);
  const r2 = await post(tx("o2", 1), { origin: "https://landingpad.someone.workers.dev" }); assert.equal(r2.status, 200);
  let n = 0; deps.limit = async () => ({ success: ++n <= 1 });
  const mk = () => handle(new Request(SITE + "/rpc/solana/devnet", { method: "POST", headers: { "content-type": "application/json", origin: SITE, "cf-connecting-ip": "203.0.113.9" }, body: JSON.stringify(tx("o3", 1)) }), deps);
  assert.equal((await mk()).status, 200); assert.equal((await mk()).status, 429);
  const noip = await post(tx("o4", 1)); assert.equal(noip.status, 200);   // service-binding calls have no visitor address
  deps.limit = null;
  console.log("review guards ok");
}
