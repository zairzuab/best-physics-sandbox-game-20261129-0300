// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical
// area; the renderer scales it to the canvas, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720, groundY: 664 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;
/** Physics substeps per fixed step: two half-steps keep tall stacks stable. */
export const SUBSTEPS = 2;
/** Constraint relaxation passes per substep. */
export const ITERATIONS = 4;

/** Gravity in px/s^2; moon mode scales it to GRAVITY_MOON. */
export const GRAVITY = 1500;
export const GRAVITY_MOON = 520;

/** Hard cap on live particles; placing more is refused with a shake of the toolbar. */
export const MAX_PARTICLES = 620;
/** Hard cap on live constraints. */
export const MAX_CONSTRAINTS = 900;

export const BLOCK = {
  size: 64,
  woodDensity: 1.0,
  steelDensity: 2.6,
  /** Wood snaps when a constraint is stretched past this fraction of its rest length. */
  woodBreakStrain: 0.22,
  /** Strain at which a wood constraint starts to glow warning-red. */
  woodWarnStrain: 0.10,
  placePoints: 5,
};

export const PLANK = {
  minLength: 50,
  maxLength: 260,
  density: 0.8,
  breakStrain: 0.30,
  placePoints: 4,
};

export const BALL = {
  radius: 16,
  density: 1.4,
  /** Bounce kept as a fraction of impact speed. */
  restitution: 0.55,
  placePoints: 3,
};

export const WHEEL = {
  radius: 20,
  density: 1.2,
  restitution: 0.35,
  placePoints: 4,
};

/** The wrecking ball: a heavy steel sphere on a chain from the yard crane. */
export const WRECKER = {
  radius: 30,
  density: 6.0,
  chainLinks: 7,
  anchorX: 640,
  anchorY: 26,
  /** How far the ball may be dragged from its anchor before the chain pulls taut. */
  maxDrag: 420,
};

/** Bomb blast: impulse radius and peak kick, in px/s. */
export const BOMB = { radius: 230, kick: 950, placePoints: 0 };

/** Score awards. */
export const SCORE = {
  collapseBlock: 25,
  breakConstraint: 15,
  starTouch: 1000,
  knockdown: 1000,
  ballUsed: 0,
};

/** The star goal for Reach-the-Star mode. A four-block tower reaches it: the tallest
 * stack the physics holds perfectly level, so the challenge is a straight build. */
export const STAR = { x: 300, y: 420, radius: 34 };

/** The red knockdown tower: base position and shape. A single tall column: it stands
 * perfectly level until a cannon ball takes it down, and the topple check can reach it. */
export const KNOCKDOWN = {
  baseX: 880,
  floors: 4,
  cols: 1,
  balls: 3,
  /** A tower counts as toppled when its top block has fallen this far below its start. */
  toppleDrop: 120,
};

/** How many seconds the title screen's backdrop sim runs before it loops. */
export const TITLE_AMBIENT_SECONDS = 14;

export const PALETTE = {
  backdrop: '#101623',
  skyTop: '#7ec8f7',
  skyMid: '#bfe6fb',
  skyBottom: '#ffe9b8',
  sun: '#ffd94d',
  hillFar: '#8fb8a0',
  hillNear: '#6da287',
  ground: '#7a5230',
  groundTop: '#5da244',
  grass: '#69b455',
  wood: '#b07a3e',
  woodDark: '#8a5c28',
  woodLight: '#d9a35f',
  steel: '#8d9aa8',
  steelDark: '#5d6b7a',
  steelLight: '#c3d0dc',
  rope: '#c9a86a',
  ball: '#e5534b',
  ballLight: '#ff8a7a',
  wheel: '#3a3f4a',
  wheelHub: '#f2c94c',
  star: '#ffd94d',
  target: '#e5484d',
  panel: '#1d2636',
  panelEdge: '#33405c',
  text: '#f2f5f9',
  muted: '#9aa7bd',
  accent: '#f2c94c',
  danger: '#e5534b',
  good: '#58c98a',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'tumbleyard.best';
export const MUTE_KEY = 'tumbleyard.muted';
