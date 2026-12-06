// The Solana networks the page can talk to.
//
//   devnet   the public test network. Coins and money there have no value.
//   mainnet  the real network. It is switched on by putting the program's address in programId below,
//            after the deployment job (.github/workflows/solana-mainnet.yml) has run.
//
// The page opens the real network once it has a program there, and until then the devnet build
// (devnet8: both options, with re-inject). solana.html?net=mainnet chooses the real network by hand.
// Only these two are listed: the earlier devnet builds and their test coins were taken off the site on 6 Dec 2026.
//
// rpcUrl is the endpoint the page reads from and sends through. The public endpoints are rate-limited;
// for the real network use your own provider's address.
//
// readCache: true makes the charts page read through the site's cache (rpc-cache/worker.mjs) first. The cache
// needs a network address of its own (the public endpoints refuse requests from Cloudflare): it is kept as a
// secret on Cloudflare, SOLANA_DEVNET_RPC. Without it the page reads from rpcUrl directly, as before.
(function () {
  const networks = {
    // Deployment 18 (2026-12-06): the build after the internal security review of the new code (SECURITY-REVIEW.md,
    // round 4), every finding fixed. Both options: this program (option 2, with re-inject) and the classic-curve
    // program (option 1, the pump.fun curve, paid in SOL), casinoProgramId, used by solana-classic.html.
    devnet8: {
      name: "Solana devnet", rpcUrl: "https://api.devnet.solana.com", readCache: true, explorer: "https://explorer.solana.com", clusterParam: "?cluster=devnet",
      programId: "7CSD4gugam5yDiRoPmTBh4qj3RCmKYW5QL5zRL7eYu3Z", hookProgramId: "J2LoUwGVbn7ZBqqc9gRKk1VUEqQpsvgSvdsqrDHADo9H", casinoProgramId: "AoPUGYpiZSU9K1VmdhvPtPF89MPoW1Ge38m14ELck15",
      test: true, feeBps: 125, protection: true, curveVersion: 3, stamps: true, settableFees: true, lane: true, reinject: true,
      // Where wallets fetch a coin's picture and description: files published with this site, made from the
      // chain each time the site is published (scripts/build-metadata.js). The link is written into a coin for good.
      metadataBase: "https://landingpad.fun/meta",
      // Devnet only: the public deployer key left over from the deployment. The page uses it to hand a
      // little SOL for network fees to a wallet that has none. It guards nothing of value.
      feeHelperSeed: "064291e20f163c014a27b8e346d730d9d73d4d8c55365839b7b563c6f602c19f"
    },
    mainnet: {
      name: "Solana", rpcUrl: "https://api.mainnet-beta.solana.com", explorer: "https://explorer.solana.com", clusterParam: "",
      // Release 1, deployed by .github/workflows/solana-mainnet.yml: fill in programId and hookProgramId from that run.
      programId: "", hookProgramId: "", test: false, feeBps: 125, stableName: "USDC", protection: true, curveVersion: 3, stamps: true, settableFees: true,
      // Where wallets fetch a coin's picture: the address of the metadata service (metadata-service/README.md),
      // or of the files published with this site. It must be an address that will never move.
      // Set it BEFORE coins are launched: the link is written into each coin once and can never be changed.
      metadataBase: "https://landingpad.fun/meta"
    }
  };
  let asked = "";
  try { asked = new URLSearchParams(location.search).get("net") || ""; } catch (_) { asked = ""; }
  const key = networks[asked] ? asked : networks.mainnet.programId ? "mainnet" : "devnet8";
  const other = key === "mainnet" ? "devnet8" : "mainnet";
  const peers = {};
  const peer = peers[key] && networks[peers[key].key].programId ? peers[key] : null;
  // every program on the same cluster as the chosen network, the chosen one first: the charts and the coin count cover them all
  const programs = Object.keys(networks).filter((k) => networks[k].programId && networks[k].rpcUrl === networks[key].rpcUrl).sort((a, b) => (b === key) - (a === key))
    .map((k) => ({ key: k, name: networks[k].name, programId: networks[k].programId, curveVersion: networks[k].curveVersion === 3 ? 3 : 1, feeBps: networks[k].feeBps || 500, hookProgramId: networks[k].hookProgramId || "" }));
  // the classic-curve program is separate from the Landing Pad program: every network on a cluster shares the one deployed there
  const casino = networks[key].casinoProgramId || (Object.keys(networks).map((k) => networks[k]).find((n) => n.casinoProgramId && n.rpcUrl === networks[key].rpcUrl) || {}).casinoProgramId || "";
  window.JISR_SOLANA = Object.assign({ key, peer, programs, casinoProgramId: casino, other: networks[other].programId || asked ? { key: other, name: networks[other].name } : null }, networks[key], casino ? { casinoProgramId: casino } : {});
})();
