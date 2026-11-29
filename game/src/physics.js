// The physics core: verlet point masses, distance constraints and circle collisions.
// No library, no allocations in the hot loop: particles and constraints live in preallocated
// pools and are recycled, so a chaotic collapse never stutters on garbage collection.
//
// A block is four corner particles held by four edge constraints and two diagonals, which
// makes it rigid enough to stack but soft enough to sag. A plank is two particles and one
// constraint. A ball or wheel is a single particle with a radius. A rope is a chain of
// particles. Constraints carry a material: wood snaps past its break strain (with a warning
// glow first), steel never snaps. Breaking a constraint is the game's central event: it is
// what a collapse is made of.
import {
  BALL,
  BLOCK,
  FIELD,
  GRAVITY,
  GRAVITY_MOON,
  ITERATIONS,
  MAX_CONSTRAINTS,
  MAX_PARTICLES,
  PLANK,
  SUBSTEPS,
  WHEEL,
  WRECKER,
} from './config.js';

export const MAT_WOOD = 0;
export const MAT_STEEL = 1;
export const MAT_ROPE = 2;

/** How far a particle's radius reaches for collisions; a block corner is a small disc. */
const CORNER_RADIUS = 2;
/** Restitution kept when a particle bounces off the ground or a wall. */
const WALL_BOUNCE = 0.35;
/** Fraction of velocity lost to air drag each substep. */
const AIR_DRAG = 0.999;
/** A hit harder than this speed spawns dust and a thud. */
export const HARD_HIT = 260;
/** A hit harder than this shakes the camera. */
export const SHAKE_HIT = 620;

function makeParticle() {
  return {
    active: false, x: 0, y: 0, px: 0, py: 0, radius: CORNER_RADIUS,
    invMass: 1, pinned: false, kind: 'corner', angle: 0, spin: 0,
    /** The body this particle belongs to, for scoring and rendering. */
    body: -1,
    /** Speed at the last ground impact, read by the world for dust and sound. */
    lastImpact: 0,
  };
}

function makeConstraint() {
  return {
    active: false, a: -1, b: -1, rest: 0, stiffness: 1, material: MAT_WOOD,
    breakStrain: Infinity, strain: 0, body: -1,
    /** True for a block side or a plank: an edge other bodies rest on. Diagonals are not. */
    isEdge: false,
  };
}

export function createPhysics(random) {
  const particles = [];
  const constraints = [];
  for (let i = 0; i < MAX_PARTICLES; i += 1) particles.push(makeParticle());
  for (let i = 0; i < MAX_CONSTRAINTS; i += 1) constraints.push(makeConstraint());
  /** Bodies: { kind, particle indices, material, alive, born } — blocks, planks, balls, wheels. */
  const bodies = [];
  let gravityScale = 1;
  let time = 0;

  function freeParticle() {
    for (let i = 0; i < particles.length; i += 1) if (!particles[i].active) return particles[i];
    return null;
  }

  function freeConstraint() {
    for (let i = 0; i < constraints.length; i += 1) if (!constraints[i].active) return constraints[i];
    return null;
  }

  function spawnParticle(x, y, radius, invMass, kind, body) {
    const p = freeParticle();
    if (p === null) return -1;
    p.active = true;
    p.x = x; p.y = y; p.px = x; p.py = y;
    p.radius = radius;
    p.invMass = invMass;
    p.pinned = false;
    p.kind = kind;
    p.body = body;
    p.angle = random() * Math.PI * 2;
    p.spin = 0;
    p.lastImpact = 0;
    return particles.indexOf(p);
  }

  function link(a, b, stiffness, material, breakStrain, body, isEdge) {
    const c = freeConstraint();
    if (c === null || a < 0 || b < 0) return -1;
    const pa = particles[a];
    const pb = particles[b];
    c.active = true;
    c.a = a; c.b = b;
    c.rest = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    c.stiffness = stiffness;
    c.material = material;
    c.breakStrain = breakStrain;
    c.strain = 0;
    c.body = body;
    c.isEdge = !!isEdge;
    return constraints.indexOf(c);
  }

  function addBody(kind, material) {
    const body = { kind, material, particles: [], constraints: [], alive: true, born: time };
    bodies.push(body);
    return bodies.length - 1;
  }

  function removeBody(index) {
    const body = bodies[index];
    if (!body || !body.alive) return;
    body.alive = false;
    for (const pi of body.particles) particles[pi].active = false;
    for (const ci of body.constraints) constraints[ci].active = false;
  }

  /** A square block centred at (x, y), `size` wide, of wood or steel. Returns its body index. */
  function addBlock(x, y, size, material) {
    const density = material === MAT_STEEL ? BLOCK.steelDensity : BLOCK.woodDensity;
    const half = size / 2;
    const invMass = 1 / (density * size * size / 4096);
    const body = addBody('block', material);
    const corners = [
      spawnParticle(x - half, y - half, CORNER_RADIUS, invMass, 'corner', body),
      spawnParticle(x + half, y - half, CORNER_RADIUS, invMass, 'corner', body),
      spawnParticle(x + half, y + half, CORNER_RADIUS, invMass, 'corner', body),
      spawnParticle(x - half, y + half, CORNER_RADIUS, invMass, 'corner', body),
    ];
    if (corners.includes(-1)) { removeBody(body); return -1; }
    const b = bodies[body];
    b.particles = corners;
    const breakStrain = material === MAT_STEEL ? Infinity : BLOCK.woodBreakStrain;
    const stiff = material === MAT_STEEL ? 1 : 0.9;
    const edges = [[0, 1, true], [1, 2, true], [2, 3, true], [3, 0, true], [0, 2, false], [1, 3, false]];
    for (const [a, c, isEdge] of edges) {
      const ci = link(corners[a], corners[c], stiff, material, breakStrain, body, isEdge);
      if (ci >= 0) b.constraints.push(ci);
    }
    b.cx = x; b.cy = y; b.size = size;
    return body;
  }

  /** A beam from (x1, y1) to (x2, y2), of wood or steel. Returns its body index. */
  function addPlank(x1, y1, x2, y2, material) {
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (length < PLANK.minLength || length > PLANK.maxLength) return -1;
    const density = material === MAT_STEEL ? BLOCK.steelDensity : PLANK.density;
    const invMass = 1 / (density * length / 64);
    const body = addBody('plank', material);
    const ends = [
      spawnParticle(x1, y1, CORNER_RADIUS, invMass, 'corner', body),
      spawnParticle(x2, y2, CORNER_RADIUS, invMass, 'corner', body),
    ];
    if (ends.includes(-1)) { removeBody(body); return -1; }
    const b = bodies[body];
    b.particles = ends;
    const breakStrain = material === MAT_STEEL ? Infinity : PLANK.breakStrain;
    const ci = link(ends[0], ends[1], 0.95, material, breakStrain, body, true);
    if (ci >= 0) b.constraints.push(ci);
    b.x1 = x1; b.y1 = y1; b.x2 = x2; b.y2 = y2;
    return body;
  }

  /** A bouncy ball at (x, y). Returns its body index. */
  function addBall(x, y) {
    const body = addBody('ball', MAT_WOOD);
    const p = spawnParticle(x, y, BALL.radius, 1 / BALL.density, 'ball', body);
    if (p < 0) { removeBody(body); return -1; }
    bodies[body].particles = [p];
    return body;
  }

  /** A wheel at (x, y): a ball that rolls, drawn with spokes. Returns its body index. */
  function addWheel(x, y) {
    const body = addBody('wheel', MAT_WOOD);
    const p = spawnParticle(x, y, WHEEL.radius, 1 / WHEEL.density, 'wheel', body);
    if (p < 0) { removeBody(body); return -1; }
    bodies[body].particles = [p];
    return body;
  }

  /**
   * A rope from a pinned anchor (ax, ay) down to a heavy ball at (bx, by): the wrecking
   * ball. Returns { body, ball } where ball is the ball's particle index.
   */
  function addWrecker(ax, ay, bx, by) {
    const body = addBody('wrecker', MAT_STEEL);
    const pts = [];
    const links = WRECKER.chainLinks;
    for (let i = 0; i <= links; i += 1) {
      const t = i / links;
      const p = spawnParticle(
        ax + (bx - ax) * t, ay + (by - ay) * t,
        i === links ? WRECKER.radius : 3,
        i === links ? 1 / WRECKER.density : 1,
        i === links ? 'wreckball' : 'chain', body,
      );
      if (p < 0) { removeBody(body); return null; }
      pts.push(p);
    }
    particles[pts[0]].pinned = true;
    const b = bodies[body];
    b.particles = pts;
    for (let i = 0; i < links; i += 1) {
      const ci = link(pts[i], pts[i + 1], 1, MAT_ROPE, Infinity, body);
      if (ci >= 0) b.constraints.push(ci);
    }
    return { body, ball: pts[links], anchor: pts[0] };
  }

  /** Move the wrecking ball's anchor (the crane trolley follows the mouse). */
  function moveWreckerAnchor(anchorParticle, x, y) {
    const p = particles[anchorParticle];
    p.x = x; p.y = y; p.px = x; p.py = y;
  }

  /** Drag a particle with the mouse: pull it toward (x, y) as if on a spring. */
  function dragParticle(index, x, y, strength) {
    const p = particles[index];
    if (!p || !p.active || p.pinned) return;
    p.x += (x - p.x) * strength;
    p.y += (y - p.y) * strength;
  }

  /** The radial blast of a bomb at (x, y): every particle in range gets kicked away. */
  function explode(x, y, radius, kick) {
    let hit = 0;
    for (const p of particles) {
      if (!p.active || p.pinned) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const d = Math.hypot(dx, dy);
      if (d > radius || d < 1) continue;
      const fall = 1 - d / radius;
      const push = kick * fall;
      const nx = dx / d;
      const ny = dy / d;
      p.px -= nx * push * (1 / 60);
      p.py -= ny * push * (1 / 60);
      hit += 1;
    }
    return hit;
  }

  function integrate(dt) {
    const g = (gravityScale < 1 ? GRAVITY_MOON : GRAVITY) * gravityScale;
    for (const p of particles) {
      if (!p.active || p.pinned) continue;
      const vx = (p.x - p.px) * AIR_DRAG;
      const vy = (p.y - p.py) * AIR_DRAG;
      p.px = p.x;
      p.py = p.y;
      p.x += vx;
      p.y += vy + g * dt * dt;
      if (p.kind === 'wheel') p.angle += vx * dt * 4;
    }
  }

  function solveConstraints() {
    for (const c of constraints) {
      if (!c.active) continue;
      const a = particles[c.a];
      const b = particles[c.b];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d === 0) continue;
      const strain = Math.abs(d - c.rest) / c.rest;
      c.strain = strain;
      if (strain > c.breakStrain) {
        c.active = false;
        broken.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, body: c.body, material: c.material });
        continue;
      }
      const diff = (d - c.rest) / d;
      const wSum = a.invMass + b.invMass;
      if (wSum === 0) continue;
      // Unit direction times the overlap, halved by stiffness: each end moves its
      // inverse-mass share, so a stiff constraint closes the full gap in one pass.
      const k = c.stiffness * 0.5;
      const ox = dx * diff * k;
      const oy = dy * diff * k;
      if (!a.pinned) { a.x += ox * (a.invMass / wSum); a.y += oy * (a.invMass / wSum); }
      if (!b.pinned) { b.x -= ox * (b.invMass / wSum); b.y -= oy * (b.invMass / wSum); }
    }
  }

  /**
   * Collisions, in three parts. Ground and walls clamp particles (with a bounce and a
   * little ground friction, so stacks settle instead of sliding). Balls and wheels
   * collide as circles with everything — but two block corners never collide as circles:
   * neighbouring blocks share exact corner positions, and a circle push there fires in a
   * random direction and shakes a stack apart. Blocks rest on each other through the
   * third part instead: a particle against the *edge* of another body, pushed out along
   * the edge normal, which is deterministic and is what a stack stands on.
   *
   * Every push moves the particle's previous position with it and then kills the velocity
   * aimed into the surface. Without that, a push injects velocity (the particle gains the
   * push as speed every substep) and a resting stack pumps itself apart; with it, a
   * resting contact is still.
   */
  function collide() {
    // Ground and walls.
    for (const p of particles) {
      if (!p.active || p.pinned) continue;
      if (p.y + p.radius > FIELD.groundY) {
        const impact = Math.abs(p.y - p.py);
        if (impact > p.lastImpact) p.lastImpact = impact;
        p.y = FIELD.groundY - p.radius;
        // Bounce: reflect the previous position through the contact plane.
        const rest = p.kind === 'ball' ? BALL.restitution : p.kind === 'wheel' ? WHEEL.restitution : WALL_BOUNCE;
        p.py = p.y + (p.y - p.py) * rest;
        if (Math.abs(p.y - p.py) < 1.2) p.py = p.y;
        // Ground friction: blocks grip (so a stack settles instead of sliding), while
        // balls and wheels keep almost all of their roll.
        const grip = p.kind === 'corner' ? 0.7 : 0.98;
        p.px = p.x - (p.x - p.px) * grip;
      }
      if (p.x - p.radius < 0) {
        p.x = p.radius;
        p.px = p.x + (p.x - p.px) * WALL_BOUNCE;
      }
      if (p.x + p.radius > FIELD.width) {
        p.x = FIELD.width - p.radius;
        p.px = p.x + (p.x - p.px) * WALL_BOUNCE;
      }
    }
    // Particle against particle: circles push apart by inverse mass. Skipped between two
    // particles of one body (their constraints already hold them). Corner against corner is
    // kept: it is what separates two blocks whose corners start exactly on top of each
    // other. A coincident pair separates along the line between the two body centres
    // (vertical for a stack, horizontal side by side), never in a noise direction, and
    // the push per substep is capped so the separation is gentle, not an explosion.
    for (let i = 0; i < particles.length; i += 1) {
      const a = particles[i];
      if (!a.active) continue;
      for (let j = i + 1; j < particles.length; j += 1) {
        const b = particles[j];
        if (!b.active) continue;
        if (a.body === b.body) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        // Corner against corner is a POINT contact between two faces that merely
        // touch. Two block corners resting face-to-face must behave like a FLAT
        // face, not like two balls: a ball-on-ball normal tilts with any offset
        // and feeds a slide -> tilt -> topple loop (the top block walked right off
        // the stack). So corner-corner contacts resolve along the dominant axis.
        // The contact target is axis-dependent: a VERTICAL contact is the stack's
        // support, so it keeps the full 4 px target (a stiff spring); a HORIZONTAL
        // contact is just two faces touching side by side, so its target is 1 px —
        // a 4 px horizontal shove pushes only the inner bottom corner of a top
        // block and torques it off the stack. Balls keep the real radii.
        const bothCorners = a.kind === 'corner' && b.kind === 'corner';
        const maxMin = bothCorners ? 4 : a.radius + b.radius;
        let d2 = dx * dx + dy * dy;
        if (d2 >= maxMin * maxMin) continue;
        let nx; let ny; let dist; let min;
        if (d2 < 0.25) {
          // Near-coincident: separate along the body-centre line (or x if that is degenerate).
          const ca = bodyCentre(a.body);
          const cb = bodyCentre(b.body);
          if (ca && cb) {
            dx = cb.x - ca.x;
            dy = cb.y - ca.y;
            if (bothCorners) {
              // Diagonal neighbours (the four-way corner meeting where two columns
              // meet two floors) are not in contact: their faces meet only through
              // the face-adjacent pairs. Skip, so a diagonal push cannot torque the
              // top blocks off the stack. Snap the rest to the dominant axis: a
              // stack's support stays vertical even if the top block drifted a hair.
              if (Math.abs(dx) > 8 && Math.abs(dy) > 8) continue;
              if (Math.abs(dy) >= Math.abs(dx)) { dx = 0; dy = dy < 0 ? -1 : 1; }
              else { dx = dx < 0 ? -1 : 1; dy = 0; }
            }
          } else {
            dx = i < j ? 1 : -1;
            dy = 0;
          }
          const dl = Math.hypot(dx, dy);
          if (dl < 1e-9) { dx = 1; dy = 0; }
          else { dx /= dl; dy /= dl; }
          nx = dx; ny = dy; dist = 0.5;
          min = bothCorners ? (ny !== 0 ? 4 : 1) : maxMin;
        } else if (bothCorners) {
          // The contact axis comes from the BODY CENTRES, not the corner offset:
          // once two side-by-side corners drift a hair vertically, the corner
          // offset looks "vertical" and the pair is misclassified as a stack
          // support, shoving the lower corner down with the full 4 px target and
          // feeding a sink -> tilt -> topple loop. Centres do not drift like that.
          const ca = bodyCentre(a.body);
          const cb = bodyCentre(b.body);
          let vertical;
          if (ca && cb) {
            const ccx = cb.x - ca.x;
            const ccy = cb.y - ca.y;
            if (Math.abs(ccx) > 8 && Math.abs(ccy) > 8) continue; // diagonal neighbours
            vertical = Math.abs(ccy) >= Math.abs(ccx);
          } else {
            vertical = Math.abs(dy) >= Math.abs(dx);
          }
          if (vertical) {
            nx = 0; ny = dy < 0 ? -1 : 1; dist = Math.abs(dy); min = 4;
          } else {
            nx = dx < 0 ? -1 : 1; ny = 0; dist = Math.abs(dx); min = 1;
          }
        } else {
          const d = Math.sqrt(d2);
          nx = dx / d; ny = dy / d; dist = d; min = maxMin;
        }
        if (dist >= min) continue;
        const wSum = a.invMass + b.invMass;
        if (wSum === 0) continue;
        // Separation this substep, capped at 2 px total so coincident corners part
        // gently over a few steps instead of exploding apart.
        const sep = Math.min(min - dist, 4);
        const ax = nx * sep * (a.invMass / wSum);
        const ay = ny * sep * (a.invMass / wSum);
        const bx = nx * sep * (b.invMass / wSum);
        const by = ny * sep * (b.invMass / wSum);
        // A horizontal corner-corner push acts on ONE corner only, so it torques a
        // stacked block off its support (the top blocks of a 2x2 tipped outward
        // from a 0.25 px shove). Two faces merely touching side by side have
        // nothing to separate, so move no positions — but keep the velocity
        // damping below, which stops the blocks sliding into each other.
        const horizontalTouch = bothCorners && ny === 0;
        if (!a.pinned) {
          if (!horizontalTouch) { a.x -= ax; a.y -= ay; a.px -= ax; a.py -= ay; }
          killInward(a, -nx, -ny);
        }
        if (!b.pinned) {
          if (!horizontalTouch) { b.x += bx; b.y += by; b.px += bx; b.py += by; }
          killInward(b, nx, ny);
        }
      }
    }
    // Particle against the edge of another body: the contact a stack stands on.
    for (let ci = 0; ci < constraints.length; ci += 1) {
      const c = constraints[ci];
      if (!c.active || !c.isEdge) continue;
      const a = particles[c.a];
      const b = particles[c.b];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const len2 = ex * ex + ey * ey;
      if (len2 < 1e-9) continue;
      for (const p of particles) {
        if (!p.active || p.pinned || p.body === c.body) continue;
        // Closest point on the segment to the particle.
        let t = ((p.x - a.x) * ex + (p.y - a.y) * ey) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        // A block corner resting exactly on an edge's endpoint is a corner-to-corner
        // contact, handled by the circle pass above with the body-centre direction;
        // the edge pass would push it along the wrong normal (the side edge's).
        if (p.kind === 'corner' && (t <= 0.001 || t >= 0.999)) continue;
        const cx = a.x + ex * t;
        const cy = a.y + ey * t;
        let dx = p.x - cx;
        let dy = p.y - cy;
        let d2 = dx * dx + dy * dy;
        if (d2 >= p.radius * p.radius) continue;
        if (d2 < 1e-9) {
          // Dead on the line: push along the edge normal, away from the edge's body.
          const centre = bodyCentre(c.body);
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          let nx = -ey;
          let ny = ex;
          const nl = Math.hypot(nx, ny) || 1;
          nx /= nl; ny /= nl;
          if (centre && (centre.x - mx) * nx + (centre.y - my) * ny > 0) { nx = -nx; ny = -ny; }
          dx = nx; dy = ny; d2 = 1;
        }
        const d = Math.sqrt(d2);
        const push = (p.radius - d) / d;
        const ox = dx * push;
        const oy = dy * push;
        const nx = dx / d;
        const ny = dy / d;
        p.x += ox; p.y += oy;
        p.px += ox; p.py += oy;
        killInward(p, nx, ny);
        // Edge friction: a block resting on an edge grips it (without this, a stack
        // slides off a hair of tilt and the tilt feeds the slide until it topples).
        // Balls and wheels barely grip, so they keep rolling.
        const friction = p.kind === 'corner' ? 0.4 : 0.05;
        const vx = p.x - p.px;
        const vy = p.y - p.py;
        const tx = -ny;
        const ty = nx;
        const vt = vx * tx + vy * ty;
        p.px += vt * tx * friction;
        p.py += vt * ty * friction;
      }
    }
  }

  /**
   * Kill a particle's velocity aimed into a surface (outward unit normal nx, ny), so a
   * resting contact stays still instead of accumulating fall speed. Inelastic: a ball
   * keeps its ground bounce from the ground pass, not from here.
   */
  function killInward(p, nx, ny) {
    const vx = p.x - p.px;
    const vy = p.y - p.py;
    const vn = vx * nx + vy * ny;
    if (vn < 0) {
      p.px += vn * nx;
      p.py += vn * ny;
    }
  }

  /** Constraints broken during the last step, drained by the world. */
  const broken = [];

  /**
   * Advance the world by `dt` seconds. Returns the list of constraints broken in this step
   * (each { x, y, body, material }) and the hardest ground impact this step, so the caller
   * can spawn dust, play sounds and shake the camera.
   */
  function step(dt) {
    broken.length = 0;
    let hardest = 0;
    const sub = dt / SUBSTEPS;
    for (let s = 0; s < SUBSTEPS; s += 1) {
      for (const p of particles) p.lastImpact = 0;
      integrate(sub);
      for (let i = 0; i < ITERATIONS; i += 1) solveConstraints();
      collide();
      for (const p of particles) if (p.active && p.lastImpact > hardest) hardest = p.lastImpact;
    }
    time += dt;
    return { broken: broken.slice(), hardest };
  }

  function reset() {
    for (const p of particles) p.active = false;
    for (const c of constraints) c.active = false;
    bodies.length = 0;
    broken.length = 0;
    time = 0;
    gravityScale = 1;
  }

  function setMoon(on) {
    gravityScale = on ? 0.35 : 1;
  }

  function isMoon() {
    return gravityScale < 1;
  }

  /** The particle nearest (x, y) within `maxDist`, or -1. Skips pinned anchors. */
  function nearestParticle(x, y, maxDist) {
    let best = -1;
    let bestD = maxDist * maxDist;
    for (let i = 0; i < particles.length; i += 1) {
      const p = particles[i];
      if (!p.active || p.pinned) continue;
      const dx = p.x - x;
      const dy = p.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD) { bestD = d2; best = i; }
    }
    return best;
  }

  /** The body whose any particle lies within `maxDist` of (x, y), or -1. */
  function bodyAt(x, y, maxDist) {
    const pi = nearestParticle(x, y, maxDist);
    return pi < 0 ? -1 : particles[pi].body;
  }

  function countParticles() {
    let n = 0;
    for (const p of particles) if (p.active) n += 1;
    return n;
  }

  function countBodies() {
    let n = 0;
    for (const b of bodies) if (b.alive) n += 1;
    return n;
  }

  /** Centre of a body, for scoring and the height meter. */
  function bodyCentre(index) {
    const b = bodies[index];
    if (!b || !b.alive) return null;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const pi of b.particles) {
      const p = particles[pi];
      if (!p.active) continue;
      sx += p.x; sy += p.y; n += 1;
    }
    if (n === 0) return null;
    return { x: sx / n, y: sy / n };
  }

  /** The highest live particle's y (smallest y): how tall the player's build stands. */
  function topmostY() {
    let top = FIELD.groundY;
    for (const p of particles) {
      if (!p.active || p.pinned || p.kind === 'chain') continue;
      if (p.y - p.radius < top) top = p.y - p.radius;
    }
    return top;
  }

  return {
    particles, constraints, bodies,
    addBlock, addPlank, addBall, addWheel, addWrecker, moveWreckerAnchor,
    removeBody, dragParticle, explode, step, reset, setMoon, isMoon,
    nearestParticle, bodyAt, countParticles, countBodies, bodyCentre, topmostY,
    get time() { return time; },
  };
}
