// The screenshot scenes behind ?shot=map|mining|log|asteroid. Each one plays the real rules
// forward from a fresh world for a fixed number of steps, steered by the same autopilot the
// game itself uses (click a point and the ship flies there), so the frame is what a short
// game really looks like and the same seed always gives the same frame.
import { STEP } from './config.js';
import { SCREEN_PLAY } from './render.js';

const IDLE = { thrustX: 0, thrustY: 0, mine: false };

/** Fly the ship to a fixed point (or until it docks) for at most `maxSeconds`. */
function flyTo(world, x, y, maxSeconds) {
  world.setAutopilot(x, y);
  const limit = Math.floor(maxSeconds / STEP);
  for (let index = 0; index < limit; index += 1) {
    world.step(STEP, IDLE, false);
    if (world.state.docked || world.state.over) break;
    if (world.state.autopilot === null) {
      // The autopilot stops short and the ship coasts: give it a few seconds to drift
      // to a stop (and dock, when the target was the base).
      for (let coast = 0; coast < Math.floor(5 / STEP); coast += 1) {
        world.step(STEP, IDLE, false);
        if (world.state.docked || world.state.over) break;
      }
      break;
    }
  }
  world.clearAutopilot();
}

/** Fly to a moving planet, refreshing the target each step as it orbits. */
function flyToPlanet(world, planet, maxSeconds) {
  const limit = Math.floor(maxSeconds / STEP);
  for (let index = 0; index < limit; index += 1) {
    world.setAutopilot(planet.x, planet.y);
    world.step(STEP, IDLE, false);
    if (world.state.over) break;
    if (Math.hypot(world.state.ship.x - planet.x, world.state.ship.y - planet.y) < planet.radius + 60) break;
  }
  world.clearAutopilot();
}

/** Hold the mining laser on a planet for `seconds`, staying glued to it as it orbits. */
function mineFor(world, planet, seconds) {
  const limit = Math.floor(seconds / STEP);
  for (let index = 0; index < limit; index += 1) {
    world.setAutopilot(planet.x, planet.y);
    world.step(STEP, { thrustX: 0, thrustY: 0, mine: true }, false);
    if (world.state.over) break;
  }
  world.clearAutopilot();
}

/**
 * Set `world` to the named scene (map, mining, log or asteroid; any other name is map)
 * and return the screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  const state = world.state;
  if (name === 'mining') {
    // Fly to Ferrum, scan it, then hold the laser on it: the beam, the cargo count and
    // the shrinking deposit bar are all live in the final frame.
    const ferrum = state.planets[0];
    flyToPlanet(world, ferrum, 60);
    world.tryScan();
    mineFor(world, ferrum, 8);
    return { screen: SCREEN_PLAY, best: state.score };
  }
  if (name === 'log') {
    // A full loop: scan and mine Ferrum, scan Glacies on the way home, dock, sell the
    // cargo and buy the fuel-tank upgrade — so the log and the upgrade panel are full.
    const ferrum = state.planets[0];
    const glacies = state.planets[1];
    flyToPlanet(world, ferrum, 60);
    world.tryScan();
    mineFor(world, ferrum, 5);
    flyToPlanet(world, glacies, 60);
    world.tryScan();
    flyTo(world, state.base.x, state.base.y, 60);
    if (state.docked) world.buyUpgrade(0);
    return { screen: SCREEN_PLAY, best: state.score };
  }
  if (name === 'asteroid') {
    // Cross the belt to the derelict station and survey it, then drift among the rocks.
    flyTo(world, state.derelict.x, state.derelict.y, 90);
    world.tryScan();
    for (let index = 0; index < Math.floor(3 / STEP); index += 1) world.step(STEP, IDLE, false);
    return { screen: SCREEN_PLAY, best: state.score };
  }
  // map: scan Ferrum, then fly on toward Glacies — the ship mid-flight between planets,
  // the full HUD and the log visible.
  const ferrum = state.planets[0];
  flyToPlanet(world, ferrum, 60);
  world.tryScan();
  const glacies = state.planets[1];
  world.setAutopilot(glacies.x, glacies.y);
  for (let index = 0; index < Math.floor(6 / STEP); index += 1) world.step(STEP, IDLE, false);
  world.clearAutopilot();
  return { screen: SCREEN_PLAY, best: state.score };
}
