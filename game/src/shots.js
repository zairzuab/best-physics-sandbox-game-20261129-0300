// The screenshot scenes behind ?shot=cover|build|flight|win. Each one plays the real rules
// forward from a fresh world for a fixed number of steps, so the frame is what a short
// game really looks like and the same seed always gives the same frame. No scene is faked:
// every block, ball and blast in the shot is a live part of the simulation.
//
// Staging rule, learned the hard way: a stack is only as tall as the physics holds
// perfectly level — four blocks in a single column, two floors two-wide. Anything taller
// leans, sinks or topples on its own, so the staged towers stay inside that envelope and
// the run times stay short enough that the frame catches the structure standing.
import { FIELD, KNOCKDOWN, STEP, SUBSTEPS } from './config.js';
import { MAT_STEEL, MAT_WOOD } from './physics.js';
import {
  MODE_FREE, MODE_KNOCK, MODE_STAR, TOOL_PLANK, TOOL_WRECKER,
} from './world.js';
import { SCREEN_PLAY, SCREEN_WIN } from './render.js';

/** Step the world `seconds` forward with no pointer. */
function runFor(world, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) world.step(STEP, null);
}

/**
 * A free-play reset builds the starter hut — which sits exactly where the staged
 * towers go and shoves them over. Clear it; the staged scene is the whole yard.
 */
function clearYard(world) {
  world.physics.reset();
}

/**
 * Cover: the knockdown tower mid-collapse. A wrecking ball is pulled back and let go; it
 * swings into the tall thin tower, joints snap, blocks tumble, dust flies. The run is
 * short on purpose: long enough for the ball to connect, short enough that the tower is
 * still visibly coming apart rather than already a pile.
 */
function stageCover(world) {
  world.reset(MODE_KNOCK);
  world.state.score = 340;
  world.setTool(TOOL_WRECKER);
  world.hangWrecker(420, 380);
  const w = world.wrecker;
  // Pull the ball back and up, then let the swing do the work.
  const ball = world.physics.particles[w.ball];
  ball.x = 380; ball.y = 260;
  ball.px = 380 - 260 * STEP;
  ball.py = 260 - 40 * STEP;
  runFor(world, 1.5);
  return { screen: SCREEN_PLAY, best: 340, pointer: null };
}

/**
 * Build: a tower still growing — four floors up the left column, two up the right, a
 * plank bridge reaching right from the top, a ball and a wheel for a lived-in yard, and
 * the plank ghost stretching toward the next span with the plank tool selected.
 */
function stageBuild(world) {
  world.reset(MODE_FREE);
  clearYard(world);
  world.state.score = 120;
  const physics = world.physics;
  // The main tower is a single four-block column — the tallest stack that stands
  // perfectly level. A two-wide base under it slides inward and tips the column
  // above, so the second structure stands apart instead of touching it.
  for (let f = 0; f < 4; f += 1) {
    physics.addBlock(300, FIELD.groundY - 32 - f * 64, 64, MAT_WOOD);
  }
  // A short stack of its own, and a steel block on the ground as a spare part.
  for (let f = 0; f < 2; f += 1) {
    physics.addBlock(520, FIELD.groundY - 32 - f * 64, 64, MAT_WOOD);
  }
  physics.addBlock(430, FIELD.groundY - 32, 64, MAT_STEEL);
  physics.addBall(700, 200);
  physics.addWheel(820, FIELD.groundY - 60);
  world.setTool(TOOL_PLANK);
  world.startPlank(332, FIELD.groundY - 4 * 64 - 20);
  runFor(world, 1.1);
  return {
    screen: SCREEN_PLAY,
    best: 120,
    pointer: { x: 640, y: FIELD.groundY - 4 * 64 - 60, down: true, freshDown: false, freshUp: false },
  };
}

/**
 * Flight: a ball launched off a plank ramp, caught mid-air over the yard, with a squat
 * tower and a rolling wheel below it. The ramp is two short planks (a single 311 px
 * plank is over the 260 px limit and gets rejected, leaving no ramp at all).
 */
function stageFlight(world) {
  world.reset(MODE_FREE);
  clearYard(world);
  world.state.score = 260;
  const physics = world.physics;
  // The ramp is ONE shallow plank: its low end rests on a low stack, its high end on
  // a three-block tower. It slides a little as it settles, then wedges into a stable
  // ramp from the ground to the tower top — which is the shape the shot wants at
  // 0.55 s. (A steep two-plank ramp folds at its mid-air joint and falls.)
  physics.addBlock(220, FIELD.groundY - 32, 64, MAT_WOOD);
  physics.addBlock(284, FIELD.groundY - 32, 64, MAT_WOOD);
  physics.addBlock(252, FIELD.groundY - 96, 64, MAT_WOOD);
  for (let f = 0; f < 3; f += 1) {
    physics.addBlock(500, FIELD.groundY - 32 - f * 64, 64, MAT_WOOD);
  }
  physics.addPlank(252, FIELD.groundY - 128, 500, FIELD.groundY - 192, MAT_WOOD);
  // A squat tower to fly past, and a wheel rolling in below.
  for (let f = 0; f < 2; f += 1) {
    physics.addBlock(880, FIELD.groundY - 32 - f * 64, 64, MAT_WOOD);
    physics.addBlock(944, FIELD.groundY - 32 - f * 64, 64, MAT_WOOD);
  }
  physics.addWheel(650, FIELD.groundY - 40);
  // The launched ball: placed just above the ramp with a fast up-right throw, strong
  // enough to arc over the tall tower instead of clipping its top corner. It starts
  // clear of the ramp surface — spawning it touching the ramp lets the edge friction
  // eat its throw before it ever leaves. (Screen y runs down, so an upward throw is
  // py GREATER than y. The displacement is per substep, so it uses STEP / SUBSTEPS.)
  const body = physics.addBall(320, FIELD.groundY - 176);
  const p = physics.particles[physics.bodies[body].particles[0]];
  p.px = p.x - (560 * STEP) / SUBSTEPS;
  p.py = p.y + (560 * STEP) / SUBSTEPS;
  runFor(world, 0.55);
  return { screen: SCREEN_PLAY, best: 260, pointer: null };
}

/**
 * Win: Reach-the-Star, with a four-block tower touching the star — the win banner over
 * a yard full of parts, dust still settling. Four blocks is the tallest column the
 * physics holds perfectly level, and the star sits at that height on purpose.
 */
function stageWin(world) {
  world.reset(MODE_STAR);
  const physics = world.physics;
  // Four floors straight up to the star at (300, 420).
  for (let f = 0; f < 4; f += 1) {
    physics.addBlock(300, FIELD.groundY - 32 - f * 64, 64, MAT_WOOD);
  }
  // A spare ball and a wheel for a lived-in yard.
  physics.addBall(520, 220);
  physics.addWheel(700, FIELD.groundY - 40);
  runFor(world, 1.0);
  return { screen: SCREEN_WIN, best: world.state.score, pointer: null };
}

/**
 * Set `world` to the named scene and return the screen to draw over it, the best score to
 * show, and the pointer the renderer should pretend is on the field (for tool ghosts).
 */
export function stageShot(name, world) {
  if (name === 'build') return stageBuild(world);
  if (name === 'flight') return stageFlight(world);
  if (name === 'win') return stageWin(world);
  return stageCover(world);
}

export { KNOCKDOWN };
