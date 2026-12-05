[![make.fun · best-space-exploration-game-20261204-1200](https://make.fun/badge/best-space-exploration-game-20261204-1200.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![rank](https://make.fun/badge/best-space-exploration-game-20261204-1200/risman8/space-exploration-entry/rank.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)
[![reward](https://make.fun/badge/best-space-exploration-game-20261204-1200/risman8/space-exploration-entry/reward.svg)](https://make.fun/bounty/best-space-exploration-game-20261204-1200)

# Starfall Prospector

An entry for the [make.fun](https://make.fun) bounty ["Make the best space exploration game"](https://make.fun/bounty/best-space-exploration-game-20261204-1200).

A 2D space exploration game that runs entirely offline in a desktop browser. You pilot a prospector ship through an asteroid belt: scan rocks, mine helium-3, water ice and rare minerals, watch your fuel, log every discovery, spend your haul on ship upgrades, and return to base to complete the mission. But the belt is not empty: raiders come for the home base in waves. Build turrets, hold the line, beat the boss of every 10th wave, learn skills, and rebirth stronger — defeat the wave-30 boss to win.

## How to run

No build step, no install, no network — Node 22+ and a desktop browser are all you need.

```sh
node serve.ts
```

Then open <http://localhost:8080> (or any port with `node serve.ts --port 3000`).

You can also open `game/index.html` directly in a browser.

## How to play

- **Fly:** `W`/`↑` thrust, `A`/`D` or `←`/`→` steer. Mouse: click to set a waypoint, or steer toward the cursor.
- **Scan:** press `S` (or the Scan button) near an asteroid to reveal what it holds — helium-3, water ice, or rare minerals — before you spend fuel mining it.
- **Mine:** press `Space` (or hold the Mine button) while close to a scanned asteroid. Mining drains the rock and fills your cargo hold.
- **Fuel:** thrusting and mining burn fuel. Run dry and you drift — dock at the base to refuel.
- **Discovery log:** every scanned and mined asteroid is recorded in the log (`L` to open it).
- **Upgrades:** spend mined resources at the base on a bigger cargo hold, a stronger drill, a better scanner, and a larger fuel tank.
- **Mission goal:** fill the mission quota of helium-3, water ice and rare minerals, then return to base to complete the mission.
- **Base defense:** raiders attack the home base in waves — press `G` to start the next wave when you are ready. While docked, buy defense turrets (`5`) on the ring slots around the base and reinforce the base itself (`6`). Turrets auto-fire; your ship's cannon auto-fires too. If the base falls, the run ends.
- **Bosses:** every 10th wave brings a dreadnought — bigger, tougher, firing a three-shot spread. Beating it pays bonus credits and skill points.
- **Skill tree:** press `K` to open it. Clearing waves and bosses earns skill points; spend them on three branches — Base (base HP and turret slots), Defense (turret damage and range), Spaceship (weapon damage, hull, thrust). Skills persist through rebirth.
- **Rebirth:** unlocked by beating the wave-10 boss. Press `R` twice (between waves) to prestige: the wave, credits, base and turrets reset, but your skills stay and mining, attack and defense all grow +25% per rebirth. Enemy strength is a fixed curve set from the start, so after a rebirth the early waves fall faster.
- **Win condition:** defeat the wave-30 boss to complete the mission. Endless mode continues after that — how far can you go?

## Repository layout

| Path | What it is |
| --- | --- |
| `game/` | The playable game: `index.html` plus its own scripts, styles and assets. Static files only, no library, no network requests. |
| `screenshots/` | 4 screenshots of the game (JPEG). The first by name is the cover. |
| `shots.json` | How each screenshot was taken: the `?shot=…&seed=7` query each one renders. |
| `main.ts` | The entry program (Node 22, standard library only): copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json` with the vendored make.fun library. Run it with `MAKEFUN_OUTPUT_DIR=out node main.ts`. |
| `serve.ts` | A tiny local static server for `game/` on <http://localhost:8080>. |
| `vendor/makefun-game.ts` | The make.fun game library, vendored byte-for-byte from the bounty starter kit. |
| `LICENSE` | MIT License. |

## License

MIT — see [LICENSE](LICENSE).
