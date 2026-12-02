// Publishes the hash of every stored PoEF batch record in web/poef/anchors.json.
// The file is append-only: an id already listed is never changed, so its git history shows when each hash was
// first made public. If the service later serves a different hash for a listed id, the run fails loudly.
// Run every six hours by .github/workflows/poef-anchor.yml.
"use strict";
const fs = require("fs"), path = require("path");
const API = process.env.POEF_API || "https://landingpad.fun/poef-api/v1/";
const FILE = path.join(__dirname, "..", "web", "poef", "anchors.json");

async function get(p) {
  const r = await fetch(API + p, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(p + " answered " + r.status);
  return r.json();
}

async function main() {
  const cur = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : { note: "", records: [] };
  const have = new Map(cur.records.map((r) => [r.id, r]));
  const markets = (await get("markets")).markets.filter((m) => m.kind === "poef-batch");
  const now = new Date().toISOString(), added = [], clash = [];
  for (const m of markets) {
    let h;
    try { h = await get("markets/" + encodeURIComponent(m.id) + "/history"); } catch (e) { console.log("skip", m.id, e.message); continue; }
    for (const b of [].concat(h.settled_batches || [], h.expired_batches || [])) {
      if (!b.recorded || !b.sha256 || !b.id) continue;
      const old = have.get(b.id);
      if (old) { if (old.sha256 !== b.sha256) clash.push(b.id); continue; }
      const rec = { id: b.id, market: m.id, batch: b.batch, state: b.state, sha256: b.sha256, stored_at: b.stored_at, anchored_at: now };
      have.set(b.id, rec); added.push(rec);
    }
  }
  if (clash.length) { console.error("The service now serves a different hash for: " + clash.join(", ")); process.exitCode = 2; }
  const records = [...have.values()].sort((a, b) => a.market.localeCompare(b.market) || a.batch - b.batch);
  const out = { note: "Hashes of stored PoEF batch records (SHA-256 of each record's text as stored). Append-only: an entry is never changed. Test networks only; no record is VERIFIED.", records };
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(out, null, 1) + "\n");
  console.log(added.length + " new, " + records.length + " in total");
}
main().catch((e) => { console.error(e); process.exit(1); });
