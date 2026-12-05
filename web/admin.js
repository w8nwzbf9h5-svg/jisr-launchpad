/* Deploy and manage the LaunchpadFactory from the owner's own wallet. Works on any EVM network. */
(function () {
  "use strict";
  const { ethers } = window;
  const CFG = window.JISR_CONFIG, W = window.JISR_WALLET;
  // Real networks get release 1 (the reviewed code, contracts-release1.js); test networks get the newest build.
  const ART = () => Object.assign({}, window.JISR_ARTIFACTS, !net().test && S.chainId !== "31337" && window.JISR_ARTIFACTS_RELEASE1 ? window.JISR_ARTIFACTS_RELEASE1 : {});
  const ERC20 = ["function symbol() view returns (string)", "function decimals() view returns (uint8)"];
  const ROUTER = ["function WETH() view returns (address)", "function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[])"];
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const S = { provider: null, signer: null, account: null, chainId: null, checked: null, busy: false, testKit: false, factory: null, factoryOut: null };

  function status(msg, kind) { const el = $("aStatus"); el.textContent = msg; el.className = "status" + (kind ? " " + kind : ""); }
  function explain(e) {
    if (W.rejected(e)) return "ألغيت الطلب من المحفظة.";
    if (W.notPermitted(e)) { $("aReconnect").hidden = false; return "المحفظة لم تسمح لهذا الموقع باستخدام حسابك على هذه الشبكة. افتح صلاحيات الموقع داخل المحفظة وفعّل حسابك على هذه الشبكة، أو اضغط «أعد ربط المحفظة» هنا ووافق من جديد مع اختيار هذه الشبكة ضمن الصلاحيات."; }
    const t = W.detail(e) || String(e);
    if (/insufficient funds/i.test(t)) return "رصيد المحفظة لا يكفي لرسوم الشبكة.";
    if (/OwnableUnauthorizedAccount/.test(t)) return "هذه المحفظة ليست مالك المصنع.";
    if (/BadMarketCap/.test(t)) return "القيمة السوقية المدخلة خارج الحدود المسموحة.";
    if (/did not answer in time/i.test(t)) return "المحفظة لم تردّ. افتح تطبيق المحفظة وتأكد أنها تعمل، ثم أعد المحاولة.";
    if (/did not return a transaction id/i.test(t)) return "المحفظة لم تُرجع رقم العملية. تحقق من سجل المحفظة قبل إعادة المحاولة.";
    return "ردّ المحفظة: " + (t.length > 260 ? t.slice(0, 260) + "…" : t);
  }
  const isAddr = (v) => ethers.isAddress((v || "").trim());
  const val = (id) => $(id).value.trim();
  const known = () => CFG.chains[S.chainId] && !/^Network \d+$/.test(CFG.chains[S.chainId].name) ? CFG.chains[S.chainId] : null;
  /* The network as the site will describe it: from config.js if it is listed there, else from the form. */
  function net() {
    const k = known();
    if (k) return { name: k.name, native: k.native, test: !!k.test, listed: true };
    return { name: val("aNetName"), native: val("aNetNative").toUpperCase(), test: $("aNetTest").checked, listed: false };
  }
  const netReady = () => { const n = net(); return n.listed || (n.name.length >= 2 && /^[A-Z0-9]{2,8}$/.test(n.native)); };

  function sync() {
    const on = !!S.signer && !S.busy, ready = on && netReady(), n = net();
    $("aNewNet").hidden = !S.signer || n.listed;
    $("aTestKit").disabled = !ready || !n.test;
    $("aTestKitStock").disabled = !ready || !n.test;
    $("aFullKit").disabled = !ready || !n.test;
    $("aCheck").disabled = !ready;
    $("aDeploy").disabled = !ready || !S.checked || (!n.test && !$("aAck").checked);
    $("aLoad").disabled = !on;
    $("aSetWallet").disabled = !on || !S.factory;
    ["aSetFees", "aSetPromo"].forEach((id) => { $(id).disabled = !on || !S.factory; });
    $("aBrDeploy").disabled = !on;
    $("aClassic").disabled = !on;
    $("aAckWrap").hidden = !S.signer || n.test;
    if (S.signer) $("aNet").textContent = (n.name || "شبكة غير معرّفة") + " (" + S.chainId + ")" + (n.test ? " · تجريبية" : " · شبكة حقيقية");
  }
  async function guarded(label, fn) {
    if (S.busy) return;
    S.busy = true; sync();
    try { status(label); await fn(); }
    catch (e) { status(explain(e), "bad"); }
    finally { S.busy = false; sync(); }
  }

  async function connect() {
    if (!window.ethereum) {
      if (W.onPhone()) { W.chooseWallet(""); return; }
      status("لا توجد محفظة. افتح هذه الصفحة من متصفح المحفظة، أو ثبّت إضافة محفظة.", "bad"); return;
    }
    await guarded("جاري ربط المحفظة…", async () => {
      S.provider = new ethers.BrowserProvider(window.ethereum);
      const accounts = await S.provider.send("eth_requestAccounts", []);
      S.account = ethers.getAddress(accounts[0]);
      S.signer = W.signer(S.provider, S.account);
      S.chainId = String((await S.provider.getNetwork()).chainId);
      $("aAccount").textContent = S.account;
      const k = known();
      $("aBal").textContent = Number(ethers.formatEther(await S.provider.getBalance(S.account))).toFixed(5) + " " + (k ? k.native : "");
      if (!val("aPlatform")) $("aPlatform").value = S.account;
      if (!val("aOwner")) $("aOwner").value = S.account;
      const c = CFG.chains[S.chainId];
      if (c && ethers.isAddress(c.factory || "") && !val("aFactory")) $("aFactory").value = c.factory;
      if (c && ethers.isAddress(c.factory || "") && !val("aBrFactory")) $("aBrFactory").value = c.factory;
      if (!val("aBrMessenger") && CFG.chains[S.chainId] && CFG.chains[S.chainId].cctp != null && S.chainId !== "31337") $("aBrMessenger").value = CFG.cctp[CFG.chains[S.chainId].test ? "test" : "main"].messenger;
      if (window.ethereum.on) { window.ethereum.on("chainChanged", () => location.reload()); window.ethereum.on("accountsChanged", () => location.reload()); }
      const restored = restoreResult();
      status(restored ? "المحفظة مرتبطة. آخر نشر من هذا الجهاز محفوظ: النص جاهز للنسخ في الخطوة 4." : k ? "المحفظة مرتبطة على " + k.name + "." : "المحفظة مرتبطة. هذه شبكة جديدة على الموقع: اكتب اسمها ورمز عملتها في الخطوة 1.", "good");
    });
  }

  async function reconnect() {
    await guarded("إعادة ربط المحفظة…", async () => { await W.reconnect(); location.reload(); });
  }

  /* Gas to offer when neither the wallet nor the public endpoint can estimate it (measured use plus a margin). */
  const GAS = { MockStable: 800000n, MockRouter: 1200000n, LaunchpadFactory: 11500000n, BridgeSeller: 1500000n, ClassicFactory: 5500000n };
  /* `onAddress` is told the new contract's address as soon as it is known (before the network confirms), so a
     caller can remember it and not pay for the same contract twice if this page stops waiting too early. */
  async function deployContract(name, args, label, onAddress) {
    const data = (await new ethers.ContractFactory(ART()[name].abi, ART()[name].bytecode).getDeployTransaction(...args)).data;
    let addr = null, hash;
    status(label + ": وقّع من المحفظة…");
    if (await W.hasCode(S.chainId, W.PROXY)) {
      // Through the standard CREATE2 deployer: an ordinary transaction with a recipient, which every wallet accepts.
      const salt = ethers.hexlify(ethers.randomBytes(32));
      addr = ethers.getCreate2Address(W.PROXY, salt, ethers.keccak256(data));
      if (onAddress) onAddress(addr);
      hash = await W.rawSend(S.chainId, S.account, { to: W.PROXY, data: ethers.concat([salt, data]) }, GAS[name] + 150000n, 3);
    } else {
      hash = await W.rawSend(S.chainId, S.account, { data }, GAS[name], 3);
    }
    status(label + ": بانتظار الشبكة…");
    const rc = await W.waitReceipt(S.chainId, hash);
    if (!rc) throw new Error(label + ": لم تؤكد الشبكة العملية خلال 10 دقائق. تحقق من سجل المحفظة ثم أعد المحاولة.");
    if (Number(rc.status) !== 1) throw new Error(label + ": رفضت الشبكة العملية.");
    if (!addr) addr = rc.contractAddress;
    if (!addr) throw new Error(label + ": لم يظهر العقد على الشبكة.");
    if (onAddress) onAddress(addr);
    // Public endpoints answer from several servers, and one of them can be a few blocks behind the one that
    // returned the receipt. So the code is looked for over a minute before this is called a failure.
    let seen = false;
    for (let i = 0; i < 30 && !(seen = await W.hasCode(S.chainId, addr)); i++) {
      status(label + ": بانتظار ظهور العقد على الشبكة…");
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (!seen) throw new Error(label + ": لم يظهر العقد على الشبكة. انتظر دقيقة ثم اضغط الزر مرة أخرى: ما نُشر لن يُدفع ثمنه مرتين.");
    return { target: ethers.getAddress(addr) };
  }
  function showResult(factory, testKit) {
    S.testKit = testKit; S.factoryOut = factory;
    $("aFactoryOut").textContent = factory;
    $("aFactory").value = factory;
    $("aResult").hidden = false;
    // remember the result on this device, so a page reload does not lose the address
    try { localStorage.setItem("jisr.lastDeploy", JSON.stringify({ chainId: S.chainId, factory, testKit: !!testKit, kit: S.kit || null })); } catch (_) {}
    writeSnippet();
  }
  function restoreResult() {
    try {
      const d = JSON.parse(localStorage.getItem("jisr.lastDeploy") || "null");
      if (d && d.chainId === S.chainId && ethers.isAddress(d.factory || "")) { if (d.kit) S.kit = d.kit; showResult(d.factory, !!d.testKit); return true; }
    } catch (_) {}
    return false;
  }
  function writeSnippet() {
    if (!S.factoryOut && !S.bridgeOut) return;
    const cur = JSON.parse(JSON.stringify(window.JISR_DEPLOYMENTS || {}));
    const prev = cur[S.chainId] || {}, entry = Object.assign({}, prev), n = net();
    const hasOther = !!S.factoryOut && ethers.isAddress(prev.factory || "") && prev.factory.toLowerCase() !== S.factoryOut.toLowerCase();
    $("aReplaceWrap").hidden = !hasOther;
    if (!S.factoryOut) {
      // only a helper was deployed: the factories already linked stay exactly as they are
    } else if (S.kit) {
      // the full kit of the two options becomes the main one; the factory linked before stays listed for its coins
      entry.factory = S.factoryOut;
      const olds = [prev.factory].concat(prev.extraFactories || []).filter((f) => ethers.isAddress(f || "") && f.toLowerCase() !== S.factoryOut.toLowerCase());
      entry.extraFactories = olds.filter((f, i) => olds.findIndex((g) => g.toLowerCase() === f.toLowerCase()) === i);
    } else if (hasOther && !$("aReplace").checked) {
      // keep the factory already linked and add this one beside it, as another currency on the same network
      entry.extraFactories = (prev.extraFactories || []).filter((f) => f.toLowerCase() !== S.factoryOut.toLowerCase()).concat([S.factoryOut]);
    } else {
      entry.factory = S.factoryOut;
      if (entry.extraFactories) entry.extraFactories = entry.extraFactories.filter((f) => f.toLowerCase() !== S.factoryOut.toLowerCase());
    }
    if (!n.listed) { entry.name = n.name; entry.native = n.native; if (n.test) entry.test = true; }
    if (S.testKit) entry.faucet = true;
    if (S.kit) { entry.classic = S.kit.classic; entry.pairs = S.kit.pairs; entry.classicPairs = S.kit.pairs; }
    if (S.bridgeOut) entry.bridges = Object.assign({}, prev.bridges, { [S.bridgeOut.factory]: S.bridgeOut.seller });
    const rpc = val("aRpc");
    if (/^https?:\/\//.test(rpc)) entry.rpcUrl = rpc;
    cur[S.chainId] = entry;
    $("aOut").value = "// Maps a chain id to the LaunchpadFactory deployed there.\nwindow.JISR_DEPLOYMENTS = " + JSON.stringify(cur, null, 2) + ";\n";
  }

  /* The helper for selling here and receiving on another network. One per factory. */
  /* Option 1, the classic curve: its own factory, beside the Landing Pad factory linked on this network.
     Same reserve token and platform wallet; the curve starts with a virtual reserve of 4,500 of that token. */
  async function deployClassic() {
    await guarded("نشر مصنع المنحنى الكلاسيكي…", async () => {
      const linked = (window.JISR_DEPLOYMENTS || {})[S.chainId] || {};
      if (!ethers.isAddress(linked.factory || "")) throw new Error("لا يوجد مصنع Landing Pad مربوط بهذه الشبكة بعد. انشره أولاً من الخطوة 2 أو 3.");
      if (!(await W.hasCode(S.chainId, linked.factory))) throw new Error("لا يوجد عقد على عنوان المصنع المربوط في هذه الشبكة. تأكد أن المحفظة على الشبكة الصحيحة.");
      const f = new ethers.Contract(linked.factory, ART().LaunchpadFactory.abi, S.provider);
      const [stable, platform] = await Promise.all([f.stable(), f.platformWallet()]);
      const dec = Number(await new ethers.Contract(stable, ERC20, S.provider).decimals());
      const c = await deployContract("ClassicFactory", [stable, platform, 4500n * 10n ** BigInt(dec), S.account], "مصنع المنحنى الكلاسيكي");
      const txt = '"classic": "' + c.target + '"';
      $("aClassicOut").textContent = "العنوان: " + c.target + " (شبكة " + S.chainId + ")";
      $("aClassicTxt").value = "chain " + S.chainId + "\n" + txt; $("aClassicTxt").hidden = false; $("aClassicCopy").hidden = false;
      try { localStorage.setItem("jisr.classic:" + S.chainId, c.target); } catch (_) {}
      status("تم نشر مصنع المنحنى الكلاسيكي. انسخ النص وأرسله.", "good");
    });
  }
  /* The whole test kit for the two options, in one go: the test dollar, the swap helper and the Landing Pad
     factory (as the button above), then the classic factory, a test stock token, and that token listed as a
     second pair asset on both factories. Steps already done are remembered on this device, so a retry after
     a failure does not pay for them again. */
  async function fullKit() {
    await guarded("نشر العدّة الكاملة للخيارين…", async () => {
      if (!net().test) throw new Error("العدّة التجريبية لا تُنشر على شبكة حقيقية.");
      const key = "jisr.fullkit:" + S.chainId + ":" + S.account;
      let done = {};
      try { done = JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch (_) {}
      const keep = () => { try { localStorage.setItem(key, JSON.stringify(done)); } catch (_) {} };
      const have = async (a) => ethers.isAddress(a || "") && (await W.hasCode(S.chainId, a));
      const step = async (name, label, contract, args) => {
        if (await have(done[name])) return ethers.getAddress(done[name]);
        if (await have(done[name + "Try"])) { done[name] = done[name + "Try"]; keep(); return ethers.getAddress(done[name]); }
        const c = await deployContract(contract, args(), label, (a) => { done[name + "Try"] = a; keep(); });
        done[name] = c.target; keep(); return c.target;
      };
      const unit = 10n ** 6n;
      const usd = await step("usd", "1 من 7: الدولار التجريبي", "MockStable", () => ["Mock USD", "mUSD", 6]);
      const router = await step("router", "2 من 7: محوّل العملات التجريبي", "MockRouter", () => [ethers.Wallet.createRandom().address, usd, (net().native === "BNB" ? 650n : 3200n) * unit]);
      const pad = await step("pad", "3 من 7: مصنع Landing Pad", "LaunchpadFactory", () => [usd, router, S.account, S.account, 100000n * unit]);
      const classic = await step("classic", "4 من 7: مصنع المنحنى الكلاسيكي", "ClassicFactory", () => [usd, S.account, 4500n * unit, S.account]);
      const stock = await step("stock", "5 من 7: سهم تجريبي mTSLA", "MockStable", () => ["Mock Tesla Stock", "mTSLA", 18]);
      const listed = async (factory, abi) => (await new ethers.Contract(factory, abi, S.provider).pairs(stock)).listed;
      const PAIRS = ["function pairs(address) view returns (uint256 start, bool listed, bool open)", "function addPair(address token, uint256 start)"];
      const add = async (factory, start, label) => {
        if (await listed(factory, PAIRS)) return;
        status(label + ": وقّع من المحفظة…");
        const data = new ethers.Interface(PAIRS).encodeFunctionData("addPair", [stock, start]);
        const hash = await W.rawSend(S.chainId, S.account, { to: factory, data }, 200000n, 20);
        status(label + ": بانتظار الشبكة…");
        const rc = await W.waitReceipt(S.chainId, hash);
        if (!rc || Number(rc.status) !== 1) throw new Error(label + ": لم تنجح العملية. اضغط الزر مرة أخرى للمتابعة من حيث توقفت.");
      };
      await add(pad, 400n * 10n ** 18n, "6 من 7: إدراج السهم في Landing Pad");
      await add(classic, 18n * 10n ** 18n, "7 من 7: إدراج السهم في المنحنى الكلاسيكي");
      S.kit = { classic, pairs: [usd, stock] };
      showResult(pad, true);
      status("تم نشر العدّة الكاملة للخيارين. انسخ النص من الخطوة 4 وأرسله.", "good");
    });
  }
  async function deployBridge() {
    await guarded("نشر عقد البيع عبر الشبكات…", async () => {
      const n = CFG.chains[S.chainId] || {};
      if (n.cctp == null) throw new Error("Circle لا تدعم هذه الشبكة، فالبيع عبر الشبكات غير متاح عليها.");
      const factory = val("aBrFactory"), messenger = val("aBrMessenger");
      if (!ethers.isAddress(factory) || !ethers.isAddress(messenger)) throw new Error("اكتب عنوان المصنع وعنوان عقد Circle بصيغة صحيحة.");
      if (!(await W.hasCode(S.chainId, factory))) throw new Error("لا يوجد عقد على عنوان المصنع في هذه الشبكة.");
      if (!(await W.hasCode(S.chainId, messenger))) throw new Error("لا يوجد عقد على عنوان Circle في هذه الشبكة.");
      const stable = await new ethers.Contract(factory, ART().LaunchpadFactory.abi, S.provider).stable();
      if (n.usdc && stable.toLowerCase() !== n.usdc.toLowerCase()) throw new Error("عملة احتياط هذا المصنع ليست USDC الأصلية على هذه الشبكة، وجسر Circle ينقل USDC فقط. انشر مصنعاً احتياطه USDC أولاً.");
      const seller = await deployContract("BridgeSeller", [factory, messenger], "عقد البيع عبر الشبكات");
      S.bridgeOut = { factory: ethers.getAddress(factory), seller: seller.target };
      $("aBrOut").textContent = "العقد: " + seller.target;
      $("aFactoryOut").textContent = S.factoryOut || ethers.getAddress(factory);
      $("aResult").hidden = false;
      writeSnippet();
      status("تم نشر عقد البيع عبر الشبكات. انسخ النص من الخطوة 4 إلى الملف deployments.js.", "good");
    });
  }

  /* kind "usd": a 6-decimal test dollar, supply priced at 100,000. kind "stock": an 18-decimal test stock, supply priced at 400 shares. */
  async function testKit(kind) {
    await guarded("نشر العدّة التجريبية…", async () => {
      if (!net().test) throw new Error("العدّة التجريبية لا تُنشر على شبكة حقيقية.");
      const stock = kind === "stock";
      const dec = stock ? 18 : 6, cap = (stock ? 400n : 100000n) * 10n ** BigInt(dec), unit = cap / 100000n;
      // Steps already done are remembered on this device, so a retry after a failure does not pay for them again.
      const key = "jisr.kit:" + S.chainId + ":" + S.account + ":" + kind;
      let done = {};
      try { done = JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch (_) {}
      const keep = () => { try { localStorage.setItem(key, JSON.stringify(done)); } catch (_) {} };
      const have = async (a) => ethers.isAddress(a || "") && (await W.hasCode(S.chainId, a));
      // The first of these addresses that holds a contract. A "Try" address is one that was sent but that this
      // page did not see confirmed (see deployContract): if it did arrive after all, it is used, not paid for again.
      const pick = async (...list) => { for (const a of list) if (await have(a)) return ethers.getAddress(a); return null; };
      let token = await pick(done.token, done.tokenTry);
      if (!token) {
        done = {}; keep();
        token = (await deployContract("MockStable", stock ? ["Mock Tesla Stock", "mTSLA", dec] : ["Mock USD", "mUSD", dec], "1 من 3: عملة الاحتياط التجريبية", (a) => { done.tokenTry = a; keep(); })).target;
      }
      done.token = token; keep();
      const perNative = (net().native === "BNB" ? 650n : 3200n) * unit;
      let router = await pick(done.router, done.routerTry);
      if (!router) {
        delete done.factoryTry;
        router = (await deployContract("MockRouter", [ethers.Wallet.createRandom().address, token, perNative], "2 من 3: محوّل العملات التجريبي", (a) => { done.routerTry = a; keep(); })).target;
      }
      done.router = router; keep();
      const factory = { target: (await pick(done.factoryTry)) || (await deployContract("LaunchpadFactory", [token, router, S.account, S.account, cap], "3 من 3: المصنع", (a) => { done.factoryTry = a; keep(); })).target };
      try { localStorage.removeItem(key); } catch (_) {}
      showResult(factory.target, true);
      status("تم نشر العدّة التجريبية. انسخ النص من الخطوة 4 إلى الملف deployments.js.", "good");
    });
  }

  async function check() {
    S.checked = null; $("aCheckOut").innerHTML = "";
    await guarded("جاري فحص العناوين…", async () => {
      for (const [id, name] of [["aStable", "عملة الاحتياط"], ["aPlatform", "محفظة المنصة"], ["aOwner", "المالك"]]) {
        if (!isAddr(val(id))) throw new Error("عنوان " + name + " غير صحيح.");
      }
      const routerAddr = val("aRouter");
      if (routerAddr && !isAddr(routerAddr)) throw new Error("عنوان محوّل العملات غير صحيح. اتركه فارغاً إذا لا تريد محوّلاً.");
      const stable = new ethers.Contract(val("aStable"), ERC20, S.provider);
      let symbol, dec;
      try { [symbol, dec] = await Promise.all([stable.symbol(), stable.decimals()]); } catch (_) { throw new Error("عنوان عملة الاحتياط ليس عقد عملة على هذه الشبكة."); }
      dec = Number(dec);
      let cap;
      try { cap = ethers.parseUnits(val("aCap").replace(/,/g, ""), dec); } catch (_) { throw new Error("القيمة السوقية ليست رقماً صحيحاً."); }
      if (cap < 1000000n || cap > 10n ** 40n) throw new Error("القيمة السوقية خارج الحدود المسموحة.");
      const n = net(), usd = /usd|dai/i.test(symbol);
      const capNum = Number(ethers.formatUnits(cap, dec));
      let h = '<div class="kv"><span>عملة الاحتياط</span><b class="ltr">' + esc(symbol) + " · " + dec + " decimals</b></div>" +
        '<div class="kv"><span>القيمة السوقية عند سعر البيع</span><b class="ltr">' + capNum.toLocaleString("en-US", { maximumFractionDigits: 6 }) + " " + esc(symbol) + "</b></div>" +
        '<div class="kv"><span>سعر بيع كل عملة</span><b class="ltr">' + Number((capNum / 1e9).toPrecision(6)) + " " + esc(symbol) + "</b></div>";
      if (routerAddr) {
        const router = new ethers.Contract(routerAddr, ROUTER, S.provider);
        let weth, rate;
        try { weth = await router.WETH(); } catch (_) { throw new Error("عنوان محوّل العملات ليس محوّلاً من نوع Uniswap V2 على هذه الشبكة."); }
        try { rate = (await router.getAmountsOut(ethers.parseEther("1"), [weth, val("aStable")]))[1]; } catch (_) { throw new Error("لا توجد سيولة بين عملة الشبكة وعملة الاحتياط على هذا المحوّل. اتركه فارغاً أو اختر محوّلاً آخر."); }
        h += '<div class="kv"><span>سعر التحويل الحالي عبر المحوّل</span><b class="ltr">1 ' + esc(n.native) + " ≈ " + Number(ethers.formatUnits(rate, dec)).toLocaleString("en-US", { maximumFractionDigits: 4 }) + " " + esc(symbol) + "</b></div>" +
          '<p class="muted">تأكد أن سعر التحويل قريب من سعر السوق. إذا كان بعيداً فالسيولة على هذا المحوّل ضعيفة ولا يصلح.</p>';
      } else {
        h += '<div class="kv"><span>محوّل العملات</span><b>بدون: الدفع بعملة الاحتياط فقط</b></div>';
      }
      if (!usd) h += '<div class="flag">' + esc(symbol) + " ليست عملة مستقرة بالدولار. الأرضية ستكون عدداً من وحدات " + esc(symbol) + "، فقيمتها بالدولار تتحرك معها. تأكد أيضاً أن هذه العملة تسمح للعقود بحملها وتحويلها دون قيود.</div>";
      $("aCheckOut").innerHTML = h;
      S.checked = { stable: val("aStable"), router: routerAddr, platform: val("aPlatform"), owner: val("aOwner"), capText: val("aCap"), cap };
      status("العناوين سليمة. راجع الأرقام ثم انشر المصنع.", "good");
    });
  }
  async function deployFactory() {
    await guarded("نشر المصنع…", async () => {
      const c = S.checked;
      if (!c || c.stable !== val("aStable") || c.router !== val("aRouter") || c.platform !== val("aPlatform") || c.owner !== val("aOwner") || c.capText !== val("aCap")) { S.checked = null; throw new Error("تغيّرت القيم بعد الفحص. افحصها من جديد."); }
      const factory = await deployContract("LaunchpadFactory", [c.stable, c.router || ethers.ZeroAddress, c.platform, c.owner, c.cap], "المصنع");
      showResult(factory.target, false);
      status("تم نشر المصنع. انسخ النص من الخطوة 4 إلى الملف deployments.js.", "good");
    });
  }

  async function load() {
    S.factory = null; $("aInfo").innerHTML = "";
    await guarded("جاري قراءة المصنع…", async () => {
      if (!isAddr(val("aFactory"))) throw new Error("عنوان المصنع غير صحيح.");
      const f = new ethers.Contract(val("aFactory"), ART().LaunchpadFactory.abi, S.provider);
      let d;
      try { d = await Promise.all([f.stable(), f.router(), f.platformWallet(), f.owner(), f.coinCount()]); } catch (_) { throw new Error("هذا العنوان ليس مصنعاً على هذه الشبكة."); }
      const fee = await f.currentFees().catch(() => null);
      const row = (k, v) => '<div class="kv"><span>' + k + '</span><b class="ltr">' + esc(v) + "</b></div>";
      $("aInfo").innerHTML = row("عملة الاحتياط", d[0]) + row("محوّل العملات", d[1] === ethers.ZeroAddress ? "بدون" : d[1]) + row("محفظة المنصة", d[2]) + row("المالك", d[3]) + row("عدد العملات المُطلقة", d[4].toString()) +
        (fee ? row("الرسوم الآن (مطوّر / منصة / أرضية)", fee.map((x) => (Number(x) / 100).toFixed(2) + "%").join(" / ")) : row("الرسوم", "ثابتة في هذا المصنع"));
      S.factory = val("aFactory");
      status(d[3].toLowerCase() === S.account.toLowerCase() ? "أنت مالك هذا المصنع." : "هذه المحفظة ليست مالك هذا المصنع، فلا تستطيع تغيير محفظة المنصة.", "good");
    });
  }
  async function setWallet() {
    await guarded("تغيير محفظة المنصة…", async () => {
      if (!isAddr(val("aNewWallet"))) throw new Error("عنوان المحفظة الجديدة غير صحيح.");
      const f = new ethers.Contract(S.factory, ART().LaunchpadFactory.abi, S.signer);
      status("وقّع من المحفظة…");
      await (await f.setPlatformWallet(val("aNewWallet"))).wait();
      status("تم تغيير محفظة المنصة.", "good");
    });
    if ($("aStatus").classList.contains("good")) await load();
  }

  $("aConnect").addEventListener("click", connect);
  $("aReconnect").addEventListener("click", reconnect);
  $("aBrDeploy").addEventListener("click", deployBridge);
  $("aClassic").addEventListener("click", deployClassic);
  $("aFullKit").addEventListener("click", fullKit);
  $("aClassicCopy").addEventListener("click", async () => { try { await navigator.clipboard.writeText($("aClassicTxt").value); status("تم نسخ النص.", "good"); } catch (_) { $("aClassicTxt").focus(); $("aClassicTxt").select(); } });
  $("aTestKit").addEventListener("click", () => testKit("usd"));
  $("aTestKitStock").addEventListener("click", () => testKit("stock"));
  $("aCheck").addEventListener("click", check);
  $("aDeploy").addEventListener("click", deployFactory);
  $("aAck").addEventListener("change", sync);
  $("aLoad").addEventListener("click", load);
  $("aSetWallet").addEventListener("click", setWallet);
  async function ownerCall(label, fn) {
    await guarded(label, async () => {
      const f = new ethers.Contract(S.factory, ART().LaunchpadFactory.abi, S.signer);
      status("وقّع من المحفظة…");
      await (await fn(f)).wait();
      status("تم.", "good");
    });
    if ($("aStatus").classList.contains("good")) await load();
  }
  const bps = (id) => { const v = val(id) || "0"; if (!/^\d+(\.\d{1,2})?$/.test(v)) throw new Error("اكتب النسبة رقماً، مثل 0.30"); return Math.round(Number(v) * 100); };
  $("aSetFees").addEventListener("click", () => ownerCall("تثبيت الرسوم…", async (f) => f.setFees(bps("aFeeC"), bps("aFeeP"), bps("aFeeR"))));
  $("aSetPromo").addEventListener("click", () => ownerCall("تشغيل العرض…", async (f) => {
    const d = Number(val("aPromoDays") || "0"); if (!(d >= 0 && d <= 90)) throw new Error("المدة بين 0 و90 يوماً.");
    const ends = d === 0 ? 0 : Math.floor(Date.now() / 1000) + Math.round(d * 86400);
    return f.setPromotion(bps("aFeeC"), bps("aFeeP"), bps("aFeeR"), ends);
  }));
  $("aRpc").addEventListener("input", writeSnippet);
  $("aReplace").addEventListener("change", writeSnippet);
  ["aNetName", "aNetNative"].forEach((id) => $(id).addEventListener("input", () => { sync(); writeSnippet(); }));
  $("aNetTest").addEventListener("change", () => { sync(); writeSnippet(); });
  ["aStable", "aRouter", "aPlatform", "aOwner", "aCap"].forEach((id) => $(id).addEventListener("input", () => { S.checked = null; $("aCheckOut").innerHTML = ""; sync(); }));
  $("aCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText($("aOut").value); status("تم نسخ النص.", "good"); }
    catch (_) { $("aOut").focus(); $("aOut").select(); status("حدّد النص وانسخه يدوياً.", ""); }
  });
  sync();
})();
