// The game's rules and state, with no drawing and no browser in it: the ship, the seeded
// star system (star, five orbiting planets, asteroid belt, derelict station, home base),
// scanning, mining, cargo, fuel, docking, sales, upgrades, the discovery log and the
// mission target. step() advances one fixed step and returns what happened as bit flags,
// so the caller can react without the world knowing about screens or sound. Nothing here
// allocates after createWorld returns, except short-lived log entries.
import {
  BASE, BASE_DEF, BASE_STATS, BELT, BOSS, DERELICT_SALVAGE, DOCK_RANGE, DRIFT_GRACE, ENEMY,
  ENEMY_SCALE, MINE_CLEARANCE, MISSION_TARGET, PLANETS, REBIRTH_BONUS, RESOURCES, SCAN_RANGE,
  SCAN_SCORE, SHIP, SHIP_HULL, SHIP_WEAPON, SKILL_TREE, STAR, TURRET, TURRET_SLOTS, WAVE,
  WIN_WAVE, UPGRADE_MAX_LEVEL, UPGRADES, WORLD,
} from './config.js';

export const EVENT_OVER = 1;
export const EVENT_SCAN = 2;
export const EVENT_SOLD = 4;
export const EVENT_DOCK = 8;
export const EVENT_COMPLETE = 16;
export const EVENT_MINING = 32;
export const EVENT_UPGRADE = 64;
export const EVENT_UNDOCK = 128;
export const EVENT_WAVE_START = 256;
export const EVENT_WAVE_CLEAR = 512;
export const EVENT_BOSS_DOWN = 1024;
export const EVENT_REBIRTH = 2048;
export const EVENT_WIN = 4096;
export const EVENT_BASE_HIT = 8192;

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
    base: { x: BASE.x, y: BASE.y, radius: BASE.radius, hp: BASE_DEF.maxHp, maxHp: BASE_DEF.maxHp, level: 1 },
    turrets: [],
    enemies: [],
    projectiles: [],
    wave: { number: 0, phase: 'build', spawnLeft: 0, spawnTimer: 0, boss: false, bossSpawned: false },
    skillPoints: 0,
    skills: { base: 0, defense: 0, ship: 0 },
    rebirths: 0,
    rebirthUnlocked: false,
    won: false,
    overReason: '',
    shipHull: SHIP_HULL,
    shipHullMax: SHIP_HULL,
    shipWeaponTimer: 0,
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
    state.stats.thrust = BASE_STATS.thrust * (1 + 0.35 * u.engine) * (1 + 0.1 * state.skills.ship);
    state.stats.cargoCap = BASE_STATS.cargoCap * (1 + 0.5 * u.cargo);
    state.base.maxHp = baseMaxHp();
    if (state.base.hp > state.base.maxHp) state.base.hp = state.base.maxHp;
    state.shipHullMax = hullMax();
    if (state.shipHull > state.shipHullMax) state.shipHull = state.shipHullMax;
  }

  /** The rebirth multiplier: +25% per rebirth to mining-credit gain, attack and defense. */
  function rebirthMult() {
    return 1 + REBIRTH_BONUS * state.rebirths;
  }

  /** Turret slots: 4 to start, +1 every 2 levels of the Base skill branch. */
  function turretSlots() {
    return BASE_DEF.slots + Math.floor(state.skills.base / 2);
  }

  function turretDamage() {
    return TURRET.damage * rebirthMult() * (1 + 0.2 * state.skills.defense);
  }

  function turretRange() {
    return TURRET.range * (1 + 0.1 * state.skills.defense);
  }

  function shipWeaponDamage() {
    return SHIP_WEAPON.damage * rebirthMult() * (1 + 0.15 * state.skills.ship);
  }

  function baseMaxHp() {
    return (BASE_DEF.maxHp + BASE_DEF.upgradeHp * (state.base.level - 1)) * rebirthMult() * (1 + 0.25 * state.skills.base);
  }

  function hullMax() {
    return SHIP_HULL * rebirthMult() * (1 + 0.15 * state.skills.ship);
  }

  /** A wave's fixed enemy scaling, set from the start and never raised by rebirth. */
  function waveScale(wave) {
    return Math.pow(ENEMY_SCALE, wave - 1);
  }

  function enemyCount(wave) {
    return Math.min(3 + Math.floor(wave * 0.8), 18);
  }

  function isBossWave(wave) {
    return wave > 0 && wave % 10 === 0;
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
    state.base.level = 1;
    state.turrets.length = 0;
    state.enemies.length = 0;
    state.projectiles.length = 0;
    state.wave = { number: 0, phase: 'build', spawnLeft: 0, spawnTimer: 0, boss: false, bossSpawned: false };
    state.skillPoints = 0;
    state.skills = { base: 0, defense: 0, ship: 0 };
    state.rebirths = 0;
    state.rebirthUnlocked = false;
    state.won = false;
    state.overReason = '';
    state.shipWeaponTimer = 0;
    recomputeStats();
    state.base.hp = state.base.maxHp;
    state.shipHull = state.shipHullMax;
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

  /** Start the next wave: raiders (and a boss every 10th wave) come for the base. */
  function startWave() {
    if (state.over || state.wave.phase !== 'build') return 0;
    const next = state.wave.number + 1;
    const boss = isBossWave(next);
    state.wave = {
      number: next,
      phase: 'wave',
      spawnLeft: enemyCount(next) + (boss ? 1 : 0),
      spawnTimer: 0,
      boss,
      bossSpawned: false,
    };
    addLog(
      boss
        ? `BOSS WAVE ${next} — a dreadnought is coming for the base!`
        : `Wave ${next} inbound — raiders approaching the base!`,
    );
    return EVENT_WAVE_START;
  }

  /** Spawn one raider (or the boss) at the edge of the system, homing for the base. */
  function spawnEnemy(boss) {
    const wave = state.wave.number;
    const scale = waveScale(wave);
    const angle = random() * TWO_PI;
    const hp = ENEMY.hp * scale * (boss ? BOSS.hpMult : 1);
    state.enemies.push({
      x: WORLD.center + Math.cos(angle) * 1750,
      y: WORLD.center + Math.sin(angle) * 1750,
      vx: 0,
      vy: 0,
      boss,
      radius: boss ? BOSS.radius : ENEMY.radius,
      hp,
      maxHp: hp,
      attack: ENEMY.attack * scale * (boss ? BOSS.attackMult : 1),
      speed: boss ? BOSS.speed : ENEMY.speed,
      shootTimer: 1 + random() * 1.5,
      specialTimer: 4,
      hitFlash: 0,
    });
  }

  /** Buy a turret (docked only): placed on the next free slot ringing the base. */
  function buyTurret() {
    if (!state.docked || state.over) return 0;
    if (state.turrets.length >= turretSlots()) return 0;
    const price = TURRET.baseCost + TURRET.costStep * state.turrets.length;
    if (state.credits < price) return 0;
    state.credits -= price;
    const slot = TURRET_SLOTS[state.turrets.length];
    const a = (slot * Math.PI) / 180;
    state.turrets.push({
      x: BASE.x + Math.cos(a) * 100,
      y: BASE.y + Math.sin(a) * 100,
      angle: a,
      cooldown: 0,
      flash: 0,
      aim: a,
    });
    addLog(`Turret installed on ring slot ${state.turrets.length} — ${price} credits.`);
    return EVENT_UPGRADE;
  }

  /** Reinforce the base (docked only): +100 max HP and a full repair. */
  function buyBaseUpgrade() {
    if (!state.docked || state.over) return 0;
    if (state.base.level >= BASE_DEF.maxLevel) return 0;
    const price = BASE_DEF.upgradeCost * state.base.level;
    if (state.credits < price) return 0;
    state.credits -= price;
    state.base.level += 1;
    recomputeStats();
    state.base.hp = state.base.maxHp;
    addLog(`Base reinforced to level ${state.base.level} — ${price} credits.`);
    return EVENT_UPGRADE;
  }

  /** Spend a skill point on branch `index` (0 base, 1 defense, 2 ship). Points persist rebirth. */
  function buySkill(index) {
    if (state.over || index < 0 || index >= SKILL_TREE.length) return 0;
    const def = SKILL_TREE[index];
    const level = state.skills[def.key];
    if (level >= def.max || state.skillPoints < 1) return 0;
    state.skillPoints -= 1;
    state.skills[def.key] = level + 1;
    recomputeStats();
    addLog(`Skill learned: ${def.name} Lv ${level + 1}.`);
    return EVENT_UPGRADE;
  }

  /** Prestige: unlocked by beating the wave-10 boss. Resets the run, keeps the skill
   *  tree, and adds +25% to mining credits, attack and defense. Enemy scaling is fixed,
   *  so the early waves fall faster after every rebirth. */
  function rebirth() {
    if (state.over || !state.rebirthUnlocked || state.wave.phase !== 'build') return 0;
    state.rebirths += 1;
    state.wave = { number: 0, phase: 'build', spawnLeft: 0, spawnTimer: 0, boss: false, bossSpawned: false };
    state.enemies.length = 0;
    state.projectiles.length = 0;
    state.turrets.length = 0;
    state.base.level = 1;
    state.credits = 0;
    state.cargo = { he3: 0, ice: 0, mineral: 0 };
    state.upgrades = { tank: 0, laser: 0, engine: 0, cargo: 0 };
    for (const planet of planets) {
      planet.scanned = false;
      planet.depositLeft = planet.deposit;
      planet.miningLogged = false;
    }
    derelict.scanned = false;
    recomputeStats();
    state.base.hp = state.base.maxHp;
    state.shipHull = state.shipHullMax;
    ship.fuel = state.stats.maxFuel;
    ship.x = BASE.x;
    ship.y = BASE.y - 260;
    ship.vx = 0;
    ship.vy = 0;
    ship.angle = -Math.PI / 2;
    state.docked = false;
    state.autopilot = null;
    addLog(`REBIRTH #${state.rebirths} — mining, attack and defense x${rebirthMult().toFixed(2)}. The early waves will fall faster.`);
    return EVENT_REBIRTH;
  }

  /** One combat tick: spawn the wave, move and shoot enemies, answer with turrets and
   *  the ship's cannon, fly the projectiles home, and clear the wave or lose the base. */
  function updateCombat(dt) {
    let events = 0;
    const wave = state.wave;

    // Spawn the wave's raiders over time; the boss of a boss wave comes first.
    if (wave.phase === 'wave' && wave.spawnLeft > 0) {
      wave.spawnTimer -= dt;
      if (wave.spawnTimer <= 0) {
        wave.spawnTimer = WAVE.spawnInterval;
        if (wave.boss && !wave.bossSpawned) {
          spawnEnemy(true);
          wave.bossSpawned = true;
        } else {
          spawnEnemy(false);
        }
        wave.spawnLeft -= 1;
      }
    }

    // Turrets: nearest enemy in range gets a shot.
    const range = turretRange();
    const damage = turretDamage();
    for (const turret of state.turrets) {
      turret.cooldown -= dt;
      if (turret.flash > 0) turret.flash -= dt;
      if (turret.cooldown > 0) continue;
      let best = null;
      let bestDist = range;
      for (const enemy of state.enemies) {
        const d = dist(turret.x, turret.y, enemy.x, enemy.y);
        if (d < bestDist) {
          bestDist = d;
          best = enemy;
        }
      }
      if (best !== null) {
        turret.aim = Math.atan2(best.y - turret.y, best.x - turret.x);
        turret.cooldown = 1 / TURRET.rate;
        turret.flash = 0.12;
        fireProjectile(turret.x, turret.y, best.x, best.y, 520, damage, true, 'ship');
      }
    }

    // The ship's cannon: auto-fires at the nearest enemy in range while undocked.
    if (!state.docked) {
      state.shipWeaponTimer -= dt;
      if (state.shipWeaponTimer <= 0 && state.enemies.length > 0) {
        let best = null;
        let bestDist = SHIP_WEAPON.range;
        for (const enemy of state.enemies) {
          const d = dist(ship.x, ship.y, enemy.x, enemy.y);
          if (d < bestDist) {
            bestDist = d;
            best = enemy;
          }
        }
        if (best !== null) {
          state.shipWeaponTimer = 1 / SHIP_WEAPON.rate;
          fireProjectile(ship.x, ship.y, best.x, best.y, 520, shipWeaponDamage(), true, 'ship');
        }
      }
    }

    // Enemies: fly for the base, shoot the ship when close, chew the base when they arrive.
    for (const enemy of state.enemies) {
      if (enemy.hitFlash > 0) enemy.hitFlash -= dt;
      const dBase = dist(enemy.x, enemy.y, BASE.x, BASE.y);
      const dShip = dist(enemy.x, enemy.y, ship.x, ship.y);
      if (dBase > BASE.radius + 24) {
        const nx = (BASE.x - enemy.x) / dBase;
        const ny = (BASE.y - enemy.y) / dBase;
        enemy.x += nx * enemy.speed * dt;
        enemy.y += ny * enemy.speed * dt;
      } else {
        state.base.hp -= enemy.attack * dt;
        events |= EVENT_BASE_HIT;
      }
      enemy.shootTimer -= dt;
      if (!enemy.boss && enemy.shootTimer <= 0 && dShip < ENEMY.shootRange && !state.docked) {
        enemy.shootTimer = ENEMY.shootInterval;
        fireProjectile(enemy.x, enemy.y, ship.x, ship.y, 220, ENEMY.shootDamage * waveScale(wave.number), false, 'ship');
      }
      if (enemy.boss) {
        enemy.specialTimer -= dt;
        if (enemy.specialTimer <= 0) {
          enemy.specialTimer = 4;
          const targetShip = dShip < 600 && !state.docked;
          const tx = targetShip ? ship.x : BASE.x;
          const ty = targetShip ? ship.y : BASE.y;
          const baseAngle = Math.atan2(ty - enemy.y, tx - enemy.x);
          for (const off of [-0.35, 0, 0.35]) {
            const a = baseAngle + off;
            state.projectiles.push({
              x: enemy.x + Math.cos(a) * (enemy.radius + 6),
              y: enemy.y + Math.sin(a) * (enemy.radius + 6),
              vx: Math.cos(a) * 240,
              vy: Math.sin(a) * 240,
              damage: 10 * waveScale(wave.number),
              friendly: false,
              target: targetShip ? 'ship' : 'base',
              life: 4,
            });
          }
        }
      }
    }

    // Projectiles: fly straight, land on the first thing in their way.
    for (let index = state.projectiles.length - 1; index >= 0; index -= 1) {
      const p = state.projectiles[index];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      let dead = p.life <= 0 || p.x < 0 || p.x > WORLD.size || p.y < 0 || p.y > WORLD.size;
      if (!dead && p.friendly) {
        for (let e = state.enemies.length - 1; e >= 0; e -= 1) {
          const enemy = state.enemies[e];
          if (dist(p.x, p.y, enemy.x, enemy.y) < enemy.radius + 6) {
            enemy.hp -= p.damage;
            enemy.hitFlash = 0.12;
            dead = true;
            if (enemy.hp <= 0) events |= killEnemy(e);
            break;
          }
        }
      } else if (!dead && !p.friendly) {
        if (p.target === 'ship' && !state.docked && dist(p.x, p.y, ship.x, ship.y) < SHIP.radius + 5) {
          state.shipHull -= p.damage;
          dead = true;
        } else if (p.target === 'base' && dist(p.x, p.y, BASE.x, BASE.y) < BASE.radius + 6) {
          state.base.hp -= p.damage;
          events |= EVENT_BASE_HIT;
          dead = true;
        }
      }
      if (dead) state.projectiles.splice(index, 1);
    }

    // Wave cleared: everyone spawned is dead.
    if (wave.phase === 'wave' && wave.spawnLeft === 0 && state.enemies.length === 0) {
      const reward = WAVE.rewardBase + WAVE.rewardPerWave * wave.number;
      state.credits += reward;
      state.earned += reward;
      state.skillPoints += 1;
      state.score += 10;
      wave.phase = 'build';
      addLog(`Wave ${wave.number} cleared — +${reward} credits, +1 skill point.`);
      events |= EVENT_WAVE_CLEAR | checkComplete();
    }

    // Losing: the base falls, or the ship is destroyed.
    if (state.base.hp <= 0 && !state.over) {
      state.base.hp = 0;
      state.over = true;
      state.overReason = 'base';
      addLog('The home base was destroyed.');
      events |= EVENT_OVER;
    } else if (state.shipHull <= 0 && !state.over) {
      state.shipHull = 0;
      state.over = true;
      state.overReason = 'ship';
      addLog('Your ship was destroyed.');
      events |= EVENT_OVER;
    }
    return events;
  }

  /** A projectile with a target: friendly shots aim at enemies, hostile ones at the ship or base. */
  function fireProjectile(fromX, fromY, toX, toY, speed, damage, friendly, target) {
    const a = Math.atan2(toY - fromY, toX - fromX);
    state.projectiles.push({
      x: fromX + Math.cos(a) * 18,
      y: fromY + Math.sin(a) * 18,
      vx: Math.cos(a) * speed,
      vy: Math.sin(a) * speed,
      damage,
      friendly,
      target,
      life: 3,
    });
  }

  /** Remove enemy `index` and pay out: a boss pays bonus credits, skill points, and
   *  unlocks rebirth (wave 10) or wins the mission (wave 30). */
  function killEnemy(index) {
    const enemy = state.enemies[index];
    state.enemies.splice(index, 1);
    if (!enemy.boss) {
      state.score += 5;
      return 0;
    }
    state.score += 100;
    state.credits += BOSS.reward;
    state.earned += BOSS.reward;
    state.skillPoints += BOSS.skillPoints;
    addLog(`BOSS DESTROYED — +${BOSS.reward} credits, +${BOSS.skillPoints} skill points!`);
    let events = EVENT_BOSS_DOWN;
    if (state.wave.number === 10 && !state.rebirthUnlocked) {
      state.rebirthUnlocked = true;
      addLog('REBIRTH UNLOCKED — press K, then R, to prestige and grow stronger.');
    }
    if (state.wave.number === WIN_WAVE) {
      state.won = true;
      state.complete = true;
      addLog('MISSION COMPLETE — the wave-30 boss is destroyed! Endless mode continues.');
      events |= EVENT_WIN | EVENT_COMPLETE;
    }
    return events | checkComplete();
  }

  function dock() {
    state.docked = true;
    state.autopilot = null;
    ship.vx = 0;
    ship.vy = 0;
    let events = EVENT_DOCK;
    // Cargo sells at the rebirth multiplier: mining-credit gain grows +25% per rebirth.
    const value = Math.floor(
      (Math.floor(state.cargo.he3) * RESOURCES.he3.price +
        Math.floor(state.cargo.ice) * RESOURCES.ice.price +
        Math.floor(state.cargo.mineral) * RESOURCES.mineral.price) *
        rebirthMult(),
    );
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
    if (state.over) return 0;
    if (state.docked) {
      state.mining = false;
      state.miningTarget = null;
      // Docked: the hull patches itself, but the fight at the base goes on — turrets
      // keep firing and the wave keeps coming while the player shops.
      state.shipHull = Math.min(state.shipHullMax, state.shipHull + 2 * dt);
      return updateCombat(dt);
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
        state.overReason = 'fuel';
        addLog('Out of fuel — stranded in deep space.');
        events |= EVENT_OVER;
      }
    }
    if (!harmless) events |= updateCombat(dt);
    return events;
  }

  reset();
  return {
    state, reset, step, tryScan, tryDock, undock, buyUpgrade, setAutopilot, clearAutopilot,
    cargoTotal, startWave, buyTurret, buyBaseUpgrade, buySkill, rebirth, turretSlots, rebirthMult,
  };
}
