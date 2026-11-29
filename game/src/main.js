// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s
// steps (several in a slow frame, none in a fast one), and the renderer paints what is
// there. The game moves between four screens: title, play, paused and win. The toolbar
// and overlays are DOM; the yard itself is canvas.
//
// ?seed=N fixes the random stream. ?shot=cover|build|flight|win (with &seed=N) stages
// that scene instead of running the loop, paints it twice and sets window.__shotReady
// for a screenshot.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import {
  EVENT_BOOM, EVENT_BREAK, EVENT_HARD_HIT, EVENT_KNOCKDOWN, EVENT_STAR,
  MODE_FREE, MODE_KNOCK, MODE_STAR, TOOLS, TOOL_BOMB, TOOL_ERASE, TOOL_GRAB,
  TOOL_PLANK,
} from './world.js';
import { createWorld } from './world.js';
import {
  ACTION_CANNON, ACTION_CLEAR, ACTION_CONFIRM, ACTION_MOON, ACTION_MUTE,
  ACTION_PAUSE, createInput,
} from './input.js';
import { toolBehaviour } from './input.js';
import { createAudio } from './audio.js';
import { createEffects } from './effects.js';
import {
  SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE, SCREEN_WIN, createRenderer,
} from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped. */
const MAX_FRAME = 0.25;

const TOOL_LABELS = {
  block: ['Wood block', '1'],
  steel: ['Steel block', '2'],
  plank: ['Plank', '3'],
  ball: ['Ball', '4'],
  wheel: ['Wheel', '5'],
  wrecker: ['Wrecking ball', '6'],
  bomb: ['Bomb', '7'],
  grab: ['Grab', '8'],
  erase: ['Erase', '9'],
};

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const toolbar = document.getElementById('toolbar');
const titleOverlay = document.getElementById('title');
const winOverlay = document.getElementById('win');
const winScore = document.getElementById('winScore');
const winTitle = document.getElementById('winTitle');

const random = createRandom(seed);
const world = createWorld(random);
const audio = createAudio();
const effects = createEffects(random);
const input = createInput(canvas, (tool) => {
  world.setTool(tool);
  syncToolbar();
  audio.unlock();
});
const renderer = createRenderer(canvas, input);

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

// The toolbar is built from the tool list so a new tool is one entry in world.js.
const toolButtons = new Map();
for (const tool of TOOLS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tool';
  button.dataset.tool = tool;
  const [label, key] = TOOL_LABELS[tool];
  button.innerHTML = `<span class="tool-name">${label}</span><span class="tool-key">${key}</span>`;
  button.addEventListener('click', () => {
    world.setTool(tool);
    syncToolbar();
    audio.unlock();
  });
  toolbar.appendChild(button);
  toolButtons.set(tool, button);
}

function actionButton(id, label, hint, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tool action';
  button.id = id;
  button.innerHTML = `<span class="tool-name">${label}</span><span class="tool-key">${hint}</span>`;
  button.addEventListener('click', () => { onClick(); audio.unlock(); });
  toolbar.appendChild(button);
  return button;
}

const moonButton = actionButton('moonBtn', 'Moon gravity', 'G', () => world.toggleMoon());
const muteButton = actionButton('muteBtn', audio.muted ? 'Unmute' : 'Mute', 'M', () => {
  const muted = audio.toggleMute();
  muteButton.querySelector('.tool-name').textContent = muted ? 'Unmute' : 'Mute';
});
const clearButton = actionButton('clearBtn', 'Clear yard', 'C', () => {
  world.reset(world.state.mode);
});
const cannonButton = actionButton('cannonBtn', 'Fire cannon', 'F', () => {
  world.fireCannon();
});

/** Only touch the toolbar DOM when something actually changed (called every frame). */
const toolbarCache = { tool: '', mode: '', moon: null, balls: -1 };
function syncToolbar() {
  const s = world.state;
  if (toolbarCache.tool !== s.tool) {
    toolbarCache.tool = s.tool;
    for (const [tool, button] of toolButtons) {
      button.classList.toggle('active', s.tool === tool);
    }
  }
  if (toolbarCache.mode !== s.mode) {
    toolbarCache.mode = s.mode;
    cannonButton.classList.toggle('hidden', s.mode !== MODE_KNOCK);
  }
  if (toolbarCache.moon !== s.moon) {
    toolbarCache.moon = s.moon;
    moonButton.querySelector('.tool-name').textContent = s.moon ? 'Earth gravity' : 'Moon gravity';
  }
}

function showTitle() {
  titleOverlay.classList.remove('hidden');
  winOverlay.classList.add('hidden');
}

function hideOverlays() {
  titleOverlay.classList.add('hidden');
  winOverlay.classList.add('hidden');
}

function showWin() {
  winTitle.textContent = world.state.winText || 'YOU WIN!';
  winScore.textContent = `Score ${world.state.score} — best ${Math.max(readBest(), world.state.score)}`;
  winOverlay.classList.remove('hidden');
}

document.querySelectorAll('#title [data-mode]').forEach((button) => {
  button.addEventListener('click', () => {
    audio.unlock();
    startMode(button.dataset.mode);
  });
});
document.getElementById('winAgain').addEventListener('click', () => {
  audio.unlock();
  startMode(world.state.mode);
});
document.getElementById('winMenu').addEventListener('click', () => {
  audio.unlock();
  toTitle();
});

let screen = SCREEN_TITLE;
let best = readBest();
let wonAnnounced = false;

function startMode(mode) {
  world.reset(mode);
  wonAnnounced = false;
  hideOverlays();
  syncToolbar();
  screen = SCREEN_PLAY;
  status.textContent = `Playing ${mode === MODE_STAR ? 'Reach the Star' : mode === MODE_KNOCK ? 'Knockdown' : 'Free Build'}.`;
}

function toTitle() {
  world.startAmbient();
  wonAnnounced = false;
  showTitle();
  syncToolbar();
  screen = SCREEN_TITLE;
  status.textContent = 'Tumbleyard. Pick a mode to play.';
}

function runShot(name) {
  const scene = stageShot(name, world);
  best = Math.max(readBest(), scene.best);
  world.state.best = best;
  syncToolbar();
  if (scene.screen === SCREEN_WIN) {
    hideOverlays();
    winTitle.textContent = world.state.winText || 'YOU WIN!';
    winScore.textContent = `Score ${world.state.score} — best ${best}`;
    winOverlay.classList.remove('hidden');
  } else {
    hideOverlays();
  }
  let painted = 0;
  function paint() {
    renderer.draw(world, effects, scene.screen, best, scene.pointer);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  let accumulator = 0;
  let last = performance.now();
  let plankDragging = false;

  function announce(message) {
    status.textContent = message;
  }

  /** Turn the world's event flags into sound, dust and shake. */
  function react(events) {
    const physics = world.physics;
    if (events & EVENT_BREAK) {
      audio.snap();
    }
    if (events & EVENT_BOOM) {
      audio.boom();
      effects.addShake(9);
      if (world.lastBlast) effects.blast(world.lastBlast.x, world.lastBlast.y);
    }
    if (events & EVENT_STAR || events & EVENT_KNOCKDOWN) {
      audio.win();
      effects.addShake(5);
    }
    // Ground dust where parts landed hard this step.
    let loudest = 0;
    for (const p of physics.particles) {
      if (!p.active || p.lastImpact <= 200) continue;
      effects.impactDust(p.x, p.y + p.radius, p.lastImpact);
      if (p.lastImpact > loudest) loudest = p.lastImpact;
      p.lastImpact = 0;
    }
    if (loudest > 0) {
      audio.thud(loudest / 700);
      if (loudest > 620) effects.addShake(4);
    }
  }

  function handlePointer() {
    const pointer = input.takePointer();
    if (screen !== SCREEN_PLAY) {
      if (pointer.freshUp) {
        world.releaseGrabbed();
        world.cancelPlank();
      }
      return;
    }
    if (!input.inField(pointer) && !pointer.down) return;
    const tool = world.state.tool;
    const behaviour = toolBehaviour(tool);
    if (behaviour === 'drag' && tool === TOOL_PLANK) {
      if (pointer.freshDown) {
        world.startPlank(pointer.x, pointer.y);
        plankDragging = true;
      } else if (pointer.freshUp && plankDragging) {
        world.finishPlank(pointer.x, pointer.y);
        plankDragging = false;
      }
      return;
    }
    if (behaviour === 'drag' && tool === TOOL_GRAB) {
      if (pointer.freshDown) world.grabAt(pointer.x, pointer.y);
      if (pointer.freshUp) world.releaseGrabbed();
      return;
    }
    if (pointer.freshDown) {
      audio.unlock();
      const events = world.useTool(pointer.x, pointer.y);
      if (events & EVENT_BOOM) react(events);
    }
    if (pointer.down && tool === TOOL_ERASE) {
      world.eraseAt(pointer.x, pointer.y);
    }
  }

  function handleActions() {
    const actions = input.takeActions();
    if (actions & ACTION_MUTE) {
      const muted = audio.toggleMute();
      muteButton.querySelector('.tool-name').textContent = muted ? 'Unmute' : 'Mute';
      announce(muted ? 'Muted.' : 'Sound on.');
    }
    if (actions & ACTION_MOON && screen === SCREEN_PLAY) world.toggleMoon();
    if (actions & ACTION_CLEAR && screen === SCREEN_PLAY) world.reset(world.state.mode);
    if (actions & ACTION_CANNON && screen === SCREEN_PLAY) world.fireCannon();
    if (actions & ACTION_CONFIRM && screen === SCREEN_TITLE) startMode(MODE_FREE);
    else if (actions & ACTION_CONFIRM && screen === SCREEN_WIN) startMode(world.state.mode);
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
  }

  function step() {
    const pointer = input.peekPointer();
    const events = world.step(STEP, pointer.down ? pointer : null);
    react(events);
    if (world.state.won && !wonAnnounced) {
      wonAnnounced = true;
      screen = SCREEN_WIN;
      showWin();
      if (world.state.score > best) {
        best = world.state.score;
        saveBest(best);
      }
      announce(`${world.state.winText} Score ${world.state.score}.`);
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    handlePointer();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY || screen === SCREEN_WIN) {
      while (accumulator >= STEP && screen !== SCREEN_PAUSED) {
        step();
        accumulator -= STEP;
        if (screen === SCREEN_PAUSED) break;
      }
    } else {
      accumulator = 0;
    }
    effects.step(STEP);
    const pointer = screen === SCREEN_PLAY ? input.peekPointer() : null;
    renderer.draw(world, effects, screen, best, pointer);
    syncToolbar();
  }

  // Leaving the tab pauses a running game rather than letting it collapse unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  world.startAmbient();
  showTitle();
  syncToolbar();
  announce('Tumbleyard. Pick a mode to play.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
