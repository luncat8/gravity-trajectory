
## wear-ship-maintenance-cost.md

represent ship condition (storyline: repair, service, oxygen, food, …) as one parameter ~ cost: wear 0.01/s in space + 0.1 per landing + 0.1×EMC acceleration for the starter ship; upgrades/science reduce wear. limits lucky starts (observation device fail, preventing earn huge amount of money in case of very long route occasionally found).
at 0: observation device fails (visits pay nothing); ship can't launch EMC and use IMP engine.
repair button near (before) launch btn; 2 cr per 1 condition.
replace launch button with btn with dropdown:
- repair & launch (total cost)
from dropdown triangle available separate:
- repair
- launch (as current button)
numbers subject to balance; space weather affects wear.

→ **done** · `../archive/0.7.2-plan-ship-wear.md` — one `condition` per ship,
wear in game seconds, the 0 gates, 2 cr for a full repair, and the split launch
control (`repair & launch` with a `▾` menu for each alone). Repair anywhere
landed; impulse wear ∝ Δv; no wear while landed; science cuts wear to a 0.5
floor; a worn-out ship the purse cannot repair is `broke`. Measured on the
rival bench the draft numbers made maintenance about half of a company's income
(`experiments/logs/0.7.2-ship-wear.txt`). The experimental `space wear ×0…×3`
slider now scales space ageing only, and previews and bots price condition loss;
the default balance remains open. Space weather is still a separate layer
(`map.md`); only its identity hook exists.

## hull equipment strength

Research makes the ship tougher.

proposed: 
separate research to increase hull strength

strength = hull - sum of all items.
so items mostly weaken strength.

example
OBS-1 -X strength
but 
OBS-2 -2*X because it is more fragile.

fuel tank instead become more strength with hi-level.

in shop preview strength difference.

strength is one pool like HP:
base hull 100 (starter parts sum to 0, so total sum is 100)
each part type adds or subtracts (storyline numbers, rebalanced later)
wear drains the level
science hull research +1% of base per 1 cr
repair 2cr per 100% of any (this emulates that more tougher hull need less cost repair then fragile equipment, easy to calculate).
refit and Research keeps the level. A full 70/70 ship becomes 70/80 after +10 % @ 100 base), and next repair 0.25cr fills the new room. This also applies to the ships in a company's fleet.

deferred: Bots research hull later (balance plan).

→ **plan** · `../archive/0.7.3-plan-hull-strength.md` — user model (2026-11-30):
→ **done** (0.7.3): ..., fits under 20 are refused, hull research is the
`hull` lab family; the shop previews `hull S → S′`.

## fly speed vs wear

remove speed limit.

make optional: hull wearing ~ speed.
i suggest
f(v) = 1 + (v / 50)^4

visual select formula:
tools/hull-wearing-VS-speed.html

## hull repairing drone

drafts/ship-equipment.md
balance reasonable repairing speed so with RP-1 hard be possible fly endless free mode