
## commercial EMC must have a reason to use

there should be some reason to use the commercial EMC. now it costs more than building your own EMC-1 (a loaded commercial shot was 3.43 cr, building the starter EMC-1 costs 3.04 and you keep it), so the only reason to use commercial today is a pad with no charge left in the battery.

rebalance so a commercial launch is cheaper than building EMC-1 by a reasonable amount, and link the two prices so balancing one moves the other.

do an easy change now and plan the rest in 0.8.3.

→ **partial** · easy change landed: `game_network.js` derives the commercial price from the EMC-1 build price — base fee `COMMERCIAL_BASE_SHARE = 0.4` of it, a shot that drains the whole commercial BAT-1 `COMMERCIAL_FULL_SHARE = 0.9` of it. Today: EMC-1 3.04 → fee 1.33 (dry ship, slowest shot) … 1.82 (dry, 70 px/s) … 2.74 (full battery), always below a build; two or three hops from one planet pay for building there. The final shares (and the rival-rail tax next to it) are calibrated in `../../0.8.3-plan-bot-balancing.md` §commercial vs build.

## visit profit regeneration

increase speed of global visit profit regeneration because currently it rarely reach max on any map with 3 players. i suggest test 1.5x or 2.5x speed and see how this change amount of high profit planets and rebellion rate. maybe after this need to decrease max corruption increment speed especially on planets with high visit cost

→ **partial** · fast pass landed (0.8.3, phase = fast movement to balance, not precision): `MONEY.k` 0.00625 → **0.009375** (×1.5) toward `MONEY.cap = 4`; the career 13-planet universe still scales it ×2. Seeded 6 × 800 s career sample (`experiments/money_k_probe.js`, logs `0.8.3-money-k-*.txt`): planets ≥½cap mid-run 5.3 → 5.8 of 11, rebellions unchanged 0.3/seed, purse/company 16 → 47 cr. ×2.5 measured 4× rebellions (1.2/seed) and ×7 purses — rejected for now. The 40-seed precision sample and the rot-rerate follow-up stay in `../../0.8.3-plan-bot-balancing.md`.
