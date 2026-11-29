// The game's rules and state, with no drawing and no browser in it: the sandbox, the tools,
// the two challenges, the score and the events the loop reacts to. step() advances one fixed
// step and returns what happened as bit flags, so the caller can react without the world
// knowing about screens or sound. Nothing here allocates after createWorld returns.
import {
  BALL,
  BLOCK,
  BOMB,
  FIELD,
  KNOCKDOWN,
  PLANK,
  SCORE,
  STAR,
  STEP,
  SUBSTEPS,
  TITLE_AMBIENT_SECONDS,
  WHEEL,
  WRECKER,
} from './config.js';
import { MAT_STEEL, MAT_WOOD, createPhysics } from './physics.js';

export const TOOL_BLOCK = 'block';
export const TOOL_STEEL = 'steel';
export const TOOL_PLANK = 'plank';
export const TOOL_BALL = 'ball';
export const TOOL_WHEEL = 'wheel';
export const TOOL_WRECKER = 'wrecker';
export const TOOL_BOMB = 'bomb';
export const TOOL_GRAB = 'grab';
export const TOOL_ERASE = 'erase';

export const TOOLS = [
  TOOL_BLOCK, TOOL_STEEL, TOOL_PLANK, TOOL_BALL, TOOL_WHEEL,
  TOOL_WRECKER, TOOL_BOMB, TOOL_GRAB, TOOL_ERASE,
];

export const MODE_FREE = 'free';
export const MODE_STAR = 'star';
export const MODE_KNOCK = 'knock';

export const EVENT_BREAK = 1;
export const EVENT_HARD_HIT = 2;
export const EVENT_BOOM = 4;
export const EVENT_STAR = 8;
export const EVENT_KNOCKDOWN = 16;
export const EVENT_SCORE = 32;

/** A placed block snaps to this grid so towers stack neatly. */
const GRID = 16;
/** The player may not build above this line (the crane lives there). */
const BUILD_TOP = 70;
/** Seconds a fresh collapse must keep moving before its points are banked. */
const COLLAPSE_SETTLE = 0.8;

function snap(v) {
  return Math.round(v / GRID) * GRID;
}

function clampBuild(x, y) {
  return {
    x: Math.min(FIELD.width - BLOCK.size / 2 - 4, Math.max(BLOCK.size / 2 + 4, x)),
    y: Math.min(FIELD.groundY - BLOCK.size / 2 - 2, Math.max(BUILD_TOP + BLOCK.size / 2, y)),
  };
}

export function createWorld(random) {
  const physics = createPhysics(random);
  const state = {
    mode: MODE_FREE,
    tool: TOOL_BLOCK,
    score: 0,
    best: 0,
    parts: 0,
    height: 0,
    moon: false,
    muted: false,
    won: false,
    winText: '',
    ballsLeft: 0,
    elapsed: 0,
    /** True while the title screen's ambient demo is running. */
    ambient: true,
    /** Message shown under the toolbar (hints, refusals). */
    hint: '',
    hintTimer: 0,
  };
  /** The wrecking ball, when hung: { body, ball, anchor } or null. */
  let wrecker = null;
  /** The plank being dragged: { x1, y1 } or null. */
  let plankStart = null;
  /** The particle the grab tool holds, or -1. */
  let grabbed = -1;
  /** The knockdown tower's blocks, for the topple check. */
  let knockBlocks = [];
  /** Cannon shells in flight (body indices): they detonate on impact with the tower. */
  let cannonShells = [];
  /** Highest block of the knockdown tower at setup, for the topple check. */
  let knockTopStart = 0;
  /** Collapse scoring: blocks that fell this burst, and when the burst started. */
  let falling = new Set();
  let burstStart = -1;
  /** The last bomb blast, read by the renderer for its flash ring. */
  let lastBlast = null;

  function setHint(text, seconds) {
    state.hint = text;
    state.hintTimer = seconds;
  }

  function addScore(points, silent) {
    state.score += points;
    return silent ? 0 : EVENT_SCORE;
  }

  /** Build the red knockdown tower: a single tall column on the right. It stands
   * perfectly level until a cannon ball takes it down. */
  function buildKnockdownTower() {
    knockBlocks = [];
    const { baseX, floors, cols } = KNOCKDOWN;
    for (let f = 0; f < floors; f += 1) {
      for (let c = 0; c < cols; c += 1) {
        const x = baseX + c * BLOCK.size;
        const y = FIELD.groundY - BLOCK.size / 2 - f * BLOCK.size;
        const body = physics.addBlock(x, y, BLOCK.size, MAT_WOOD);
        if (body >= 0) knockBlocks.push(body);
      }
    }
    knockTopStart = FIELD.groundY - floors * BLOCK.size;
  }

  /** A starter yard for free play: a small hut, a plank bridge and a few balls. */
  function buildStarterYard() {
    physics.addBlock(220, FIELD.groundY - BLOCK.size / 2, BLOCK.size, MAT_WOOD);
    physics.addBlock(284, FIELD.groundY - BLOCK.size / 2, BLOCK.size, MAT_WOOD);
    physics.addBlock(252, FIELD.groundY - BLOCK.size - BLOCK.size / 2, BLOCK.size, MAT_WOOD);
    physics.addPlank(180, FIELD.groundY - BLOCK.size * 2 - 8, 324, FIELD.groundY - BLOCK.size * 2 - 8, MAT_WOOD);
    physics.addBall(420, FIELD.groundY - 120);
    physics.addWheel(520, FIELD.groundY - 60);
  }

  /** The title screen's ambient yard: a squat tower that stands, with balls and a
   * wheel rolling around it. (A taller tower would give way in under a second and
   * leave the backdrop a pile for the rest of the loop.) */
  function buildAmbientYard() {
    for (let f = 0; f < 2; f += 1) {
      physics.addBlock(300, FIELD.groundY - BLOCK.size / 2 - f * BLOCK.size, BLOCK.size, MAT_WOOD);
      physics.addBlock(364, FIELD.groundY - BLOCK.size / 2 - f * BLOCK.size, BLOCK.size, MAT_WOOD);
    }
    physics.addBall(560, 200);
    physics.addBall(640, 120);
    physics.addWheel(760, FIELD.groundY - 80);
  }

  function reset(mode) {
    physics.reset();
    wrecker = null;
    plankStart = null;
    grabbed = -1;
    knockBlocks = [];
    cannonShells = [];
    falling = new Set();
    burstStart = -1;
    lastBlast = null;
    state.mode = mode || MODE_FREE;
    state.score = 0;
    state.parts = 0;
    state.height = 0;
    state.moon = false;
    state.won = false;
    state.winText = '';
    state.ballsLeft = state.mode === MODE_KNOCK ? KNOCKDOWN.balls : 0;
    state.elapsed = 0;
    state.ambient = false;
    setHint(
      state.mode === MODE_STAR
        ? 'Build a tower tall enough to touch the golden star!'
        : state.mode === MODE_KNOCK
          ? 'Topple the red tower — you have 3 cannon balls. Click the cannon to fire.'
          : 'Build anything. Then break it.',
      5,
    );
    if (state.mode === MODE_KNOCK) buildKnockdownTower();
    else if (state.mode === MODE_FREE) buildStarterYard();
  }

  function startAmbient() {
    physics.reset();
    wrecker = null;
    plankStart = null;
    grabbed = -1;
    knockBlocks = [];
    cannonShells = [];
    falling = new Set();
    state.mode = MODE_FREE;
    state.ambient = true;
    state.elapsed = 0;
    state.score = 0;
    state.won = false;
    buildAmbientYard();
  }

  // ---- tools ----

  function placeBlock(x, y, material) {
    const at = clampBuild(snap(x), snap(y));
    const body = physics.addBlock(at.x, at.y, BLOCK.size, material);
    if (body < 0) { setHint('Yard is full — erase something first.', 2); return 0; }
    state.parts += 1;
    return addScore(BLOCK.placePoints);
  }

  function placeBall(x, y) {
    const body = physics.addBall(x, Math.max(60, y));
    if (body < 0) { setHint('Yard is full — erase something first.', 2); return 0; }
    state.parts += 1;
    return addScore(BALL.placePoints);
  }

  function placeWheel(x, y) {
    const body = physics.addWheel(x, Math.max(60, y));
    if (body < 0) { setHint('Yard is full — erase something first.', 2); return 0; }
    state.parts += 1;
    return addScore(WHEEL.placePoints);
  }

  function startPlank(x, y) {
    plankStart = { x, y };
  }

  function finishPlank(x, y) {
    if (plankStart === null) return 0;
    const body = physics.addPlank(plankStart.x, plankStart.y, x, y, MAT_WOOD);
    plankStart = null;
    if (body < 0) { setHint('Planks run 50–260 px long. Try a shorter span.', 2); return 0; }
    state.parts += 1;
    return addScore(PLANK.placePoints);
  }

  function cancelPlank() {
    plankStart = null;
  }

  /** Hang the wrecking ball from the crane, or swing the one that is hung. */
  function hangWrecker(x, y) {
    if (wrecker !== null) {
      physics.moveWreckerAnchor(wrecker.anchor, Math.min(FIELD.width - 60, Math.max(60, x)), WRECKER.anchorY);
      return 0;
    }
    const w = physics.addWrecker(WRECKER.anchorX, WRECKER.anchorY, x, Math.min(y, FIELD.groundY - 120));
    if (w === null) { setHint('Yard is full — erase something first.', 2); return 0; }
    wrecker = w;
    state.parts += 1;
    return 0;
  }

  function dropWrecker() {
    if (wrecker === null) return 0;
    // Cut the chain: the ball keeps its swing as a free heavy ball.
    const ball = wrecker.ball;
    const p = physics.particles[ball];
    physics.constraints.forEach((c) => {
      if (c.active && c.body === wrecker.body) c.active = false;
    });
    physics.particles.forEach((q) => {
      if (q.active && q.body === wrecker.body && q.kind === 'chain') q.active = false;
    });
    p.kind = 'wreckball';
    p.radius = WRECKER.radius;
    wrecker = null;
    return 0;
  }

  function detonate(x, y) {
    const hit = physics.explode(x, y, BOMB.radius, BOMB.kick);
    lastBlast = { x, y, radius: BOMB.radius, age: 0 };
    if (hit === 0) setHint('Nothing in range — aim at the structure.', 1.5);
    return hit > 0 ? EVENT_BOOM : 0;
  }

  function eraseAt(x, y) {
    const body = physics.bodyAt(x, y, 46);
    if (body < 0) return 0;
    if (wrecker !== null && body === wrecker.body) wrecker = null;
    physics.removeBody(body);
    state.parts = Math.max(0, state.parts - 1);
    return 0;
  }

  function grabAt(x, y) {
    grabbed = physics.nearestParticle(x, y, 60);
    return 0;
  }

  function dragGrabbed(x, y) {
    if (grabbed >= 0) physics.dragParticle(grabbed, x, y, 0.35);
  }

  function releaseGrabbed() {
    grabbed = -1;
  }

  /** A click with the current tool: returns event flags. */
  function useTool(x, y) {
    switch (state.tool) {
      case TOOL_BLOCK: return placeBlock(x, y, MAT_WOOD);
      case TOOL_STEEL: return placeBlock(x, y, MAT_STEEL);
      case TOOL_BALL: return placeBall(x, y);
      case TOOL_WHEEL: return placeWheel(x, y);
      case TOOL_WRECKER: return hangWrecker(x, y);
      case TOOL_BOMB: return detonate(x, y);
      case TOOL_ERASE: return eraseAt(x, y);
      case TOOL_GRAB: return grabAt(x, y);
      default: return 0;
    }
  }

  /** Fire one cannon ball at the knockdown tower (knock mode only). */
  function fireCannon() {
    if (state.mode !== MODE_KNOCK || state.ballsLeft <= 0 || state.won) return 0;
    state.ballsLeft -= 1;
    const body = physics.addBall(120, FIELD.groundY - 200);
    if (body < 0) return 0;
    const p = physics.particles[physics.bodies[body].particles[0]];
    // A cannonball is dense, not a toy ball: a light ball bounces off the tower
    // (mass 1.4 against a 16-mass tower) and never topples it. Give it the
    // wrecking ball's density so the impact moves the blocks, not just itself.
    p.invMass = 1 / WRECKER.density;
    // A fast throw from the left, aimed low into the tower's base: knocking the base
    // out brings the whole column down. An arcing shot only clips the top block,
    // which the tower shrugs off, and a flat shot hits the dirt short of the tower.
    // (Screen y runs down, so a downward throw is py LESS than y; the displacement
    // is per substep, so it uses STEP / SUBSTEPS.)
    p.px = p.x - (2400 * STEP) / SUBSTEPS;
    p.py = p.y - (250 * STEP) / SUBSTEPS;
    cannonShells.push(body);
    state.parts += 1;
    return 0;
  }

  /** A cannon shell that touches the tower (or the dirt) detonates on the spot: a
   * single ballistic impact only nudges one block in this engine, but a blast
   * throws the whole column apart, which is what topples it. */
  function checkShells() {
    if (cannonShells.length === 0) return 0;
    let events = 0;
    const remaining = [];
    for (const bi of cannonShells) {
      const c = physics.bodyCentre(bi);
      if (c === null) continue;
      let hit = c.y >= FIELD.groundY - 18;
      if (!hit) {
        for (const kb of knockBlocks) {
          const kc = physics.bodyCentre(kb);
          if (kc !== null && Math.hypot(c.x - kc.x, c.y - kc.y) < 78) { hit = true; break; }
        }
      }
      if (hit) {
        events |= detonate(c.x, c.y);
        physics.removeBody(bi);
      } else {
        remaining.push(bi);
      }
    }
    cannonShells = remaining;
    return events;
  }

  function toggleMoon() {
    state.moon = !state.moon;
    physics.setMoon(state.moon);
    setHint(state.moon ? 'Moon gravity — everything floats!' : 'Earth gravity restored.', 2);
    return 0;
  }

  // ---- challenges ----

  function checkStar() {
    if (state.mode !== MODE_STAR || state.won) return 0;
    const top = physics.topmostY();
    if (top <= STAR.y + STAR.radius) {
      state.won = true;
      state.winText = 'STAR REACHED!';
      return addScore(SCORE.starTouch) | EVENT_STAR;
    }
    return 0;
  }

  function checkKnockdown() {
    if (state.mode !== MODE_KNOCK || state.won || knockBlocks.length === 0) return 0;
    let standing = 0;
    let topY = FIELD.groundY;
    for (const bi of knockBlocks) {
      const c = physics.bodyCentre(bi);
      if (c === null) continue;
      standing += 1;
      if (c.y < topY) topY = c.y;
    }
    // Toppled: the tower's top has dropped a full block-height, or most of it is gone.
    if (standing < knockBlocks.length * 0.4 || topY > knockTopStart + KNOCKDOWN.toppleDrop) {
      state.won = true;
      state.winText = 'TOWER TOPPLED!';
      return addScore(SCORE.knockdown) | EVENT_KNOCKDOWN;
    }
    return 0;
  }

  /** Bank collapse points once the burst has settled: blocks that fell earn their points. */
  function bankCollapse() {
    if (falling.size === 0 || burstStart < 0) return 0;
    if (state.elapsed - burstStart < COLLAPSE_SETTLE) return 0;
    const points = falling.size * SCORE.collapseBlock;
    falling = new Set();
    burstStart = -1;
    return addScore(points);
  }

  /**
   * One fixed step. `pointer` is { x, y, down } in field coordinates, or null. Returns
   * event flags for sounds, dust and the camera.
   */
  function step(dt, pointer) {
    let events = 0;
    state.elapsed += dt;
    if (state.hintTimer > 0) {
      state.hintTimer -= dt;
      if (state.hintTimer <= 0) state.hint = '';
    }
    if (lastBlast !== null) {
      lastBlast.age += dt;
      if (lastBlast.age > 0.6) lastBlast = null;
    }

    if (pointer !== null && pointer.down && state.tool === TOOL_GRAB) dragGrabbed(pointer.x, pointer.y);
    if (pointer !== null && pointer.down && state.tool === TOOL_PLANK && plankStart !== null) {
      // Live preview: nothing to simulate, the renderer draws the ghost plank.
    }

    const { broken, hardest } = physics.step(dt);
    for (const b of broken) {
      events |= EVENT_BREAK;
      events |= addScore(SCORE.breakConstraint, true);
      // A breaking joint starts a collapse burst: blocks near it count when they fall.
      if (burstStart < 0) burstStart = state.elapsed;
      const near = physics.bodyAt(b.x, b.y, 90);
      if (near >= 0) falling.add(near);
    }
    // Any block whose centre dropped fast joins the burst.
    for (const bi of falling) {
      const c = physics.bodyCentre(bi);
      if (c === null) falling.delete(bi);
    }
    if (hardest > 260) events |= EVENT_HARD_HIT;
    if (hardest > 620) events |= EVENT_HARD_HIT;
    events |= bankCollapse();
    events |= checkStar();
    events |= checkShells();
    events |= checkKnockdown();

    state.height = Math.max(0, Math.round(FIELD.groundY - physics.topmostY()));
    state.parts = physics.countBodies();

    if (state.ambient && state.elapsed > TITLE_AMBIENT_SECONDS) {
      startAmbient();
    }
    return events;
  }

  return {
    state,
    physics,
    reset,
    startAmbient,
    useTool,
    startPlank,
    finishPlank,
    cancelPlank,
    hangWrecker,
    dropWrecker,
    detonate,
    eraseAt,
    grabAt,
    dragGrabbed,
    releaseGrabbed,
    fireCannon,
    toggleMoon,
    setTool(tool) { if (TOOLS.includes(tool)) { state.tool = tool; releaseGrabbed(); cancelPlank(); } },
    get plankStart() { return plankStart; },
    get wrecker() { return wrecker; },
    get lastBlast() { return lastBlast; },
    get knockBlocks() { return knockBlocks; },
    step,
  };
}
