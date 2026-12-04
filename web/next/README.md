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

Not done yet: real-coin readings from `/poef-api/v1/check`, a share image for the receipt,
a plain list for weak phones. Not tested on real phones; sound not checked by ear.
