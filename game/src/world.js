// The game's rules and state, with no drawing and no browser in it: the ship, the seeded
// star system (star, five orbiting planets, asteroid belt, derelict station, home base),
// scanning, mining, cargo, fuel, docking, sales, upgrades, the discovery log and the
// mission target. step() advances one fixed step and returns what happened as bit flags,
// so the caller can react without the world knowing about screens or sound. Nothing here
// allocates after createWorld returns, except short-lived log entries.
import {
  BASE, BASE_STATS, BELT, DERELICT_SALVAGE, DOCK_RANGE, DRIFT_GRACE, MINE_CLEARANCE,
  MISSION_TARGET, PLANETS, RESOURCES, SCAN_RANGE, SCAN_SCORE, SHIP, STAR,
  UPGRADE_MAX_LEVEL, UPGRADES, WORLD,
} from './config.js';

export const EVENT_OVER = 1;
export const EVENT_SCAN = 2;
export const EVENT_SOLD = 4;
export const EVENT_DOCK = 8;
export const EVENT_COMPLETE = 16;
export const EVENT_MINING = 32;
export const EVENT_UPGRADE = 64;
export const EVENT_UNDOCK = 128;

const TWO_PI = Math.PI * 2;

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function createWorld(random) {
  const planets = PLANETS.map((def) => ({
    ...def,
    angle: 0,
    angularSpeed: 0,
    x: 0,
    y: 0,
    scanned: false,
    depositLeft: def.deposit,
    miningLogged: false,
  }));
  const asteroids = [];
  for (let index = 0; index < BELT.count; index += 1) {
    const verts = [];
    const count = 6 + Math.floor(random() * 3);
    for (let v = 0; v < count; v += 1) {
      const a = (v / count) * TWO_PI;
      const r = 0.7 + random() * 0.5;
      verts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    asteroids.push({
      angle: random() * TWO_PI,
      radius: BELT.inner + random() * (BELT.outer - BELT.inner),
      speed: (0.003 + random() * 0.004) * (random() < 0.5 ? 1 : -1),
      size: 8 + random() * 12,
      x: 0,
      y: 0,
      verts,
    });
  }
  const stars = [];
  for (let index = 0; index < 320; index += 1) {
    stars.push({ x: random() * WORLD.size, y: random() * WORLD.size, r: 0.6 + random() * 1.4, phase: random() * TWO_PI });
  }
  const derelict = { x: 0, y: 0, angle: random() * TWO_PI, scanned: false };
  const ship = { x: 0, y: 0, vx: 0, vy: 0, angle: -Math.PI / 2, thrusting: false, fuel: BASE_STATS.maxFuel };
  const state = {
    ship,
    planets,
    asteroids,
    stars,
    derelict,
    base: { x: BASE.x, y: BASE.y, radius: BASE.radius },
    cargo: { he3: 0, ice: 0, mineral: 0 },
    credits: 0,
    earned: 0,
    score: 0,
    upgrades: { tank: 0, laser: 0, engine: 0, cargo: 0 },
    stats: { maxFuel: BASE_STATS.maxFuel, mineRate: BASE_STATS.mineRate, thrust: BASE_STATS.thrust, cargoCap: BASE_STATS.cargoCap },
    log: [],
    missionTime: 0,
    docked: false,
    over: false,
    complete: false,
    driftTimer: 0,
    mining: false,
    miningTarget: null,
    scanPulse: 0,
    autopilot: null,
  };

  function addLog(text) {
    state.log.push({ t: state.missionTime, text });
    if (state.log.length > 12) state.log.shift();
  }

  function cargoTotal() {
    return state.cargo.he3 + state.cargo.ice + state.cargo.mineral;
  }

  function recomputeStats() {
    const u = state.upgrades;
    state.stats.maxFuel = BASE_STATS.maxFuel * (1 + 0.5 * u.tank);
    state.stats.mineRate = BASE_STATS.mineRate * (1 + u.laser);
    state.stats.thrust = BASE_STATS.thrust * (1 + 0.35 * u.engine);
    state.stats.cargoCap = BASE_STATS.cargoCap * (1 + 0.5 * u.cargo);
  }

  function placeBodies() {
    for (const planet of planets) {
      planet.x = WORLD.center + Math.cos(planet.angle) * planet.orbit;
      planet.y = WORLD.center + Math.sin(planet.angle) * planet.orbit;
    }
    for (const rock of asteroids) {
      rock.x = WORLD.center + Math.cos(rock.angle) * rock.radius;
      rock.y = WORLD.center + Math.sin(rock.angle) * rock.radius;
    }
    derelict.x = WORLD.center + Math.cos(derelict.angle) * ((BELT.inner + BELT.outer) / 2);
    derelict.y = WORLD.center + Math.sin(derelict.angle) * ((BELT.inner + BELT.outer) / 2);
  }

  function reset() {
    for (const planet of planets) {
      planet.angle = random() * TWO_PI;
      planet.angularSpeed = 0.02 * (430 / planet.orbit);
      planet.scanned = false;
      planet.depositLeft = planet.deposit;
      planet.miningLogged = false;
    }
    for (const rock of asteroids) {
      rock.angle = random() * TWO_PI;
      rock.radius = BELT.inner + random() * (BELT.outer - BELT.inner);
    }
    derelict.angle = random() * TWO_PI;
    derelict.scanned = false;
    ship.x = BASE.x;
    ship.y = BASE.y - 260;
    ship.vx = 0;
    ship.vy = 0;
    ship.angle = -Math.PI / 2;
    ship.thrusting = false;
    state.cargo = { he3: 0, ice: 0, mineral: 0 };
    state.credits = 0;
    state.earned = 0;
    state.score = 0;
    state.upgrades = { tank: 0, laser: 0, engine: 0, cargo: 0 };
    recomputeStats();
    ship.fuel = state.stats.maxFuel;
    state.log.length = 0;
    state.missionTime = 0;
    state.docked = false;
    state.over = false;
    state.complete = false;
    state.driftTimer = 0;
    state.mining = false;
    state.miningTarget = null;
    state.scanPulse = 0;
    state.autopilot = null;
    placeBodies();
    addLog('Survey launched from home base. Find resources, sell them, reach 500 credits.');
  }

  function setAutopilot(x, y) {
    state.autopilot = { x, y };
  }

  function clearAutopilot() {
    state.autopilot = null;
  }

  function checkComplete() {
    if (!state.complete && state.earned >= MISSION_TARGET) {
      state.complete = true;
      addLog(`MISSION COMPLETE — ${MISSION_TARGET} credits earned. Keep exploring!`);
      return EVENT_COMPLETE;
    }
    return 0;
  }

  /** Scan the nearest unscanned planet or the derelict within range. Returns an event flag. */
  function tryScan() {
    if (state.docked || state.over) return 0;
    let best = null;
    let bestDist = SCAN_RANGE;
    for (const planet of planets) {
      if (planet.scanned) continue;
      const d = dist(ship.x, ship.y, planet.x, planet.y);
      if (d < bestDist) {
        bestDist = d;
        best = planet;
      }
    }
    if (best !== null) {
      best.scanned = true;
      state.score += SCAN_SCORE;
      state.scanPulse = 1.2;
      const res = RESOURCES[best.resource];
      addLog(`Scanned ${best.name}: ${res.label} deposit, ${best.depositLeft} units.`);
      return EVENT_SCAN;
    }
    if (!derelict.scanned && dist(ship.x, ship.y, derelict.x, derelict.y) < SCAN_RANGE) {
      derelict.scanned = true;
      state.credits += DERELICT_SALVAGE;
      state.earned += DERELICT_SALVAGE;
      state.score += DERELICT_SALVAGE;
      state.scanPulse = 1.2;
      addLog(`Derelict station surveyed — salvaged ${DERELICT_SALVAGE} credits of parts.`);
      return EVENT_SCAN | checkComplete();
    }
    return 0;
  }

  /** Dock on purpose: press E near the base (or drift in slowly). Returns an event flag. */
  function tryDock() {
    if (state.docked || state.over) return 0;
    if (dist(ship.x, ship.y, BASE.x, BASE.y) < DOCK_RANGE + 60) return dock();
    return 0;
  }

  /** Leave the dock: the ship is pushed clear of the base so it does not re-dock at once. */
  function undock() {
    if (!state.docked) return 0;
    state.docked = false;
    const dx = ship.x - BASE.x;
    const dy = ship.y - BASE.y;
    const d = Math.hypot(dx, dy) || 1;
    ship.x = BASE.x + (dx / d) * (DOCK_RANGE + 40);
    ship.y = BASE.y + (dy / d) * (DOCK_RANGE + 40);
    ship.vx = (dx / d) * 40;
    ship.vy = (dy / d) * 40;
    addLog('Undocked. Fly safe, Prospector.');
    return EVENT_UNDOCK;
  }

  /** Buy upgrade `index` (0-3) while docked. Returns an event flag. */
  function buyUpgrade(index) {
    if (!state.docked || index < 0 || index >= UPGRADES.length) return 0;
    const def = UPGRADES[index];
    const level = state.upgrades[def.key];
    if (level >= UPGRADE_MAX_LEVEL) return 0;
    const price = def.base * (level + 1);
    if (state.credits < price) return 0;
    state.credits -= price;
    state.upgrades[def.key] = level + 1;
    recomputeStats();
    if (def.key === 'tank') ship.fuel = state.stats.maxFuel;
    addLog(`Installed ${def.name} Mk ${level + 1} — ${price} credits.`);
    return EVENT_UPGRADE;
  }

  function dock() {
    state.docked = true;
    state.autopilot = null;
    ship.vx = 0;
    ship.vy = 0;
    let events = EVENT_DOCK;
    const value =
      Math.floor(state.cargo.he3) * RESOURCES.he3.price +
      Math.floor(state.cargo.ice) * RESOURCES.ice.price +
      Math.floor(state.cargo.mineral) * RESOURCES.mineral.price;
    if (value > 0) {
      state.credits += value;
      state.earned += value;
      state.score += value;
      state.cargo = { he3: 0, ice: 0, mineral: 0 };
      addLog(`Sold cargo for ${value} credits.`);
      events |= EVENT_SOLD;
    }
    ship.fuel = state.stats.maxFuel;
    state.driftTimer = 0;
    addLog('Docked at home base — tanks refuelled.');
    return events | checkComplete();
  }

  /** Push the ship out of a solid body (star, planet, asteroid) and damp the bounce. */
  function collide(cx, cy, radius, damp) {
    const dx = ship.x - cx;
    const dy = ship.y - cy;
    const d = Math.hypot(dx, dy);
    const min = radius + SHIP.radius;
    if (d >= min || d === 0) return;
    const nx = dx / d;
    const ny = dy / d;
    ship.x = cx + nx * min;
    ship.y = cy + ny * min;
    const along = ship.vx * nx + ship.vy * ny;
    if (along < 0) {
      ship.vx -= (1 + damp) * along * nx;
      ship.vy -= (1 + damp) * along * ny;
    }
  }

  /**
   * One fixed step. `ctl` is { thrustX, thrustY, mine }. With `harmless` set (the title
   * screen's backdrop) the ship flies but nothing is scanned, mined, sold or lost.
   */
  function step(dt, ctl, harmless) {
    let events = 0;
    state.missionTime += dt;
    if (state.scanPulse > 0) state.scanPulse = Math.max(0, state.scanPulse - dt);
    for (const planet of planets) {
      planet.angle += planet.angularSpeed * dt;
      planet.x = WORLD.center + Math.cos(planet.angle) * planet.orbit;
      planet.y = WORLD.center + Math.sin(planet.angle) * planet.orbit;
    }
    for (const rock of asteroids) {
      rock.angle += rock.speed * dt;
      rock.x = WORLD.center + Math.cos(rock.angle) * rock.radius;
      rock.y = WORLD.center + Math.sin(rock.angle) * rock.radius;
    }
    if (state.over || state.docked) {
      state.mining = false;
      state.miningTarget = null;
      return 0;
    }

    // Steering: manual thrust, or the autopilot steering toward its target.
    let tx = ctl.thrustX;
    let ty = ctl.thrustY;
    if (state.autopilot !== null) {
      const dx = state.autopilot.x - ship.x;
      const dy = state.autopilot.y - ship.y;
      const d = Math.hypot(dx, dy);
      const speed = Math.hypot(ship.vx, ship.vy);
      if (d < 24) {
        if (speed > 40) {
          tx = -ship.vx / speed;
          ty = -ship.vy / speed;
        } else {
          tx = 0;
          ty = 0;
          state.autopilot = null;
        }
      } else if (speed > Math.max(60, d * 0.8)) {
        // Brake on approach so the ship arrives slowly: a gentle arrival is what lets
        // it dock at the base instead of flashing past it.
        tx = -ship.vx / speed;
        ty = -ship.vy / speed;
      } else {
        tx = dx / d;
        ty = dy / d;
      }
    }
    const mag = Math.hypot(tx, ty);
    ship.thrusting = false;
    if (mag > 0 && ship.fuel > 0) {
      const nx = tx / mag;
      const ny = ty / mag;
      ship.vx += nx * state.stats.thrust * dt;
      ship.vy += ny * state.stats.thrust * dt;
      ship.angle = Math.atan2(ny, nx);
      ship.thrusting = true;
      if (!harmless) ship.fuel = Math.max(0, ship.fuel - SHIP.fuelDrain * dt);
    }
    const drag = Math.exp(-SHIP.drag * dt);
    ship.vx *= drag;
    ship.vy *= drag;
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > SHIP.maxSpeed) {
      ship.vx = (ship.vx / speed) * SHIP.maxSpeed;
      ship.vy = (ship.vy / speed) * SHIP.maxSpeed;
    }
    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;
    if (ship.x < 40) { ship.x = 40; ship.vx = Math.abs(ship.vx); }
    if (ship.x > WORLD.size - 40) { ship.x = WORLD.size - 40; ship.vx = -Math.abs(ship.vx); }
    if (ship.y < 40) { ship.y = 40; ship.vy = Math.abs(ship.vy); }
    if (ship.y > WORLD.size - 40) { ship.y = WORLD.size - 40; ship.vy = -Math.abs(ship.vy); }

    collide(STAR.x, STAR.y, STAR.radius, 0.4);
    for (const planet of planets) collide(planet.x, planet.y, planet.radius, 0.4);
    for (const rock of asteroids) collide(rock.x, rock.y, rock.size, 0.3);

    // Mining: hold the laser near a scanned planet with ore left and room in the hold.
    state.mining = false;
    state.miningTarget = null;
    if (ctl.mine && !harmless) {
      let best = null;
      let bestDist = Infinity;
      for (const planet of planets) {
        if (!planet.scanned || planet.depositLeft <= 0) continue;
        const d = dist(ship.x, ship.y, planet.x, planet.y) - planet.radius;
        if (d < MINE_CLEARANCE && d < bestDist) {
          bestDist = d;
          best = planet;
        }
      }
      if (best !== null && cargoTotal() < state.stats.cargoCap) {
        const room = state.stats.cargoCap - cargoTotal();
        const amount = Math.min(state.stats.mineRate * dt, best.depositLeft, room);
        best.depositLeft -= amount;
        state.cargo[best.resource] += amount;
        state.mining = true;
        state.miningTarget = best;
        events |= EVENT_MINING;
        if (!best.miningLogged) {
          best.miningLogged = true;
          addLog(`Mining ${best.name} — ${RESOURCES[best.resource].label}.`);
        }
      }
    }

    // Docking: drift close to home base at low speed and the cargo sells, the tanks fill.
    // The speed limit and the autopilot check keep a ship that is only passing the base
    // on its way to a planet from docking by accident: it docks when it is parked (or
    // nearly), or when the autopilot was told to come here. E near the base docks at once.
    const dockSpeed = Math.hypot(ship.vx, ship.vy);
    const autopilot = state.autopilot;
    const targetingBase =
      autopilot !== null && Math.hypot(autopilot.x - BASE.x, autopilot.y - BASE.y) < DOCK_RANGE;
    if (!harmless && dockSpeed < 30 && (autopilot === null || targetingBase) && dist(ship.x, ship.y, BASE.x, BASE.y) < DOCK_RANGE) {
      events |= dock();
      return events;
    }

    // Stranded: out of fuel, with a few seconds of drift to reach the base.
    if (!harmless && ship.fuel <= 0) {
      if (state.driftTimer <= 0) state.driftTimer = DRIFT_GRACE;
      state.driftTimer -= dt;
      if (state.driftTimer <= 0) {
        state.over = true;
        addLog('Out of fuel — stranded in deep space.');
        events |= EVENT_OVER;
      }
    }
    return events;
  }

  reset();
  return { state, reset, step, tryScan, tryDock, undock, buyUpgrade, setAutopilot, clearAutopilot, cargoTotal };
}
