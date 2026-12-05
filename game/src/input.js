// Keyboard and pointer input. Held keys give a thrust vector; one-shot presses (start,
// pause, scan, upgrades) are queued as bit flags and taken once by the loop, so a press
// between two frames is never lost and never counted twice. A mouse click is kept as the
// last click point for the loop to read (autopilot target or a panel button).

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_SCAN = 4;
export const ACTION_UPGRADE_1 = 8;
export const ACTION_UPGRADE_2 = 16;
export const ACTION_UPGRADE_3 = 32;
export const ACTION_UPGRADE_4 = 64;
export const ACTION_WAVE = 128;
export const ACTION_SKILL = 256;
export const ACTION_REBIRTH = 512;
export const ACTION_TURRET = 1024;
export const ACTION_BASE = 2048;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const SCAN = new Set(['KeyE']);
const MINE = new Set(['KeyF']);
const WAVE = new Set(['KeyG']);
const SKILL = new Set(['KeyK']);
const REBIRTH = new Set(['KeyR']);
const UPGRADE_KEYS = new Map([
  ['Digit1', ACTION_UPGRADE_1],
  ['Digit2', ACTION_UPGRADE_2],
  ['Digit3', ACTION_UPGRADE_3],
  ['Digit4', ACTION_UPGRADE_4],
  ['Digit5', ACTION_TURRET],
  ['Digit6', ACTION_BASE],
]);

export function createInput(target) {
  let up = false;
  let down = false;
  let left = false;
  let right = false;
  let mineKey = false;
  let spaceHeld = false;
  let actions = 0;
  let click = null;

  window.addEventListener('keydown', (event) => {
    if (UP.has(event.code)) up = true;
    else if (DOWN.has(event.code)) down = true;
    else if (LEFT.has(event.code)) left = true;
    else if (RIGHT.has(event.code)) right = true;
    else if (MINE.has(event.code)) mineKey = true;
    else if (SCAN.has(event.code)) {
      if (!event.repeat) actions |= ACTION_SCAN;
    } else if (WAVE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_WAVE;
    } else if (SKILL.has(event.code)) {
      if (!event.repeat) actions |= ACTION_SKILL;
    } else if (REBIRTH.has(event.code)) {
      if (!event.repeat) actions |= ACTION_REBIRTH;
    } else if (CONFIRM.has(event.code)) {
      if (event.code === 'Space') spaceHeld = true;
      if (!event.repeat) actions |= ACTION_CONFIRM | ACTION_SCAN;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (UPGRADE_KEYS.has(event.code)) {
      if (!event.repeat) actions |= UPGRADE_KEYS.get(event.code);
    } else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (UP.has(event.code)) up = false;
    else if (DOWN.has(event.code)) down = false;
    else if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
    else if (MINE.has(event.code)) mineKey = false;
    else if (event.code === 'Space') spaceHeld = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    up = false;
    down = false;
    left = false;
    right = false;
    mineKey = false;
    spaceHeld = false;
  });
  target.addEventListener('pointerdown', (event) => {
    actions |= ACTION_CONFIRM;
    click = { clientX: event.clientX, clientY: event.clientY };
  });

  return {
    /** Thrust direction, each axis -1, 0 or 1 (diagonals are normalised by the world). */
    thrust() {
      return { x: (right ? 1 : 0) - (left ? 1 : 0), y: (down ? 1 : 0) - (up ? 1 : 0) };
    },
    /** True while F or Space is held: the mining laser fires while held. */
    mineHeld() {
      return mineKey || spaceHeld;
    },
    /** True while any thrust key is held. */
    thrusting() {
      return up || down || left || right;
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The last click point (client pixels), or null when there was none since the last call. */
    takeClick() {
      const taken = click;
      click = null;
      return taken;
    },
  };
}
