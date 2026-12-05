// Every tuning number and colour in one place. The game renders a 1280x720 logical view
// into a 3600x3600 world through a camera that follows the ship, so no rule below depends
// on the screen size. All art is drawn from code (Canvas 2D); there are no outside assets
// and no network requests.

export const WORLD = { size: 3600, center: 1800 };

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Total credits earned from sales and salvage needed to complete the mission. */
export const MISSION_TARGET = 500;

/** How close the ship must be to a planet's centre (or the derelict) to scan it. */
export const SCAN_RANGE = 260;

/** Mining works while the ship is within this distance of a planet's surface. */
export const MINE_CLEARANCE = 120;

/** Docking happens automatically this close to the home base's centre. */
export const DOCK_RANGE = 130;

/** Seconds of emergency drift left after the fuel tank runs dry. */
export const DRIFT_GRACE = 6;

export const SHIP = {
  radius: 14,
  /** Acceleration while thrusting, px/s^2 (before the engine upgrade). */
  thrust: 260,
  /** Velocity is damped by this factor every second: light drag, so the ship coasts. */
  drag: 0.18,
  maxSpeed: 430,
  /** Fuel burned per second of full thrust. */
  fuelDrain: 2.5,
};

export const STAR = { x: 1800, y: 1800, radius: 95 };

/** The home base sits between Ferrum's and Glacies' orbits, above the star. */
export const BASE = { x: 1800, y: 1180, radius: 34 };

/** The asteroid belt rings the star between Zephyra's and Cinder's orbits. */
export const BELT = { inner: 990, outer: 1090, count: 64 };

export const RESOURCES = {
  he3: { label: 'Helium-3', short: 'He-3', price: 4, color: '#7fe7ff' },
  ice: { label: 'Water Ice', short: 'Ice', price: 2, color: '#9fd8ff' },
  mineral: { label: 'Rare Mineral', short: 'Mineral', price: 6, color: '#ffb347' },
};

/**
 * The five planets of the Solara system. Orbit radii and deposits are fixed by design;
 * orbit angles and spin are seeded, so the layout is the same for a given seed.
 * Resource: he3 = Helium-3, ice = Water Ice, mineral = Rare Mineral.
 */
export const PLANETS = [
  { name: 'Ferrum', resource: 'mineral', orbit: 430, radius: 46, deposit: 60, color: '#b0703c', detail: '#7a4a26', kind: 'rocky' },
  { name: 'Glacies', resource: 'ice', orbit: 660, radius: 58, deposit: 90, color: '#cfe8f5', detail: '#8fb8cc', kind: 'ice' },
  { name: 'Zephyra', resource: 'he3', orbit: 920, radius: 72, deposit: 80, color: '#e8b06a', detail: '#c98a4a', kind: 'gas' },
  { name: 'Cinder', resource: 'mineral', orbit: 1180, radius: 40, deposit: 50, color: '#8a3d2e', detail: '#5e271d', kind: 'rocky' },
  { name: 'Halcyon', resource: 'ice', orbit: 1450, radius: 64, deposit: 100, color: '#7fb8d8', detail: '#4f86a8', kind: 'ice' },
];

/** Scan bonus and derelict salvage, in score points and credits. */
export const SCAN_SCORE = 10;
export const DERELICT_SALVAGE = 50;

/** Upgrades, bought while docked. Price is base * (level + 1); max level is 3. */
export const UPGRADES = [
  { key: 'tank', name: 'Fuel Tank', desc: 'Max fuel +50%', base: 100 },
  { key: 'laser', name: 'Mining Laser', desc: 'Mining rate +100%', base: 150 },
  { key: 'engine', name: 'Engine', desc: 'Thrust +35%', base: 120 },
  { key: 'cargo', name: 'Cargo Hold', desc: 'Cargo capacity +50%', base: 80 },
];
export const UPGRADE_MAX_LEVEL = 3;

/** Base stats before upgrades; each level multiplies the matching one. */
export const BASE_STATS = { maxFuel: 120, mineRate: 5, thrust: SHIP.thrust, cargoCap: 60 };

export const PALETTE = {
  backdrop: '#05070f',
  space: '#0a0e1e',
  panel: '#141a2c',
  panelEdge: '#2a3450',
  text: '#eef1f5',
  muted: '#8b93a3',
  accent: '#f2c94c',
  danger: '#e5534b',
  good: '#5fd68a',
  fuel: '#ffb347',
  star: '#ffd76a',
  base: '#5fd68a',
  derelict: '#9aa3b2',
  log: '#9fd8ff',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'starfall-prospector.best';

// ---- Base defense, waves, bosses, skills, rebirth (v2) ----

/** Defeating the boss of this wave completes the mission; waves continue endlessly after. */
export const WIN_WAVE = 30;

/** Enemy HP/attack/defense grow by this factor per wave — a fixed curve set from the
 *  start, never raised by rebirth, so after a rebirth the early waves fall faster. */
export const ENEMY_SCALE = 1.12;

/** Each rebirth adds this much to mining-credit gain, attack and defense, compounding. */
export const REBIRTH_BONUS = 0.25;

/** The home base: hit points and how many turret slots it starts with. */
export const BASE_DEF = { maxHp: 200, slots: 4, upgradeCost: 80, upgradeHp: 100, maxLevel: 5 };

/** Defense turrets: bought docked, placed on the slots ringing the base, auto-fire. */
export const TURRET = { baseCost: 60, costStep: 40, damage: 8, rate: 1, range: 300 };

/** The ship's cannon: auto-fires at the nearest enemy in range. */
export const SHIP_WEAPON = { damage: 6, rate: 2, range: 320 };

/** The ship's hull: 0 means the ship is destroyed. */
export const SHIP_HULL = 100;

/** Raiders: the fixed base stats every wave scales from. */
export const ENEMY = {
  hp: 30, attack: 4, speed: 70, radius: 12,
  shootRange: 260, shootDamage: 6, shootInterval: 2.2,
};

/** Bosses: every 10th wave. hpMult/attackMult are on top of the wave's fixed scaling. */
export const BOSS = { hpMult: 12, attackMult: 3, speed: 45, radius: 30, reward: 150, skillPoints: 3 };

/** Waves: how many raiders, how fast they arrive, and what clearing one pays. */
export const WAVE = { spawnInterval: 1.2, rewardBase: 20, rewardPerWave: 5 };

/** Skill tree: 3 branches, 5 levels each, 1 skill point per level. Points persist rebirth. */
export const SKILL_TREE = [
  { key: 'base', name: 'Base', desc: '+25% base max HP, +1 turret slot every 2 levels', max: 5 },
  { key: 'defense', name: 'Defense', desc: '+20% turret damage, +10% turret range', max: 5 },
  { key: 'ship', name: 'Spaceship', desc: '+15% weapon damage, +15% hull, +10% thrust', max: 5 },
];

/** Turret slot angles around the base (degrees): 4 to start, up to 6 with Base skill. */
export const TURRET_SLOTS = [45, 135, 225, 315, 0, 90, 180, 270];
