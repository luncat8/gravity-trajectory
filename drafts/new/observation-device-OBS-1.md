observation device

equipment for ship and observation-satellite.md
OBS enable pay visit profit and lower corruption while fly near planet.

visit distance is planet's port orbit ellipsoid * OBS-1 power * space weather factor. 
OBS-1 power = 1 by default
OBS-2 increase by maybe 20%
space weather factor = 1 by default
bad space weather fields and planet's jammer decrease visit distance.

OBS also work as radar in modes with hidden map to uncover around ship.
currently does NOT work as planet's radar and cant send data about other ships in modes with trajectories hidden.

OBS stop working and give no profit after ship wearing out. → `0.7.2` (`../archive/0.7.2-plan-ship-wear.md`)

OBS has 'observation' strength. OBS-2 2x strength = 2x distance. OBS-2 is costly. balance is so player will firstly research something like 1.5x for smaller money. this will be good because most other equipment we dont need research until max stock bought.

i recommend use same mass for now for each OBS (except satellite variant?), to easy balance so ship mass will not change

cost, research
OBS-1.5 6cr,4cr - need research= 4cr, then buy for 6cr
price gated:
OBS-2 18cr,12cr - only available in shop 18cr buy without research
OBS-2.5 54cr,36cr = max strength 

more observation power = more fragile, less strength or bigger strength decrement after install.

uninstall obs possible only at planet with >75% corruption OR rebel planets. uninstall obs useful to take bribe instead of visit profit. → `0.7.50` / `0.7.52`: `uninstallRefusal` + `partRefusal` (`gravity_game.js`), `back OBS-0` in ship refit (`gui_shop.js`, `gui_career.js`)


