
create some fast calculator of average launch cost (without multiple gravity checks) and avoid costly planets by:
some fast one-time launch measure using current ship and few different G stars vs EMC-,
 then while fly compare target star G/EMC with interpolated results.
and bot make decision based on can he buy EMC, should bot avoid planet using all fuel or not. because better to land on good planet and refuel then spend last fuel to avoid landing and fall to heavy planet.

in sports it also may be useful:
sport variations about max trajectory, max distance, visit:
- land = end competition, so avoid land at any cost.
- land is not desired because it is waste of time and win is fastest. 

so system should be flexible, simple and fast, and allow bots to make decisions without fan of trajectories when it does not matter. with first more or less good trajectory in desired direction in modes when it is ok or if IMP available to correct after launch). normal long search if result is critical and correction is not available.

→ **in code** · `../0.8.33-plan-resource-aware-aim.md`: `careerLaunchProfile`, bounded + periodic FFT `careerExitBarrier`, `sportPolicy`/`careerIntent`, exit-cache telemetry, and default-on intent-aware early acceptance (`careerEarlySearch`, `careerEarlyEnough`, `careerRaceEarlyEnough`) that keeps full search on score-critical plans and single-attempt sports while exiting early on safe, exit-verified, correction-capable flights and repeatable `SPORT_LENGTH` races.

Today, bot launch planning scans up to 32 angles × 5 speed levels, then refines candidates; race search has its own fan. Separately, careerExitSpeed() runs up to 16 bearings at two speed tiers to verify that a landing has a viable departure. Those exact checks matter when a bad choice could strand the ship or fail a task—but they’re costly when the bot only needs a decent, correctable trajectory.

The plan proposes separating cheap estimates from exact guarantees: use an interpolated launch-cost profile to rank destinations, account for remaining fuel and refuel/EMC options, and stop early on a safe, good-enough shot when correction is available. Keep exact verification for critical decisions, and make sports state their endpoint and landing policy explicitly.
