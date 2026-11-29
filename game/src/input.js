// Keyboard and pointer input. Held keys give one-shot actions as bit flags, taken once by
// the loop so a press between two frames is never lost and never counted twice. The pointer
// reports field coordinates (the canvas maps its own box to the 1280x720 field) and whether
// it is down, so the world can drag, draw and place with it.
import { FIELD } from './config.js';
import { TOOLS, TOOL_BOMB, TOOL_ERASE, TOOL_GRAB, TOOL_PLANK, TOOL_WRECKER } from './world.js';

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_MUTE = 4;
export const ACTION_MOON = 8;
export const ACTION_CLEAR = 16;
export const ACTION_CANNON = 32;

const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const MUTE = new Set(['KeyM']);
const MOON = new Set(['KeyG']);
const CLEAR = new Set(['KeyC']);
const CANNON = new Set(['KeyF']);
const TOOL_KEYS = {
  Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4,
  Digit6: 5, Digit7: 6, Digit8: 7, Digit9: 8,
};

export function createInput(canvas, onTool) {
  let actions = 0;
  let pointer = { x: 0, y: 0, down: false, freshDown: false, freshUp: false };
  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;

  /** The renderer tells input how the field maps onto the canvas box. */
  function setView(viewScale, viewX, viewY) {
    scale = viewScale;
    offsetX = viewX;
    offsetY = viewY;
  }

  function toField(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) * (canvas.width / rect.width) - offsetX) / scale,
      y: ((clientY - rect.top) * (canvas.height / rect.height) - offsetY) / scale,
    };
  }

  function inField(p) {
    return p.x >= 0 && p.x <= FIELD.width && p.y >= 0 && p.y <= FIELD.height;
  }

  window.addEventListener('keydown', (event) => {
    if (TOOL_KEYS[event.code] !== undefined) {
      onTool(TOOLS[TOOL_KEYS[event.code]]);
      return;
    }
    if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (MUTE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MUTE;
    } else if (MOON.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MOON;
    } else if (CLEAR.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CLEAR;
    } else if (CANNON.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CANNON;
    } else {
      return;
    }
    event.preventDefault();
  });

  canvas.addEventListener('pointerdown', (event) => {
    const p = toField(event.clientX, event.clientY);
    pointer.x = p.x;
    pointer.y = p.y;
    pointer.down = true;
    pointer.freshDown = true;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointers (headless tests) have nothing to capture.
    }
    event.preventDefault();
  });
  canvas.addEventListener('pointermove', (event) => {
    const p = toField(event.clientX, event.clientY);
    pointer.x = p.x;
    pointer.y = p.y;
  });
  canvas.addEventListener('pointerup', (event) => {
    const p = toField(event.clientX, event.clientY);
    pointer.x = p.x;
    pointer.y = p.y;
    pointer.down = false;
    pointer.freshUp = true;
    event.preventDefault();
  });
  canvas.addEventListener('pointercancel', () => {
    pointer.down = false;
    pointer.freshUp = true;
  });
  // A pointer released while the tab is hidden never sends pointerup.
  window.addEventListener('blur', () => {
    pointer.down = false;
    pointer.freshUp = true;
  });

  return {
    setView,
    toField,
    inField,
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The pointer since the last call: position, held state, and edge flags. */
    takePointer() {
      const taken = pointer;
      pointer = { x: taken.x, y: taken.y, down: taken.down, freshDown: false, freshUp: false };
      return taken;
    },
    peekPointer() {
      return pointer;
    },
  };
}

/** Which tools place on click, which drag, and which act on release. */
export function toolBehaviour(tool) {
  if (tool === TOOL_PLANK) return 'drag';
  if (tool === TOOL_GRAB) return 'drag';
  if (tool === TOOL_WRECKER) return 'click';
  if (tool === TOOL_BOMB) return 'click';
  if (tool === TOOL_ERASE) return 'click';
  return 'click';
}
