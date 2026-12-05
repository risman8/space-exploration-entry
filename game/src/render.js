// Drawing only: the world's state and the current screen in, pixels out. The 1280x720
// logical view is scaled to fit the window and centred; inside it a camera follows the
// ship across the 3600x3600 world. Everything is drawn from code: the star, the planets,
// the belt, the stations, the ship, the HUD, the minimap, the discovery log and the
// upgrade panel. Text that holds a number is rebuilt only when the number changes, so a
// frame allocates nothing.
import { BASE, BASE_DEF, DOCK_RANGE, FIELD, FONT, MISSION_TARGET, PALETTE, RESOURCES, SKILL_TREE, STAR, TURRET, UPGRADE_MAX_LEVEL, UPGRADES, WORLD } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

/** The docked upgrade panel's geometry, in logical field coordinates (shared with hit-testing). */
const PANEL = { x: 340, y: 96, width: 600, height: 576 };
const UPGRADE_ROW = { x: 380, y0: 252, width: 520, height: 46, gap: 10 };
const DEFENSE_ROW = { x: 380, y0: 500, width: 520, height: 46, gap: 10 };
const UNDOCK = { x: 520, y: 616, width: 240, height: 40 };

/** The skill tree panel's geometry (shared with hit-testing). */
const SKILL_PANEL = { x: 240, y: 70, width: 800, height: 520 };
const SKILL_COL = { x0: 260, width: 240, gap: 20 };
const SKILL_BUY = { y: 340, width: 200, height: 40 };
const REBIRTH_BUTTON = { x: 520, y: 500, width: 240, height: 44 };
const MINIMAP = { x: FIELD.width - 190, y: 16, size: 170 };
const LOG_PANEL = { x: FIELD.width - 290, y: 202, width: 274, height: 208 };

const NEBULAE = [
  { x: 500, y: 600, r: 700, color: '64, 80, 180' },
  { x: 2900, y: 800, r: 800, color: '150, 70, 140' },
  { x: 3100, y: 2900, r: 750, color: '50, 130, 130' },
  { x: 600, y: 3000, r: 650, color: '140, 90, 50' },
  { x: 1800, y: 1800, r: 1200, color: '90, 70, 140' },
];

function cachedLabel(prefix) {
  let value = -1;
  let text = '';
  return function label(next) {
    if (next !== value) {
      value = next;
      text = prefix + next;
    }
    return text;
  };
}

function formatTime(seconds) {
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${secs < 10 ? '0' : ''}${secs}`;
}

/** Which upgrade button (or the undock button) a logical point lands on, while docked. */
export function upgradeButtonAt(lx, ly) {
  for (let index = 0; index < UPGRADES.length; index += 1) {
    const y = UPGRADE_ROW.y0 + index * (UPGRADE_ROW.height + UPGRADE_ROW.gap);
    if (lx >= UPGRADE_ROW.x && lx <= UPGRADE_ROW.x + UPGRADE_ROW.width && ly >= y && ly <= y + UPGRADE_ROW.height) {
      return { type: 'upgrade', index };
    }
  }
  for (let index = 0; index < 2; index += 1) {
    const y = DEFENSE_ROW.y0 + index * (DEFENSE_ROW.height + DEFENSE_ROW.gap);
    if (lx >= DEFENSE_ROW.x && lx <= DEFENSE_ROW.x + DEFENSE_ROW.width && ly >= y && ly <= y + DEFENSE_ROW.height) {
      return { type: index === 0 ? 'turret' : 'base' };
    }
  }
  if (lx >= UNDOCK.x && lx <= UNDOCK.x + UNDOCK.width && ly >= UNDOCK.y && ly <= UNDOCK.y + UNDOCK.height) {
    return { type: 'undock' };
  }
  return null;
}

/** Which skill-tree button (or the rebirth button) a logical point lands on. */
export function skillButtonAt(lx, ly) {
  for (let index = 0; index < SKILL_TREE.length; index += 1) {
    const x = SKILL_COL.x0 + index * (SKILL_COL.width + SKILL_COL.gap) + 20;
    if (lx >= x && lx <= x + SKILL_BUY.width && ly >= SKILL_BUY.y && ly <= SKILL_BUY.y + SKILL_BUY.height) {
      return { type: 'skill', index };
    }
  }
  if (lx >= REBIRTH_BUTTON.x && lx <= REBIRTH_BUTTON.x + REBIRTH_BUTTON.width && ly >= REBIRTH_BUTTON.y && ly <= REBIRTH_BUTTON.y + REBIRTH_BUTTON.height) {
    return { type: 'rebirth' };
  }
  return null;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const camera = { x: 0, y: 0 };
  const fuelLabel = cachedLabel('Fuel ');
  const creditsLabel = cachedLabel('Credits ');
  const scoreLabel = cachedLabel('Score ');
  const bestLabel = cachedLabel('Best ');
  const finalLabel = cachedLabel('Score ');
  const timeLabel = cachedLabel('Mission time ');

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align, baseline) {
    if (!fonts.has(size)) fonts.set(size, `${size}px ${FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.textBaseline = baseline || 'alphabetic';
    context.fillText(value, x, y);
  }

  /** Shorten `value` with an ellipsis so it fits `maxWidth` at `size` (log lines). */
  function fitText(value, maxWidth, size) {
    if (!fonts.has(size)) fonts.set(size, `${size}px ${FONT}`);
    context.font = fonts.get(size);
    if (context.measureText(value).width <= maxWidth) return value;
    let short = value;
    while (short.length > 1 && context.measureText(`${short}…`).width > maxWidth) {
      short = short.slice(0, -1);
    }
    return `${short}…`;
  }

  /** Client (CSS) pixels to logical field coordinates. */
  function toLogical(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const px = (clientX - rect.left) * (canvas.width / rect.width);
    const py = (clientY - rect.top) * (canvas.height / rect.height);
    return { x: (px - view.x) / view.scale, y: (py - view.y) / view.scale };
  }

  /** Client (CSS) pixels to world coordinates, using the camera of the last drawn frame. */
  function toWorld(clientX, clientY) {
    const logical = toLogical(clientX, clientY);
    return { x: logical.x + camera.x, y: logical.y + camera.y };
  }

  function updateCamera(state) {
    camera.x = Math.min(WORLD.size - FIELD.width, Math.max(0, state.ship.x - FIELD.width / 2));
    camera.y = Math.min(WORLD.size - FIELD.height, Math.max(0, state.ship.y - FIELD.height / 2));
  }

  function drawBackground(state) {
    context.fillStyle = PALETTE.space;
    context.fillRect(camera.x - 10, camera.y - 10, FIELD.width + 20, FIELD.height + 20);
    for (const nebula of NEBULAE) {
      const gradient = context.createRadialGradient(nebula.x, nebula.y, 0, nebula.x, nebula.y, nebula.r);
      gradient.addColorStop(0, `rgba(${nebula.color}, 0.14)`);
      gradient.addColorStop(1, `rgba(${nebula.color}, 0)`);
      context.fillStyle = gradient;
      context.fillRect(nebula.x - nebula.r, nebula.y - nebula.r, nebula.r * 2, nebula.r * 2);
    }
    for (const star of state.stars) {
      const alpha = 0.45 + 0.4 * Math.sin(state.missionTime * 2 + star.phase);
      context.fillStyle = `rgba(230, 236, 255, ${alpha.toFixed(2)})`;
      context.fillRect(star.x - star.r / 2, star.y - star.r / 2, star.r, star.r);
    }
    // Faint orbit rings around Solara, so the system's shape reads at a glance.
    context.strokeStyle = 'rgba(140, 160, 220, 0.16)';
    context.lineWidth = 1;
    for (const planet of state.planets) {
      context.beginPath();
      context.arc(WORLD.center, WORLD.center, planet.orbit, 0, Math.PI * 2);
      context.stroke();
    }
  }

  function drawStar() {
    const glow = context.createRadialGradient(STAR.x, STAR.y, 0, STAR.x, STAR.y, STAR.radius * 3);
    glow.addColorStop(0, 'rgba(255, 215, 106, 0.55)');
    glow.addColorStop(0.4, 'rgba(255, 170, 60, 0.18)');
    glow.addColorStop(1, 'rgba(255, 170, 60, 0)');
    context.fillStyle = glow;
    context.fillRect(STAR.x - STAR.radius * 3, STAR.y - STAR.radius * 3, STAR.radius * 6, STAR.radius * 6);
    context.fillStyle = '#ffdf8a';
    context.beginPath();
    context.arc(STAR.x, STAR.y, STAR.radius, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#fff3c4';
    context.beginPath();
    context.arc(STAR.x, STAR.y, STAR.radius * 0.72, 0, Math.PI * 2);
    context.fill();
    text('Solara', STAR.x, STAR.y - STAR.radius - 12, 20, PALETTE.star, 'center');
  }

  function drawPlanet(planet) {
    context.fillStyle = planet.color;
    context.beginPath();
    context.arc(planet.x, planet.y, planet.radius, 0, Math.PI * 2);
    context.fill();
    // Surface detail, clipped to the disc: bands on gas giants, craters on rock, caps on ice.
    context.save();
    context.beginPath();
    context.arc(planet.x, planet.y, planet.radius, 0, Math.PI * 2);
    context.clip();
    context.fillStyle = planet.detail;
    if (planet.kind === 'gas') {
      for (let band = -2; band <= 2; band += 1) {
        context.fillRect(planet.x - planet.radius, planet.y + band * planet.radius * 0.36, planet.radius * 2, planet.radius * 0.16);
      }
    } else if (planet.kind === 'rocky') {
      const spots = [[-0.3, -0.2, 0.22], [0.25, 0.3, 0.18], [0.4, -0.35, 0.14], [-0.45, 0.35, 0.12]];
      for (const [ox, oy, or] of spots) {
        context.beginPath();
        context.arc(planet.x + ox * planet.radius, planet.y + oy * planet.radius, or * planet.radius, 0, Math.PI * 2);
        context.fill();
      }
    } else {
      context.fillStyle = 'rgba(255, 255, 255, 0.75)';
      context.beginPath();
      context.arc(planet.x, planet.y - planet.radius * 0.8, planet.radius * 0.45, 0, Math.PI * 2);
      context.fill();
      context.beginPath();
      context.arc(planet.x, planet.y + planet.radius * 0.8, planet.radius * 0.4, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
    context.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(planet.x, planet.y, planet.radius, 0, Math.PI * 2);
    context.stroke();
    // A scanned planet shows its name and how much of its deposit is left.
    if (planet.scanned) {
      const res = RESOURCES[planet.resource];
      text(planet.name, planet.x, planet.y - planet.radius - 26, 18, PALETTE.text, 'center');
      text(res.label, planet.x, planet.y - planet.radius - 8, 14, res.color, 'center');
      const frac = planet.depositLeft / planet.deposit;
      context.fillStyle = '#20263a';
      context.fillRect(planet.x - 30, planet.y + planet.radius + 8, 60, 6);
      context.fillStyle = frac > 0.25 ? res.color : PALETTE.danger;
      context.fillRect(planet.x - 30, planet.y + planet.radius + 8, 60 * frac, 6);
    } else {
      text('???', planet.x, planet.y - planet.radius - 10, 16, PALETTE.muted, 'center');
    }
  }

  function drawBase(state) {
    const base = state.base;
    // Docking ring, brighter while the ship is close.
    const near = Math.hypot(state.ship.x - base.x, state.ship.y - base.y) < DOCK_RANGE + 120;
    context.strokeStyle = near ? 'rgba(95, 214, 138, 0.7)' : 'rgba(95, 214, 138, 0.25)';
    context.lineWidth = 2;
    context.setLineDash([8, 8]);
    context.beginPath();
    context.arc(base.x, base.y, DOCK_RANGE, 0, Math.PI * 2);
    context.stroke();
    context.setLineDash([]);
    // The station: a hexagon hub with two solar wings.
    context.fillStyle = '#2c3a2e';
    context.fillRect(base.x - 46, base.y - 7, 92, 14);
    context.fillStyle = '#3f6b4a';
    context.beginPath();
    for (let side = 0; side < 6; side += 1) {
      const a = (side / 6) * Math.PI * 2;
      const px = base.x + Math.cos(a) * base.radius;
      const py = base.y + Math.sin(a) * base.radius;
      if (side === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    }
    context.closePath();
    context.fill();
    context.fillStyle = PALETTE.base;
    context.beginPath();
    context.arc(base.x, base.y, 9, 0, Math.PI * 2);
    context.fill();
    text('HOME BASE', base.x, base.y - base.radius - 12, 16, PALETTE.base, 'center');
    // Base hull: the bar the raiders are trying to empty.
    const hpFrac = base.hp / base.maxHp;
    context.fillStyle = '#20263a';
    context.fillRect(base.x - 40, base.y - base.radius - 32, 80, 6);
    context.fillStyle = hpFrac > 0.25 ? PALETTE.base : PALETTE.danger;
    context.fillRect(base.x - 40, base.y - base.radius - 32, 80 * Math.max(0, hpFrac), 6);
  }

  function drawTurrets(state) {
    for (const turret of state.turrets) {
      context.fillStyle = '#3f6b4a';
      context.beginPath();
      context.arc(turret.x, turret.y, 10, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = '#5fd68a';
      context.lineWidth = 2;
      context.beginPath();
      context.arc(turret.x, turret.y, 10, 0, Math.PI * 2);
      context.stroke();
      context.strokeStyle = '#dfe6f2';
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(turret.x, turret.y);
      context.lineTo(turret.x + Math.cos(turret.aim) * 16, turret.y + Math.sin(turret.aim) * 16);
      context.stroke();
      if (turret.flash > 0) {
        context.fillStyle = 'rgba(255, 220, 120, 0.9)';
        context.beginPath();
        context.arc(turret.x + Math.cos(turret.aim) * 18, turret.y + Math.sin(turret.aim) * 18, 5, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  function drawEnemies(state) {
    for (const enemy of state.enemies) {
      const angle = Math.atan2(BASE.y - enemy.y, BASE.x - enemy.x);
      context.save();
      context.translate(enemy.x, enemy.y);
      context.rotate(angle);
      if (enemy.boss) {
        // The dreadnought: a big spiked hull, dark red with a hot core.
        context.fillStyle = '#8a1f2e';
        context.beginPath();
        for (let spike = 0; spike < 8; spike += 1) {
          const a = (spike / 8) * Math.PI * 2;
          const r = spike % 2 === 0 ? enemy.radius + 12 : enemy.radius;
          const px = Math.cos(a) * r;
          const py = Math.sin(a) * r;
          if (spike === 0) context.moveTo(px, py);
          else context.lineTo(px, py);
        }
        context.closePath();
        context.fill();
        context.fillStyle = '#ff2e63';
        context.beginPath();
        context.arc(0, 0, enemy.radius * 0.55, 0, Math.PI * 2);
        context.fill();
      } else {
        context.fillStyle = enemy.hitFlash > 0 ? '#ff8a7a' : '#e5534b';
        context.beginPath();
        context.moveTo(16, 0);
        context.lineTo(-10, -10);
        context.lineTo(-5, 0);
        context.lineTo(-10, 10);
        context.closePath();
        context.fill();
      }
      context.restore();
      // Health bar, and a BOSS label for the dreadnought.
      const width = enemy.boss ? 72 : 30;
      const frac = enemy.hp / enemy.maxHp;
      context.fillStyle = '#20263a';
      context.fillRect(enemy.x - width / 2, enemy.y - enemy.radius - 16, width, 5);
      context.fillStyle = enemy.boss ? '#ff2e63' : frac > 0.25 ? PALETTE.danger : PALETTE.danger;
      context.fillRect(enemy.x - width / 2, enemy.y - enemy.radius - 16, width * Math.max(0, frac), 5);
      if (enemy.boss) text('BOSS', enemy.x, enemy.y - enemy.radius - 22, 15, '#ff2e63', 'center');
    }
  }

  function drawProjectiles(state) {
    for (const p of state.projectiles) {
      if (p.friendly) {
        context.strokeStyle = 'rgba(255, 220, 120, 0.95)';
        context.lineWidth = 3;
        context.beginPath();
        context.moveTo(p.x - p.vx * 0.02, p.y - p.vy * 0.02);
        context.lineTo(p.x, p.y);
        context.stroke();
      } else {
        context.fillStyle = '#ff6b4a';
        context.beginPath();
        context.arc(p.x, p.y, 4, 0, Math.PI * 2);
        context.fill();
      }
    }
  }

  function drawDerelict(state) {
    const d = state.derelict;
    context.save();
    context.translate(d.x, d.y);
    context.rotate(0.5);
    context.fillStyle = '#4a5058';
    context.fillRect(-34, -8, 68, 16);
    context.fillStyle = '#33383f';
    context.fillRect(-58, -4, 26, 8);
    context.fillRect(32, -4, 18, 8);
    context.fillStyle = d.scanned ? '#5a636e' : '#6b7280';
    context.fillRect(-10, -20, 20, 12);
    context.restore();
    // A blinking beacon light so the wreck is easy to spot in the belt.
    const blink = Math.floor(state.missionTime * 1.5) % 2 === 0;
    context.fillStyle = blink ? '#ff5d5d' : '#7a2020';
    context.beginPath();
    context.arc(d.x, d.y - 24, 4, 0, Math.PI * 2);
    context.fill();
    text(d.scanned ? 'Derelict (surveyed)' : 'Derelict station', d.x, d.y - 34, 15, PALETTE.derelict, 'center');
  }

  function drawAsteroids(state) {
    context.fillStyle = '#6b7280';
    for (const rock of state.asteroids) {
      context.beginPath();
      for (let v = 0; v < rock.verts.length; v += 1) {
        const px = rock.x + rock.verts[v][0] * rock.size;
        const py = rock.y + rock.verts[v][1] * rock.size;
        if (v === 0) context.moveTo(px, py);
        else context.lineTo(px, py);
      }
      context.closePath();
      context.fill();
    }
  }

  function drawShip(state) {
    const ship = state.ship;
    const flicker = 0.7 + 0.3 * Math.sin(state.missionTime * 40);
    context.save();
    context.translate(ship.x, ship.y);
    context.rotate(ship.angle);
    if (ship.thrusting) {
      context.fillStyle = `rgba(255, ${Math.floor(140 + 60 * flicker)}, 60, 0.9)`;
      context.beginPath();
      context.moveTo(-12, -6);
      context.lineTo(-12 - 16 * flicker, 0);
      context.lineTo(-12, 6);
      context.closePath();
      context.fill();
    }
    context.fillStyle = '#dfe6f2';
    context.beginPath();
    context.moveTo(18, 0);
    context.lineTo(-12, -11);
    context.lineTo(-6, 0);
    context.lineTo(-12, 11);
    context.closePath();
    context.fill();
    context.fillStyle = '#4fc3f7';
    context.beginPath();
    context.arc(4, 0, 4, 0, Math.PI * 2);
    context.fill();
    context.restore();
    if (ship.fuel <= 0 && !state.docked) {
      text('OUT OF FUEL!', ship.x, ship.y - 30, 18, PALETTE.danger, 'center');
    }
    // The autopilot's destination marker.
    if (state.autopilot !== null) {
      const target = state.autopilot;
      context.strokeStyle = 'rgba(79, 195, 247, 0.8)';
      context.lineWidth = 2;
      context.beginPath();
      context.arc(target.x, target.y, 12, 0, Math.PI * 2);
      context.stroke();
      context.beginPath();
      context.moveTo(target.x - 18, target.y);
      context.lineTo(target.x + 18, target.y);
      context.moveTo(target.x, target.y - 18);
      context.lineTo(target.x, target.y + 18);
      context.stroke();
    }
    // The scan pulse: an expanding ring after a successful scan.
    if (state.scanPulse > 0) {
      const frac = 1 - state.scanPulse / 1.2;
      context.strokeStyle = `rgba(127, 231, 255, ${(1 - frac) * 0.8})`;
      context.lineWidth = 3;
      context.beginPath();
      context.arc(ship.x, ship.y, 30 + frac * 260, 0, Math.PI * 2);
      context.stroke();
    }
  }

  function drawMiningBeam(state) {
    if (!state.mining || state.miningTarget === null) return;
    const target = state.miningTarget;
    const ship = state.ship;
    context.strokeStyle = 'rgba(255, 220, 120, 0.9)';
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(ship.x, ship.y);
    context.lineTo(target.x, target.y);
    context.stroke();
    context.strokeStyle = 'rgba(255, 255, 255, 0.7)';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(ship.x, ship.y);
    context.lineTo(target.x, target.y);
    context.stroke();
    // Sparks where the beam hits.
    const jitter = Math.sin(state.missionTime * 30) * 6;
    context.fillStyle = '#ffe9a8';
    context.beginPath();
    context.arc(target.x + jitter, target.y - jitter, 4, 0, Math.PI * 2);
    context.fill();
  }

  function drawWorld(state) {
    drawBackground(state);
    drawStar();
    for (const planet of state.planets) drawPlanet(planet);
    drawAsteroids(state);
    drawDerelict(state);
    drawBase(state);
    drawTurrets(state);
    drawEnemies(state);
    drawProjectiles(state);
    drawMiningBeam(state);
    drawShip(state);
  }

  function drawBar(x, y, width, height, frac, color, bg) {
    context.fillStyle = bg || '#20263a';
    context.fillRect(x, y, width, height);
    context.fillStyle = frac > 0.25 ? color : PALETTE.danger;
    context.fillRect(x, y, width * Math.max(0, Math.min(1, frac)), height);
  }

  function drawHud(state, skillOpen) {
    // Top-left: fuel, cargo, credits, score, objective, hull, skills.
    context.fillStyle = 'rgba(20, 26, 44, 0.85)';
    context.fillRect(16, 16, 300, 216);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(16, 16, 300, 216);
    text('STARFALL PROSPECTOR', 28, 40, 18, PALETTE.text, 'left');
    text(fuelLabel(Math.floor(state.ship.fuel)), 28, 66, 16, PALETTE.fuel, 'left');
    drawBar(96, 54, 200, 12, state.ship.fuel / state.stats.maxFuel, PALETTE.fuel);
    text(`Cargo ${Math.floor(state.cargo.he3 + state.cargo.ice + state.cargo.mineral)}/${Math.floor(state.stats.cargoCap)}`, 28, 92, 16, PALETTE.text, 'left');
    text(`He-3 ${Math.floor(state.cargo.he3)}`, 28, 114, 15, RESOURCES.he3.color, 'left');
    text(`Ice ${Math.floor(state.cargo.ice)}`, 128, 114, 15, RESOURCES.ice.color, 'left');
    text(`Mineral ${Math.floor(state.cargo.mineral)}`, 208, 114, 15, RESOURCES.mineral.color, 'left');
    text(creditsLabel(state.credits), 28, 140, 16, PALETTE.accent, 'left');
    text(scoreLabel(state.score), 180, 140, 16, PALETTE.text, 'left');
    text(`Objective: ${state.earned}/${MISSION_TARGET} credits`, 28, 164, 14, PALETTE.muted, 'left');
    drawBar(28, 170, 276, 6, state.earned / MISSION_TARGET, PALETTE.good);
    text(`Hull ${Math.floor(state.shipHull)}/${Math.floor(state.shipHullMax)}`, 28, 194, 16, PALETTE.text, 'left');
    drawBar(96, 182, 200, 12, state.shipHull / state.shipHullMax, '#4fc3f7');
    text(`Skill pts ${state.skillPoints}  •  Rebirth x${state.rebirths}`, 28, 216, 14, PALETTE.muted, 'left');

    // Top-centre: the wave bar — what is coming, and how the base is holding up.
    // Hidden while a panel is open: the docked and skill panels cover this spot.
    if (!state.docked && !skillOpen) {
      const wave = state.wave;
      let waveText;
      let waveColor = PALETTE.accent;
      if (wave.phase === 'wave') {
        if (wave.boss) {
          waveText = `BOSS WAVE ${wave.number} — destroy the dreadnought!`;
          waveColor = PALETTE.danger;
        } else {
          waveText = `WAVE ${wave.number} — ${state.enemies.length + wave.spawnLeft} raiders left`;
        }
      } else if (wave.number === 0) {
        waveText = 'Press G to start Wave 1 — mine and build first';
      } else {
        waveText = `BUILD — Wave ${wave.number + 1} next • Press G to start`;
      }
      context.fillStyle = 'rgba(20, 26, 44, 0.85)';
      context.fillRect(FIELD.width / 2 - 210, 60, 420, 44);
      context.strokeStyle = PALETTE.panelEdge;
      context.strokeRect(FIELD.width / 2 - 210, 60, 420, 44);
      text(waveText, FIELD.width / 2, 80, 16, waveColor, 'center');
      text(`Base ${Math.floor(state.base.hp)}/${Math.floor(state.base.maxHp)}`, FIELD.width / 2 - 196, 97, 13, PALETTE.base, 'left');
      drawBar(FIELD.width / 2 - 140, 90, 336, 7, state.base.hp / state.base.maxHp, PALETTE.base);
    }

    // Top-right: minimap and mission time.
    context.fillStyle = 'rgba(20, 26, 44, 0.85)';
    context.fillRect(MINIMAP.x - 6, MINIMAP.y - 6, MINIMAP.size + 12, MINIMAP.size + 28);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(MINIMAP.x - 6, MINIMAP.y - 6, MINIMAP.size + 12, MINIMAP.size + 28);
    const scale = MINIMAP.size / WORLD.size;
    context.fillStyle = '#0a0e1e';
    context.fillRect(MINIMAP.x, MINIMAP.y, MINIMAP.size, MINIMAP.size);
    context.fillStyle = PALETTE.star;
    context.beginPath();
    context.arc(MINIMAP.x + STAR.x * scale, MINIMAP.y + STAR.y * scale, 4, 0, Math.PI * 2);
    context.fill();
    for (const planet of state.planets) {
      context.fillStyle = planet.scanned ? planet.color : '#5a6274';
      context.beginPath();
      context.arc(MINIMAP.x + planet.x * scale, MINIMAP.y + planet.y * scale, 3, 0, Math.PI * 2);
      context.fill();
    }
    context.fillStyle = PALETTE.base;
    context.fillRect(MINIMAP.x + BASE.x * scale - 3, MINIMAP.y + BASE.y * scale - 3, 6, 6);
    context.fillStyle = PALETTE.derelict;
    context.fillRect(MINIMAP.x + state.derelict.x * scale - 2, MINIMAP.y + state.derelict.y * scale - 2, 4, 4);
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.arc(MINIMAP.x + state.ship.x * scale, MINIMAP.y + state.ship.y * scale, 3, 0, Math.PI * 2);
    context.fill();
    for (const enemy of state.enemies) {
      context.fillStyle = enemy.boss ? '#ff2e63' : '#e5534b';
      context.beginPath();
      context.arc(MINIMAP.x + enemy.x * scale, MINIMAP.y + enemy.y * scale, enemy.boss ? 4 : 2.5, 0, Math.PI * 2);
      context.fill();
    }
    context.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    context.strokeRect(MINIMAP.x + camera.x * scale, MINIMAP.y + camera.y * scale, FIELD.width * scale, FIELD.height * scale);
    text(timeLabel(formatTime(state.missionTime)), MINIMAP.x + MINIMAP.size, MINIMAP.y + MINIMAP.size + 12, 14, PALETTE.muted, 'right');

    // Right side: the discovery log, newest first.
    context.fillStyle = 'rgba(20, 26, 44, 0.85)';
    context.fillRect(LOG_PANEL.x, LOG_PANEL.y, LOG_PANEL.width, LOG_PANEL.height);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(LOG_PANEL.x, LOG_PANEL.y, LOG_PANEL.width, LOG_PANEL.height);
    text('DISCOVERY LOG', LOG_PANEL.x + 12, LOG_PANEL.y + 22, 15, PALETTE.log, 'left');
    const entries = state.log.slice(-6).reverse();
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const y = LOG_PANEL.y + 48 + index * 26;
      text(fitText(`${formatTime(entry.t)}  ${entry.text}`, LOG_PANEL.width - 24, 13), LOG_PANEL.x + 12, y, 13, index === 0 ? PALETTE.text : PALETTE.muted, 'left');
    }

    // Bottom-left: the controls reminder.
    text('WASD / arrows: fly   Click: autopilot   E: scan   F: mine   G: wave   K: skills   P: pause', 16, FIELD.height - 16, 14, PALETTE.muted, 'left');

    // Bottom-centre: the contextual prompt for what the ship can do right now.
    // One line above the controls reminder, so the two never collide. Skipped while
    // docked: the docked panel already shows the same keys, and it would sit on the
    // panel's bottom edge.
    if (!state.docked) text(promptFor(state), FIELD.width / 2, FIELD.height - 38, 16, PALETTE.accent, 'center');

    // Mission complete banner.
    if (state.complete) {
      const winText = state.won
        ? 'MISSION COMPLETE — Wave-30 boss defeated! Endless mode continues.'
        : 'MISSION COMPLETE — 500 credits earned! Keep exploring.';
      const bannerWidth = state.won ? 640 : 520;
      context.fillStyle = 'rgba(242, 201, 76, 0.92)';
      context.fillRect(FIELD.width / 2 - bannerWidth / 2, 16, bannerWidth, 40);
      text(winText, FIELD.width / 2, 43, 18, '#1a1405', 'center');
    }
    // Low-fuel warning.
    if (!state.docked && state.ship.fuel > 0 && state.ship.fuel < state.stats.maxFuel * 0.25) {
      text('LOW FUEL — return to home base!', FIELD.width / 2, 124, 18, PALETTE.danger, 'center');
    }
    // Rebirth available: a reminder the player can prestige now.
    if (state.rebirthUnlocked && state.wave.phase === 'build' && !state.docked) {
      text(`REBIRTH READY — press K for the skill tree (x${(1 + 0.25 * state.rebirths).toFixed(2)} multipliers now)`, FIELD.width / 2, 148, 16, '#c792ea', 'center');
    }
  }

  function promptFor(state) {
    if (state.docked) return 'Docked — 1-4 to upgrade, 5 turret, 6 base, Space to undock';
    const ship = state.ship;
    for (const planet of state.planets) {
      if (!planet.scanned && Math.hypot(ship.x - planet.x, ship.y - planet.y) < 260) {
        return `Press E to scan ${planet.name}`;
      }
    }
    if (!state.derelict.scanned && Math.hypot(ship.x - state.derelict.x, ship.y - state.derelict.y) < 260) {
      return 'Press E to survey the derelict station';
    }
    for (const planet of state.planets) {
      if (planet.scanned && planet.depositLeft > 0 && Math.hypot(ship.x - planet.x, ship.y - planet.y) - planet.radius < 120) {
        return `Hold F to mine ${planet.name} (${RESOURCES[planet.resource].label})`;
      }
    }
    if (Math.hypot(ship.x - BASE.x, ship.y - BASE.y) < 260) {
      return 'Press E to dock at home base — or drift in slowly';
    }
    if (state.wave.phase === 'wave') {
      return `Wave ${state.wave.number} — defend the base!`;
    }
    if (state.wave.phase === 'build') {
      return `Press G to start Wave ${state.wave.number + 1} — or keep mining`;
    }
    return 'Fly to a planet and press E to scan it';
  }

  function drawDockedPanel(state) {
    context.fillStyle = 'rgba(5, 7, 15, 0.55)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.fillStyle = PALETTE.panel;
    context.fillRect(PANEL.x, PANEL.y, PANEL.width, PANEL.height);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(PANEL.x, PANEL.y, PANEL.width, PANEL.height);
    text('DOCKED — HOME BASE', FIELD.width / 2, PANEL.y + 48, 32, PALETTE.text, 'center');
    text('Cargo sold. Tanks full. Spend credits on ship upgrades.', FIELD.width / 2, PANEL.y + 82, 17, PALETTE.muted, 'center');
    text(`Credits: ${state.credits}`, FIELD.width / 2, PANEL.y + 112, 20, PALETTE.accent, 'center');
    text('Upgrades (press 1-4 or click):', PANEL.x + 40, PANEL.y + 152, 17, PALETTE.text, 'left');
    for (let index = 0; index < UPGRADES.length; index += 1) {
      const def = UPGRADES[index];
      const level = state.upgrades[def.key];
      const price = def.base * (level + 1);
      const y = UPGRADE_ROW.y0 + index * (UPGRADE_ROW.height + UPGRADE_ROW.gap);
      const afford = level < UPGRADE_MAX_LEVEL && state.credits >= price;
      context.fillStyle = afford ? '#1d2b22' : '#1a1e2b';
      context.fillRect(UPGRADE_ROW.x, y, UPGRADE_ROW.width, UPGRADE_ROW.height);
      context.strokeStyle = afford ? PALETTE.good : PALETTE.panelEdge;
      context.strokeRect(UPGRADE_ROW.x, y, UPGRADE_ROW.width, UPGRADE_ROW.height);
      const levelText = level >= UPGRADE_MAX_LEVEL ? 'MAX' : `Lv ${level}  —  ${price} cr`;
      text(`${index + 1}. ${def.name} — ${def.desc}`, UPGRADE_ROW.x + 12, y + 29, 17, afford || level >= UPGRADE_MAX_LEVEL ? PALETTE.text : PALETTE.muted, 'left');
      text(levelText, UPGRADE_ROW.x + UPGRADE_ROW.width - 12, y + 29, 17, level >= UPGRADE_MAX_LEVEL ? PALETTE.good : afford ? PALETTE.accent : PALETTE.muted, 'right');
    }
    // Base defense: turrets on the ring slots, and reinforcing the base itself.
    text(`Base defense — ${Math.floor(state.base.hp)}/${Math.floor(state.base.maxHp)} HP (press 5-6 or click):`, PANEL.x + 40, DEFENSE_ROW.y0 - 14, 17, PALETTE.text, 'left');
    const slotsMax = BASE_DEF.slots + Math.floor(state.skills.base / 2);
    const turretPrice = TURRET.baseCost + TURRET.costStep * state.turrets.length;
    const turretAfford = state.turrets.length < slotsMax && state.credits >= turretPrice;
    const turretY = DEFENSE_ROW.y0;
    context.fillStyle = turretAfford ? '#1d2b22' : '#1a1e2b';
    context.fillRect(DEFENSE_ROW.x, turretY, DEFENSE_ROW.width, DEFENSE_ROW.height);
    context.strokeStyle = turretAfford ? PALETTE.good : PALETTE.panelEdge;
    context.strokeRect(DEFENSE_ROW.x, turretY, DEFENSE_ROW.width, DEFENSE_ROW.height);
    const turretText = state.turrets.length >= slotsMax
      ? `Turrets ${state.turrets.length}/${slotsMax} — MAX (Base skill adds slots)`
      : `5. Defense Turret — auto-fires at raiders (${state.turrets.length}/${slotsMax} slots)`;
    text(turretText, DEFENSE_ROW.x + 12, turretY + 29, 17, turretAfford ? PALETTE.text : PALETTE.muted, 'left');
    text(state.turrets.length >= slotsMax ? 'MAX' : `${turretPrice} cr`, DEFENSE_ROW.x + DEFENSE_ROW.width - 12, turretY + 29, 17, turretAfford ? PALETTE.accent : PALETTE.muted, 'right');
    const basePrice = BASE_DEF.upgradeCost * state.base.level;
    const baseAfford = state.base.level < BASE_DEF.maxLevel && state.credits >= basePrice;
    const baseY = DEFENSE_ROW.y0 + DEFENSE_ROW.height + DEFENSE_ROW.gap;
    context.fillStyle = baseAfford ? '#1d2b22' : '#1a1e2b';
    context.fillRect(DEFENSE_ROW.x, baseY, DEFENSE_ROW.width, DEFENSE_ROW.height);
    context.strokeStyle = baseAfford ? PALETTE.good : PALETTE.panelEdge;
    context.strokeRect(DEFENSE_ROW.x, baseY, DEFENSE_ROW.width, DEFENSE_ROW.height);
    text(`6. Reinforce Base — +100 max HP, full repair (Lv ${state.base.level})`, DEFENSE_ROW.x + 12, baseY + 29, 17, baseAfford ? PALETTE.text : PALETTE.muted, 'left');
    text(state.base.level >= BASE_DEF.maxLevel ? 'MAX' : `${basePrice} cr`, DEFENSE_ROW.x + DEFENSE_ROW.width - 12, baseY + 29, 17, baseAfford ? PALETTE.accent : PALETTE.muted, 'right');
    context.fillStyle = '#1d2b22';
    context.fillRect(UNDOCK.x, UNDOCK.y, UNDOCK.width, UNDOCK.height);
    context.strokeStyle = PALETTE.good;
    context.strokeRect(UNDOCK.x, UNDOCK.y, UNDOCK.width, UNDOCK.height);
    text('Undock  (Space)', UNDOCK.x + UNDOCK.width / 2, UNDOCK.y + 29, 18, PALETTE.text, 'center');
  }

  function drawSkillPanel(state) {
    context.fillStyle = 'rgba(5, 7, 15, 0.55)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.fillStyle = PALETTE.panel;
    context.fillRect(SKILL_PANEL.x, SKILL_PANEL.y, SKILL_PANEL.width, SKILL_PANEL.height);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(SKILL_PANEL.x, SKILL_PANEL.y, SKILL_PANEL.width, SKILL_PANEL.height);
    text('SKILL TREE', FIELD.width / 2, SKILL_PANEL.y + 44, 32, PALETTE.text, 'center');
    text(`Skill points: ${state.skillPoints}  •  Rebirths: ${state.rebirths}  •  Multipliers x${(1 + 0.25 * state.rebirths).toFixed(2)}`, FIELD.width / 2, SKILL_PANEL.y + 74, 17, PALETTE.accent, 'center');
    for (let index = 0; index < SKILL_TREE.length; index += 1) {
      const def = SKILL_TREE[index];
      const level = state.skills[def.key];
      const x = SKILL_COL.x0 + index * (SKILL_COL.width + SKILL_COL.gap);
      text(`${index + 1}. ${def.name}`, x + SKILL_COL.width / 2, 196, 22, PALETTE.text, 'center');
      // The description is wider than one column, so it wraps at the first comma.
      const split = def.desc.indexOf(', ');
      if (split === -1) {
        text(def.desc, x + SKILL_COL.width / 2, 222, 14, PALETTE.muted, 'center');
      } else {
        text(def.desc.slice(0, split + 1), x + SKILL_COL.width / 2, 214, 14, PALETTE.muted, 'center');
        text(def.desc.slice(split + 2), x + SKILL_COL.width / 2, 234, 14, PALETTE.muted, 'center');
      }
      // Level pips.
      for (let pip = 0; pip < def.max; pip += 1) {
        context.fillStyle = pip < level ? PALETTE.good : '#20263a';
        context.beginPath();
        context.arc(x + 40 + pip * 40, 258, 12, 0, Math.PI * 2);
        context.fill();
        context.strokeStyle = PALETTE.panelEdge;
        context.stroke();
      }
      text(`Level ${level}/${def.max}`, x + SKILL_COL.width / 2, 292, 16, PALETTE.text, 'center');
      const afford = level < def.max && state.skillPoints >= 1;
      context.fillStyle = afford ? '#1d2b22' : '#1a1e2b';
      context.fillRect(x + 20, SKILL_BUY.y, SKILL_BUY.width, SKILL_BUY.height);
      context.strokeStyle = afford ? PALETTE.good : PALETTE.panelEdge;
      context.strokeRect(x + 20, SKILL_BUY.y, SKILL_BUY.width, SKILL_BUY.height);
      text(level >= def.max ? 'MAXED' : 'Learn  (1 pt)', x + 20 + SKILL_BUY.width / 2, SKILL_BUY.y + 27, 17, afford ? PALETTE.text : PALETTE.muted, 'center');
    }
    // Rebirth: prestige for +25% multipliers. Locked until the wave-10 boss falls.
    text('REBIRTH', FIELD.width / 2, 462, 22, '#c792ea', 'center');
    if (!state.rebirthUnlocked) {
      text('Locked — defeat the Wave-10 boss to unlock rebirth.', FIELD.width / 2, 490, 16, PALETTE.muted, 'center');
    } else {
      text(`Ready — resets wave, credits, base and turrets; keeps skills; +25% mining, attack, defense (now x${(1 + 0.25 * state.rebirths).toFixed(2)}).`, FIELD.width / 2, 490, 15, PALETTE.muted, 'center');
      const canRebirth = state.wave.phase === 'build';
      context.fillStyle = canRebirth ? '#2b1d3a' : '#1a1e2b';
      context.fillRect(REBIRTH_BUTTON.x, REBIRTH_BUTTON.y, REBIRTH_BUTTON.width, REBIRTH_BUTTON.height);
      context.strokeStyle = canRebirth ? '#c792ea' : PALETTE.panelEdge;
      context.strokeRect(REBIRTH_BUTTON.x, REBIRTH_BUTTON.y, REBIRTH_BUTTON.width, REBIRTH_BUTTON.height);
      text(canRebirth ? 'REBIRTH  (R)' : 'REBIRTH (between waves)', REBIRTH_BUTTON.x + REBIRTH_BUTTON.width / 2, REBIRTH_BUTTON.y + 29, 18, canRebirth ? PALETTE.text : PALETTE.muted, 'center');
    }
    text('K or click outside to close', FIELD.width / 2, SKILL_PANEL.y + SKILL_PANEL.height - 16, 14, PALETTE.muted, 'center');
  }

  function drawOverlayPanel(title, lines, prompt) {
    const width = 640;
    const height = 150 + lines.length * 34;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = 'rgba(5, 7, 15, 0.6)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.fillStyle = PALETTE.panel;
    context.fillRect(x, y, width, height);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(x, y, width, height);
    text(title, FIELD.width / 2, y + 70, 44, PALETTE.text, 'center');
    for (let index = 0; index < lines.length; index += 1) {
      text(lines[index], FIELD.width / 2, y + 122 + index * 34, 20, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + height - 36, 22, PALETTE.accent, 'center');
  }

  const TITLE_LINES = [
    'Survey the Solara system: scan planets, mine Helium-3, ice and rare minerals,',
    'sell the cargo at home base, build turrets and hold the base against raider waves.',
    'Bosses every 10 waves — beat the wave-30 boss to win. Skills (K) and rebirth grow you stronger.',
    '',
  ];
  const PAUSED_LINES = ['The system will wait for you.'];
  const OVER_LINES = ['', ''];

  /** Paint one frame: the world through the camera, then the HUD or a panel for the screen. */
  function draw(state, screen, best, skillOpen) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    updateCamera(state);
    context.setTransform(view.scale, 0, 0, view.scale, view.x - camera.x * view.scale, view.y - camera.y * view.scale);
    drawWorld(state);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    if (screen === SCREEN_TITLE) {
      TITLE_LINES[3] = bestLabel(best);
      drawOverlayPanel('Starfall Prospector', TITLE_LINES, 'Press Space or click to launch');
      return;
    }
    drawHud(state, skillOpen);
    if (state.docked && screen === SCREEN_PLAY) drawDockedPanel(state);
    if (skillOpen && screen === SCREEN_PLAY) drawSkillPanel(state);
    if (screen === SCREEN_PAUSED) drawOverlayPanel('Paused', PAUSED_LINES, 'Press P to resume');
    else if (screen === SCREEN_OVER) {
      OVER_LINES[0] = finalLabel(state.score);
      OVER_LINES[1] = bestLabel(best);
      const reason = state.overReason;
      const title = reason === 'base' ? 'Base Destroyed' : reason === 'ship' ? 'Ship Destroyed' : 'Stranded';
      const prompt =
        reason === 'base'
          ? 'The raiders overran home base — press Space or click to try again'
          : reason === 'ship'
            ? 'Your ship was destroyed — press Space or click to try again'
            : 'Out of fuel — press Space or click to try again';
      drawOverlayPanel(title, OVER_LINES, prompt);
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw, toLogical, toWorld };
}
