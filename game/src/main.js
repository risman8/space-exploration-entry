// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The
// game moves between four screens: title, play, paused and game over; docking opens the
// upgrade panel over the play screen.
//
// ?seed=N fixes the star system. ?shot=map|mining|log|asteroid (with &seed=N) stages that
// scene instead of running the loop, paints it twice and sets window.__shotReady.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import {
  EVENT_COMPLETE, EVENT_DOCK, EVENT_MINING, EVENT_OVER, EVENT_SCAN, EVENT_SOLD,
  EVENT_UNDOCK, EVENT_UPGRADE, createWorld,
} from './world.js';
import {
  ACTION_CONFIRM, ACTION_PAUSE, ACTION_SCAN, ACTION_UPGRADE_1, ACTION_UPGRADE_2,
  ACTION_UPGRADE_3, ACTION_UPGRADE_4, createInput,
} from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, upgradeButtonAt } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;
const IDLE = { thrustX: 0, thrustY: 0, mine: false };

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

// A tiny WebAudio synth for scan, mining, sale and dock cues. Everything is guarded: in a
// headless run (or a browser with sound off) the game must keep working with no audio.
let audio = null;
function ensureAudio() {
  if (audio !== null) return audio;
  try {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    audio = Ctor ? new Ctor() : null;
  } catch {
    audio = null;
  }
  return audio;
}
function beep(freq, seconds, type, volume, delay) {
  const ctx = ensureAudio();
  if (ctx === null) return;
  try {
    const start = ctx.currentTime + (delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(volume || 0.06, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + seconds);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + seconds);
  } catch {
    // Sound is decoration: never let it break the game.
  }
}
function playEvents(events) {
  if (events & EVENT_SCAN) {
    beep(880, 0.12, 'sine', 0.07);
    beep(1318, 0.16, 'sine', 0.06, 0.1);
  }
  if (events & EVENT_DOCK) beep(220, 0.25, 'triangle', 0.08);
  if (events & EVENT_SOLD) {
    beep(660, 0.1, 'square', 0.04);
    beep(880, 0.1, 'square', 0.04, 0.09);
    beep(1108, 0.16, 'square', 0.04, 0.18);
  }
  if (events & EVENT_UPGRADE) beep(523, 0.12, 'triangle', 0.07);
  if (events & EVENT_COMPLETE) {
    beep(523, 0.14, 'sine', 0.07);
    beep(659, 0.14, 'sine', 0.07, 0.12);
    beep(784, 0.14, 'sine', 0.07, 0.24);
    beep(1046, 0.3, 'sine', 0.07, 0.36);
  }
  if (events & EVENT_OVER) {
    beep(392, 0.3, 'sawtooth', 0.05);
    beep(196, 0.5, 'sawtooth', 0.05, 0.25);
  }
}

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let mineTick = 0;

  // Screen readers (and anyone watching the page's text) hear the screen changes.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    world.reset();
    accumulator = 0;
    mineTick = 0;
    screen = SCREEN_PLAY;
    announce('Playing. Scan planets, mine resources, sell at home base. Reach 500 credits.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    if (world.state.score > best) {
      best = world.state.score;
      saveBest(best);
    }
    announce(`Stranded. Score ${world.state.score}. Best ${best}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_CONFIRM) {
      ensureAudio();
      if (screen === SCREEN_TITLE || screen === SCREEN_OVER) startGame();
      else if (screen === SCREEN_PLAY && world.state.docked) {
        const events = world.undock();
        playEvents(events);
        announce('Undocked.');
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
    if (actions & ACTION_PAUSE) {
      if (screen === SCREEN_PLAY) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (screen === SCREEN_PAUSED) {
        screen = SCREEN_PLAY;
        announce('Playing.');
      }
    }
    if (screen === SCREEN_PLAY && !world.state.docked) {
      if (actions & ACTION_SCAN) {
        // E near the base docks; anywhere else it scans the nearest unscanned body.
        const events = world.tryDock() || world.tryScan();
        if (events & EVENT_SCAN) {
          playEvents(events);
          announce('Scan complete. Check the discovery log.');
        } else if (events & EVENT_DOCK) {
          playEvents(events);
          announce('Docked. Cargo sold, tanks refuelled. Press 1-4 to upgrade.');
        }
      }
    }
    if (screen === SCREEN_PLAY && world.state.docked) {
      let bought = 0;
      if (actions & ACTION_UPGRADE_1) bought = world.buyUpgrade(0);
      else if (actions & ACTION_UPGRADE_2) bought = world.buyUpgrade(1);
      else if (actions & ACTION_UPGRADE_3) bought = world.buyUpgrade(2);
      else if (actions & ACTION_UPGRADE_4) bought = world.buyUpgrade(3);
      if (bought) playEvents(bought);
    }
  }

  function handleClick() {
    const click = input.takeClick();
    if (click === null || screen !== SCREEN_PLAY) return;
    if (world.state.docked) {
      const logical = renderer.toLogical(click.clientX, click.clientY);
      const hit = upgradeButtonAt(logical.x, logical.y);
      if (hit === null) return;
      if (hit.type === 'upgrade') {
        const bought = world.buyUpgrade(hit.index);
        if (bought) playEvents(bought);
      } else {
        const events = world.undock();
        playEvents(events);
        announce('Undocked.');
      }
      return;
    }
    // Clicking open space sets the autopilot: the ship flies to that point by itself.
    const target = renderer.toWorld(click.clientX, click.clientY);
    world.setAutopilot(target.x, target.y);
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      world.step(STEP, IDLE, true);
      return;
    }
    if (input.thrusting()) world.clearAutopilot();
    const thrust = input.thrust();
    const events = world.step(STEP, { thrustX: thrust.x, thrustY: thrust.y, mine: input.mineHeld() }, false);
    if (events & EVENT_MINING) {
      mineTick -= STEP;
      if (mineTick <= 0) {
        mineTick = 0.3;
        beep(120, 0.08, 'square', 0.025);
      }
    }
    if (events & (EVENT_SCAN | EVENT_DOCK | EVENT_SOLD | EVENT_UPGRADE | EVENT_COMPLETE)) playEvents(events);
    if (events & EVENT_DOCK) announce('Docked. Cargo sold, tanks refuelled. Press 1-4 to upgrade.');
    if (events & EVENT_COMPLETE) announce('Mission complete! 500 credits earned. Keep exploring.');
    if (events & EVENT_OVER) endGame();
    else if (events & EVENT_UNDOCK) announce('Undocked.');
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    handleClick();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, best);
  }

  // Leaving the tab pauses a running game rather than letting the ship drift unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Starfall Prospector. Press Space or click to launch.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
