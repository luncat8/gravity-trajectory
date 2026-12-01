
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
need review.
proposed: 
separate research to increase hull strength

strength = hull - sum of all items.
so items mostly weaken strength.

example
OBS-1 -X strength
but 
OBS-2 -2*X because it is more fragile.

fuel tan instead become more strength with hi-level.

in shop preview strength difference

→ **plan** · `../0.7.3-plan-hull-strength.md` — user model (2026-11-30):
strength is one pool like HP: base hull 100, hull research +1% of base per
1 cr, each part type adds or subtracts (storyline numbers, rebalanced later),
and wear drains the level. It replaces the research wear cut. Bots research
hull later (balance plan).
→ **done** (0.7.3): hull 100 and the starter parts sum to 0, science scales
the hull only, wear scales by 100 / S, a full repair stays 2 cr, refit and
research keep the level, fits under 20 are refused, hull research is the
`hull` lab family; the shop previews `hull S → S′`.
