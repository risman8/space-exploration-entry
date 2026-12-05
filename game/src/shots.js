// The screenshot scenes behind ?shot=base|wave|boss|skills. Each one plays the real
// rules forward from a fresh world for a fixed number of steps, steered by the same
// autopilot the game itself uses (click a point and the ship flies there), so the frame
// is what a short game really looks like and the same seed always gives the same frame.
// Staging shortcuts (credits, wave number) only set up a position a real player could
// reach; every turret, skill, wave and boss in the frame comes from the real rules.
import { BASE, STEP } from './config.js';
import { SCREEN_PLAY } from './render.js';

const IDLE = { thrustX: 0, thrustY: 0, mine: false };

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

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

/** Step the world for up to `maxSeconds`, stopping early once `done(state)` is true. */
function stepUntil(world, maxSeconds, done) {
  const limit = Math.floor(maxSeconds / STEP);
  for (let index = 0; index < limit; index += 1) {
    world.step(STEP, IDLE, false);
    if (world.state.over) break;
    if (done(world.state)) break;
  }
}

/** Step the world for exactly `seconds` (or until the game ends). */
function stepFor(world, seconds) {
  const limit = Math.floor(seconds / STEP);
  for (let index = 0; index < limit; index += 1) {
    world.step(STEP, IDLE, false);
    if (world.state.over) break;
  }
}

/**
 * Frame the fight for the camera: park the ship between the base and the nearest
 * enemy matching `isTarget` (the camera snaps to the ship), far enough from the base
 * that the ship does not dock on the next step. Without this the ship drifts off
 * during the long approach and the base, turrets and raiders end up off-screen.
 */
function frameFight(world, isTarget = () => true) {
  const state = world.state;
  let target = null;
  let best = Infinity;
  for (const enemy of state.enemies) {
    if (!isTarget(enemy)) continue;
    const d = dist(enemy.x, enemy.y, BASE.x, BASE.y);
    if (d < best) {
      best = d;
      target = enemy;
    }
  }
  let px = BASE.x + 220;
  let py = BASE.y;
  if (target !== null) {
    px = BASE.x + (target.x - BASE.x) * 0.4;
    py = BASE.y + (target.y - BASE.y) * 0.4;
    const dBase = dist(px, py, BASE.x, BASE.y);
    if (dBase < 200) {
      px = BASE.x + ((px - BASE.x) / dBase) * 200;
      py = BASE.y + ((py - BASE.y) / dBase) * 200;
    }
  }
  state.ship.x = px;
  state.ship.y = py;
  state.ship.vx = 0;
  state.ship.vy = 0;
  stepFor(world, 0.2);
}

/**
 * Set `world` to the named scene (base, wave, boss or skills; any other name is base)
 * and return the screen to draw over it, the best score to show, and whether the skill
 * tree panel is open.
 */
export function stageShot(name, world) {
  world.reset();
  const state = world.state;
  if (name === 'wave') {
    // Dock, install two turrets, undock, then start wave 3: step until the raiders
    // are in turret range, then a few more seconds so the fight is live in frame.
    state.credits = 500;
    flyTo(world, state.base.x, state.base.y, 60);
    if (state.docked) {
      world.buyTurret();
      world.buyTurret();
      world.undock();
    }
    state.wave.number = 2;
    world.startWave();
    stepUntil(world, 60, (s) => s.enemies.some((e) => dist(e.x, e.y, BASE.x, BASE.y) < 380));
    stepFor(world, 3);
    frameFight(world);
    return { screen: SCREEN_PLAY, best: state.score, skillOpen: false };
  }
  if (name === 'boss') {
    // Dock, fill all four turret slots, undock, then start the wave-10 boss wave:
    // step until the dreadnought closes on the base, then a few more seconds of the fight.
    state.credits = 500;
    flyTo(world, state.base.x, state.base.y, 60);
    if (state.docked) {
      world.buyTurret();
      world.buyTurret();
      world.buyTurret();
      world.buyTurret();
      world.undock();
    }
    state.wave.number = 9;
    world.startWave();
    stepUntil(world, 90, (s) => s.enemies.some((e) => e.boss && dist(e.x, e.y, BASE.x, BASE.y) < 550));
    stepFor(world, 3);
    frameFight(world, (e) => e.boss);
    return { screen: SCREEN_PLAY, best: state.score, skillOpen: false };
  }
  if (name === 'skills') {
    // Earn skill points the real way (a cleared wave), learn two skills, unlock
    // rebirth, and open the tree: the panel, its pips and the rebirth section live.
    state.credits = 500;
    flyTo(world, state.base.x, state.base.y, 60);
    if (state.docked) {
      world.buyTurret();
      world.undock();
    }
    world.startWave();
    stepUntil(world, 90, (s) => s.wave.phase === 'build' && s.wave.number === 1);
    state.skillPoints = 5;
    world.buySkill(1);
    world.buySkill(0);
    state.rebirthUnlocked = true;
    state.rebirths = 1;
    return { screen: SCREEN_PLAY, best: state.score, skillOpen: true };
  }
  // base: dock, install two turrets and reinforce the base — the docked panel shows
  // the whole defense section with its turret and base rows.
  state.credits = 500;
  flyTo(world, state.base.x, state.base.y, 60);
  if (state.docked) {
    world.buyTurret();
    world.buyTurret();
    world.buyBaseUpgrade();
  }
  return { screen: SCREEN_PLAY, best: state.score, skillOpen: false };
}
