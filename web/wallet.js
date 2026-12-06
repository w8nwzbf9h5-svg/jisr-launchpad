/* Shared wallet plumbing for the app and the deploy page.
   Mobile wallets differ: some cannot estimate gas on every network, some answer errors in their own
   format, and some refuse a transaction that has no recipient. This file keeps those differences
   away from the rest of the code. Nothing here ever sees a private key: the wallet signs. */
window.JISR_WALLET = (function () {
  "use strict";
  const { ethers } = window;
  const CFG = window.JISR_CONFIG;
  /* The standard CREATE2 deployer, present at this address on most EVM networks. Sending contract
     code to it deploys the contract, so a deployment becomes an ordinary transaction with a recipient. */
  const PROXY = "0x4e59b44847b379578588920cA78FbF26c0B4956C";

  /* The most specific message inside an error from a wallet or from ethers. */
  function detail(e) {
    if (!e) return "";
    const inner = (e.error && e.error.message) || (e.info && e.info.error && e.info.error.message) || (e.data && e.data.message) || "";
    const outer = String(e.shortMessage || e.reason || e.message || e);
    let t = /could not coalesce error|unknown error/i.test(outer) && inner ? String(inner) : outer;
    t = t.replace(/^ethers-user-denied:\s*/, "");
    const method = e.payload && e.payload.method;
    if (method && /could not coalesce error/i.test(outer)) t += " [" + method + "]";
    return t;
  }
  function rejected(e) {
    if (!e) return false;
    const code = e.code, c2 = e.error && e.error.code, c3 = e.info && e.info.error && e.info.error.code;
    return code === 4001 || code === "ACTION_REJECTED" || c2 === 4001 || c3 === 4001 || /user (rejected|denied|cancell?ed)|rejected by (the )?user/i.test(detail(e));
  }

  /* MetaMask mobile answers this when the site is connected but the account is not allowed for this
     site on the current network. Only the wallet's own permission screen, or a fresh connection, fixes it. */
  const notPermitted = (e) => /must provide an Ethereum address/i.test(detail(e)) || (e && (e.code === 4100 || (e.error && e.error.code === 4100)));
  /* Drop the site's connection and ask for a new one, so the wallet shows its permission screen again. */
  async function reconnect() {
    try { await window.ethereum.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }); } catch (_) {}
    return await window.ethereum.request({ method: "eth_requestAccounts", params: [] });
  }

  /* On a phone, an ordinary browser has no wallet. This address opens the same page inside the
     MetaMask app's own browser (or the app's download page if it is not installed). */
  const onPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  const openInWalletUrl = (which) => which === "phantom"
    ? "https://phantom.app/ul/browse/" + encodeURIComponent(location.href) + "?ref=" + encodeURIComponent(location.origin)
    : "https://link.metamask.io/dapp/" + location.host + location.pathname + location.search + location.hash;
  /* Phantom's own browser always offers its Ethereum side here, even where window.ethereum is taken or absent. */
  try { if (!window.ethereum && window.phantom && window.phantom.ethereum) window.ethereum = window.phantom.ethereum; } catch (_) {}
  const isPhantom = () => !!(window.ethereum && window.ethereum.isPhantom);
  /* On a phone with no wallet in the browser: let the visitor pick the wallet app that opens this page.
     note is one optional line shown under the choices. Returns nothing; picking a wallet leaves the page. */
  function chooseWallet(note) {
    if (document.getElementById("jwPick")) return;
    const box = document.createElement("div");
    box.id = "jwPick"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Choose a wallet");
    box.style.cssText = "position:fixed;inset:0;z-index:200;background:rgba(5,8,14,.72);display:flex;align-items:flex-end;justify-content:center";
    const row = (id, name, sub) => '<button data-w="' + id + '" style="display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;text-align:start;padding:14px 16px;border-radius:12px;border:1px solid #26344B;background:#131C2B;color:#EEF2F7;font:600 16px/1.3 inherit"><span>' + name + '</span><span style="font-weight:400;font-size:13px;color:#9AA7B8">' + sub + "</span></button>";
    box.innerHTML = '<div style="width:100%;max-width:460px;background:#0E1522;border:1px solid #26344B;border-radius:18px 18px 0 0;padding:18px 16px calc(18px + env(safe-area-inset-bottom));display:grid;gap:10px">' +
      '<b style="font-size:17px;color:#EEF2F7">Open this page in your wallet</b>' +
      row("phantom", "Phantom", "Opens this page inside the Phantom app") +
      row("metamask", "MetaMask", "Opens this page inside the MetaMask app") +
      (note ? '<p style="margin:2px 0 0;font-size:13px;line-height:1.45;color:#9AA7B8">' + note + "</p>" : "") +
      '<button data-w="" style="padding:12px;border-radius:12px;border:0;background:none;color:#9AA7B8;font:600 15px inherit">Cancel</button></div>';
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-w]");
      if (!b && e.target !== box) return;
      const w = b ? b.getAttribute("data-w") : "";
      box.remove();
      if (w) location.href = openInWalletUrl(w);
    });
    document.body.appendChild(box);
  }

  const readers = {};
  /* A public read-only endpoint for the network, used when the wallet's own endpoint cannot answer. */
  function reader(chainId) {
    const c = CFG.chains[chainId], url = c && c.rpcUrl;
    if (!url) return null;
    if (!readers[chainId]) readers[chainId] = new ethers.JsonRpcProvider(url, Number(chainId), { staticNetwork: true });
    return readers[chainId];
  }
  const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("The wallet did not answer in time.")), ms))]);
  const ask = (method, params) => window.ethereum.request({ method, params: params || [] });
  /* Read from the chain: the wallet first, then the public endpoint. */
  async function read(chainId, method, params) {
    try { return await withTimeout(ask(method, params), 20000); }
    catch (e) { const r = reader(chainId); if (!r) throw e; return await r.send(method, params || []); }
  }

  /* Test networks only: the network fee to offer. Their base fee is close to nothing, so a wallet's own
     suggestion sits a hair above it, and when blocks fill up and the fee climbs the transaction waits for
     hours. This offers twice the current base fee plus a tip of 0.1 gwei, still a tiny amount of test money.
     Real networks are left to the wallet. Returns null when there is nothing to set. */
  async function testFees(chainId) {
    const c = CFG.chains[chainId];
    if (!c || !c.test) return null;
    try {
      const b = await read(chainId, "eth_getBlockByNumber", ["latest", false]);
      if (!b || !b.baseFeePerGas) return null;
      const tip = 100000000n;
      return { maxPriorityFeePerGas: tip, maxFeePerGas: BigInt(b.baseFeePerGas) * 2n + tip };
    } catch (_) { return null; }
  }
  /* Ask the wallet to sign and send one transaction. Returns the transaction hash. */
  /* marginPct is the headroom added to the gas estimate. A deployment always uses the same gas, so it
     needs very little; wallets require the balance to cover the whole limit, so a large margin can block a tight balance. */
  async function rawSend(chainId, from, tx, gasFallback, marginPct) {
    const req = Object.assign({ from }, tx);
    let gas = null;
    try { gas = BigInt(await read(chainId, "eth_estimateGas", [req])) * BigInt(100 + (marginPct == null ? 20 : marginPct)) / 100n; } catch (_) { gas = gasFallback || null; }
    if (gas) req.gas = ethers.toQuantity(gas);
    const fees = req.gasPrice == null && req.maxFeePerGas == null ? await testFees(chainId) : null;
    if (fees) { req.maxFeePerGas = ethers.toQuantity(fees.maxFeePerGas); req.maxPriorityFeePerGas = ethers.toQuantity(fees.maxPriorityFeePerGas); }
    return await ask("eth_sendTransaction", [req]);
  }
  /* Wait until the network includes the transaction. Returns the receipt, or null after the time limit. */
  async function waitReceipt(chainId, hash, ms) {
    if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error("The wallet did not return a transaction id.");
    const until = Date.now() + (ms || 600000);
    for (;;) {
      try { const rc = await read(chainId, "eth_getTransactionReceipt", [hash]); if (rc && rc.blockNumber) return rc; } catch (_) {}
      if (Date.now() > until) return null;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
  async function hasCode(chainId, addr) {
    try { const c = await read(chainId, "eth_getCode", [addr, "latest"]); return typeof c === "string" && c.length > 2; } catch (_) { return false; }
  }

  /* A signer that still works when the wallet cannot estimate gas itself: it asks the public endpoint. */
  class Signer extends ethers.JsonRpcSigner {
    async sendUncheckedTransaction(_tx) {
      const tx = Object.assign({}, _tx);
      if (tx.gasLimit == null) {
        const call = Object.assign({}, tx, { from: this.address });
        try { tx.gasLimit = await this.provider.estimateGas(call); }
        catch (e) {
          if (e && (e.code === "CALL_EXCEPTION" || e.code === "INSUFFICIENT_FUNDS")) throw e;
          const r = reader(String((await this.provider.getNetwork()).chainId));
          if (!r) throw e;
          tx.gasLimit = (await r.estimateGas(call)) * 12n / 10n;
        }
      }
      if (tx.gasPrice == null && tx.maxFeePerGas == null) {
        let fees = null;
        try { fees = await testFees(String((await this.provider.getNetwork()).chainId)); } catch (_) { fees = null; }
        if (fees) { tx.maxFeePerGas = fees.maxFeePerGas; tx.maxPriorityFeePerGas = fees.maxPriorityFeePerGas; }
      }
      return super.sendUncheckedTransaction(tx);
    }
  }
  const signer = (provider, account) => new Signer(provider, account);

  return { PROXY, detail, rejected, notPermitted, reconnect, onPhone, openInWalletUrl, chooseWallet, isPhantom, reader, read, rawSend, waitReceipt, hasCode, signer };
})();
