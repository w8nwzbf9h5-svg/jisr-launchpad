# Landing Pad v2 (preview branch)

This folder and `web/v2.html` are an addition. No existing file of the live site is changed,
and nothing links to `v2.html` from the live pages.

Open `web/v2.html` to see it.

What it is
- First visit: a three-second "hold to dump" entry (WebGL), then a fly-through into the orbit.
- The orbit is the home: welcome line, three services, a five-stop tour, and the 12 worlds that
  hold the 60 interfaces of the research preview as tabs.
- "Launch your coin [s]": the visitor names a coin, the worlds show readings for it, and the
  visitor attacks it with 25M to 400M coins. The receipt has a replay link
  (`v2.html#/run/NAME/200`) that recomputes the same run in any browser.

Honest labels
- The coin mode is a simulation of the fixed-price sale, marked [s]. It is not a real token and
  not live chain data. The arithmetic is copied from `web/sandbox.js`.
- The "ordinary curve" it is compared with is a generic constant-product curve raising the same
  $80,000 for 800M coins with a 1.25% fee. No platform is named.
- The finder matches keywords; it is not an AI.

Files added for the entry and the orbit: `entry.js`, `entry.css`, `entry-art.js`
(artwork as data, used only when the page is opened from disk), `three.min.js` (three.js r160, MIT).
The other files in this folder are the research preview as handed over.

Real coins
- Paste a token address in "Launch your coin" (Solana, or an 0x address with a chain choice).
  The page calls the site's own free check, `/poef-api/v1/check`, and each finding lights one world
  by the first part of its id: supply -> Genesis, trading -> Market, liquidity/reserve -> Reserve,
  control/launch -> Forensics, holders -> Fairness, history -> Time, anything else -> Proof.
- Worlds with no finding stay dark (dashed, grey). Nothing is shown as a pass without a result.
- The header switches from "[s] SIMULATION" to "LIVE CHECK" while a real coin is shown.
- A report link (`v2.html#/scan/base/0x...`) runs the same check for whoever opens it.
- The check is reachable only where `/poef-api` is served (the live domain). Elsewhere the page
  says so and offers the full check page.

Receipt image and weak devices
- "Save image" draws the simulation receipt as a 1200x630 PNG in the browser.
- Devices that report 2 GB of memory or 2 processor cores or fewer, and browsers without WebGL,
  get a plain list of the 12 worlds instead of the 3D orbit. Add `?lite` or `?full` to the
  address to force either view.

Plain menu
- A plain menu sits above the orbit at all times: Check a token, Certificate, Plans and prices
  (opens `check.html`, where the three plans are), Launch, How it works, Current site
  (the live home page, where the welcome window is).
- `app.js` in this folder points to `index.html` where the hand-over pointed to `original-home.html`,
  because on this branch the live home page is still `index.html`.
- The artwork inside each portal pans and zooms slowly. It is still artwork, not video.

Ease of use
- A welcome card opens the first time a visitor reaches the orbit, and again from "How to use" in the
  top menu: four choices (Check a coin, Try to break a coin, Launch a coin, Look around), three lines on
  how the page works, the tour, and the 90-second explainer video.
- Each world has a plain description ("The floor and the money behind it") in place of the abstract one.
- Rows on the control panel are labelled: QUICK ACTIONS, PAGES IN THIS WORLD.
- Eight worlds have a "Watch" button that plays one of the site's own videos from `web/videos/`.

Not verified: the real-coin path was tested against a stand-in reply shaped the way `check.html`
reads it, not against the live service. Not tested on real phones; sound not checked by ear.
