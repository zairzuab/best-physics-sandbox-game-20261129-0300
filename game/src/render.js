// Drawing only: the world's state and the current screen in, pixels out. The 1280x720
// playfield is scaled to fit the canvas and centred, the margin filled with the backdrop
// colour. The scene is a construction yard at golden hour: gradient sky, sun, drifting
// clouds, hills, a grass-topped yard, and the player's parts drawn with grain, rivets and
// gloss so a pile of blocks reads as a built thing, not a pile of rectangles.
import {
  FIELD, FONT, KNOCKDOWN, PALETTE, STAR,
} from './config.js';
import { MAT_STEEL, MAT_WOOD } from './physics.js';
import {
  TOOL_BALL, TOOL_BLOCK, TOOL_BOMB, TOOL_ERASE, TOOL_GRAB,
  TOOL_PLANK, TOOL_STEEL, TOOL_WHEEL, TOOL_WRECKER,
} from './world.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_WIN = 'win';

const CLOUDS = [
  { x: 120, y: 90, s: 1.0, v: 6 },
  { x: 480, y: 150, s: 0.7, v: 9 },
  { x: 820, y: 70, s: 1.2, v: 5 },
  { x: 1080, y: 170, s: 0.8, v: 8 },
];

function starPath(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? r : r * 0.45;
    const px = x + Math.cos(angle) * rad;
    const py = y + Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function createRenderer(canvas, input) {
  const ctx = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const fonts = new Map();

  function font(size, weight) {
    const key = `${weight || ''}${size}`;
    if (!fonts.has(key)) fonts.set(key, `${weight ? `${weight} ` : ''}${size}px ${FONT}`);
    return fonts.get(key);
  }

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
    if (input) input.setView(view.scale, view.x, view.y);
  }

  function text(value, x, y, size, color, align, weight) {
    ctx.font = font(size, weight);
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(value, x, y);
  }

  function drawSky(elapsed) {
    const grad = ctx.createLinearGradient(0, 0, 0, FIELD.height);
    grad.addColorStop(0, PALETTE.skyTop);
    grad.addColorStop(0.55, PALETTE.skyMid);
    grad.addColorStop(1, PALETTE.skyBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    // Sun with a soft halo.
    ctx.fillStyle = PALETTE.sun;
    ctx.beginPath();
    ctx.arc(1120, 96, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(1120, 96, 72, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    // Drifting clouds, placed by the world's clock so a screenshot is repeatable.
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    for (const c of CLOUDS) {
      const cx = (((c.x + elapsed * c.v) % (FIELD.width + 360)) + FIELD.width + 360) % (FIELD.width + 360) - 180;
      const s = c.s;
      ctx.beginPath();
      ctx.arc(cx, c.y, 26 * s, 0, Math.PI * 2);
      ctx.arc(cx + 28 * s, c.y + 6 * s, 20 * s, 0, Math.PI * 2);
      ctx.arc(cx - 30 * s, c.y + 8 * s, 18 * s, 0, Math.PI * 2);
      ctx.fill();
    }
    // Hills, far and near.
    ctx.fillStyle = PALETTE.hillFar;
    ctx.beginPath();
    ctx.moveTo(0, FIELD.groundY);
    ctx.quadraticCurveTo(320, FIELD.groundY - 130, 640, FIELD.groundY - 40);
    ctx.quadraticCurveTo(960, FIELD.groundY - 110, FIELD.width, FIELD.groundY - 30);
    ctx.lineTo(FIELD.width, FIELD.groundY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.hillNear;
    ctx.beginPath();
    ctx.moveTo(0, FIELD.groundY);
    ctx.quadraticCurveTo(260, FIELD.groundY - 70, 560, FIELD.groundY - 12);
    ctx.quadraticCurveTo(900, FIELD.groundY - 60, FIELD.width, FIELD.groundY - 8);
    ctx.lineTo(FIELD.width, FIELD.groundY);
    ctx.closePath();
    ctx.fill();
  }

  function drawGround() {
    ctx.fillStyle = PALETTE.ground;
    ctx.fillRect(0, FIELD.groundY, FIELD.width, FIELD.height - FIELD.groundY);
    ctx.fillStyle = PALETTE.groundTop;
    ctx.fillRect(0, FIELD.groundY, FIELD.width, 10);
    ctx.fillStyle = PALETTE.grass;
    ctx.fillRect(0, FIELD.groundY, FIELD.width, 4);
    // Fence posts along the back of the yard.
    ctx.fillStyle = '#6b4423';
    for (let x = 24; x < FIELD.width; x += 96) {
      ctx.fillRect(x, FIELD.groundY - 26, 8, 26);
    }
    ctx.fillRect(0, FIELD.groundY - 20, FIELD.width, 5);
  }

  function drawStarGoal(pulse) {
    const r = STAR.radius + Math.sin(pulse * 2.4) * 3;
    ctx.save();
    ctx.shadowColor = PALETTE.star;
    ctx.shadowBlur = 26;
    ctx.fillStyle = PALETTE.star;
    starPath(ctx, STAR.x, STAR.y, r);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#fff3c4';
    starPath(ctx, STAR.x, STAR.y, r * 0.5);
    ctx.fill();
    text('REACH ME', STAR.x, STAR.y + STAR.radius + 26, 15, '#7a5b00', 'center', '700');
  }

  function drawCrane(wrecker) {
    // A gantry crane spans the top of the yard; its trolley carries the wrecking chain.
    ctx.fillStyle = '#4a5568';
    ctx.fillRect(0, 8, FIELD.width, 10);
    ctx.fillRect(40, 8, 12, 30);
    ctx.fillRect(FIELD.width - 52, 8, 12, 30);
    if (wrecker !== null) {
      const ax = wrecker.anchorX;
      ctx.fillStyle = '#f2c94c';
      ctx.fillRect(ax - 14, 8, 28, 16);
      ctx.fillStyle = '#2d3748';
      ctx.font = font(11, '700');
      ctx.textAlign = 'center';
      ctx.fillText('CRANE', ax, 20);
    }
  }

  function quad(points) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i].x, points[i].y);
    ctx.closePath();
  }

  function lerpPoint(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  function drawBlock(body, particles, constraints) {
    const corners = body.particles.map((i) => particles[i]);
    const steel = body.material === MAT_STEEL;
    quad(corners);
    ctx.fillStyle = steel ? PALETTE.steel : PALETTE.wood;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = steel ? PALETTE.steelDark : PALETTE.woodDark;
    ctx.stroke();
    // Grain along the block, following its tilt: two lines from the left edge to the
    // right edge, one a third of the way down, one two thirds down.
    const left1 = lerpPoint(corners[3], corners[0], 0.3);
    const right1 = lerpPoint(corners[2], corners[1], 0.3);
    const left2 = lerpPoint(corners[3], corners[0], 0.68);
    const right2 = lerpPoint(corners[2], corners[1], 0.68);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = steel ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.22)';
    ctx.beginPath();
    ctx.moveTo(left1.x, left1.y);
    ctx.lineTo(right1.x, right1.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(left2.x, left2.y);
    ctx.lineTo(right2.x, right2.y);
    ctx.stroke();
    // Nails or rivets at the corners.
    ctx.fillStyle = steel ? PALETTE.steelLight : PALETTE.woodLight;
    for (const c of corners) {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // A strained wood joint glows warning-red before it snaps.
    if (!steel) {
      for (const ci of body.constraints) {
        const c = constraints[ci];
        if (!c || !c.active) continue;
        const warn = 0.10;
        if (c.strain > warn) {
          const a = particles[c.a];
          const b = particles[c.b];
          ctx.strokeStyle = `rgba(229,83,75,${Math.min(0.9, (c.strain - warn) * 6)})`;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
  }

  function drawPlank(body, particles) {
    const a = particles[body.particles[0]];
    const b = particles[body.particles[1]];
    ctx.lineCap = 'round';
    ctx.strokeStyle = body.material === MAT_STEEL ? PALETTE.steel : PALETTE.wood;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.strokeStyle = body.material === MAT_STEEL ? PALETTE.steelDark : PALETTE.woodDark;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  function drawBall(p, radius, color, light) {
    const grad = ctx.createRadialGradient(p.x - radius * 0.35, p.y - radius * 0.4, radius * 0.1, p.x, p.y, radius);
    grad.addColorStop(0, light);
    grad.addColorStop(1, color);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.stroke();
  }

  function drawWheel(p, radius, angle) {
    ctx.fillStyle = PALETTE.wheel;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.stroke();
    ctx.strokeStyle = PALETTE.wheelHub;
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i += 1) {
      const a = angle + (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(a) * (radius - 3), p.y + Math.sin(a) * (radius - 3));
      ctx.stroke();
    }
    ctx.fillStyle = PALETTE.wheelHub;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawParts(physics) {
    const { particles, constraints, bodies } = physics;
    // Ropes and chains first, under the bodies.
    for (const body of bodies) {
      if (!body.alive || body.kind !== 'wrecker') continue;
      ctx.strokeStyle = PALETTE.rope;
      ctx.lineWidth = 3;
      ctx.beginPath();
      body.particles.forEach((pi, i) => {
        const p = particles[pi];
        if (!p.active) return;
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      const ball = particles[body.particles[body.particles.length - 1]];
      if (ball && ball.active) drawBall(ball, 30, '#3a3f4a', '#7d8590');
    }
    for (const body of bodies) {
      if (!body.alive) continue;
      if (body.kind === 'block') drawBlock(body, particles, constraints);
      else if (body.kind === 'plank') drawPlank(body, particles);
      else if (body.kind === 'ball') {
        const p = particles[body.particles[0]];
        if (p.active) drawBall(p, 16, PALETTE.ball, PALETTE.ballLight);
      } else if (body.kind === 'wheel') {
        const p = particles[body.particles[0]];
        if (p.active) drawWheel(p, 20, p.angle);
      }
    }
    // A lone wrecking ball whose chain was cut draws as a heavy ball.
    for (const p of particles) {
      if (p.active && p.kind === 'wreckball') drawBall(p, 30, '#3a3f4a', '#7d8590');
    }
  }

  function drawBlast(blast) {
    if (!blast) return;
    const t = blast.age / 0.6;
    const r = blast.radius * (0.3 + t * 0.9);
    ctx.strokeStyle = `rgba(229,83,75,${(1 - t) * 0.9})`;
    ctx.lineWidth = 6 * (1 - t) + 1;
    ctx.beginPath();
    ctx.arc(blast.x, blast.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(255,217,77,${(1 - t) * 0.25})`;
    ctx.beginPath();
    ctx.arc(blast.x, blast.y, r * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawGhost(world, pointer) {
    if (!pointer) return;
    const { tool } = world.state;
    const p = pointer;
    if (p.x < 0 || p.x > FIELD.width || p.y < 0 || p.y > FIELD.height) return;
    if (tool === TOOL_BLOCK || tool === TOOL_STEEL) {
      const gx = Math.round(p.x / 16) * 16;
      const gy = Math.round(p.y / 16) * 16;
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = tool === TOOL_STEEL ? PALETTE.steel : PALETTE.wood;
      ctx.fillRect(gx - 32, gy - 32, 64, 64);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.strokeRect(gx - 32, gy - 32, 64, 64);
    } else if (tool === TOOL_PLANK && world.plankStart) {
      ctx.strokeStyle = 'rgba(217,163,95,0.9)';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(world.plankStart.x, world.plankStart.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      const len = Math.hypot(p.x - world.plankStart.x, p.y - world.plankStart.y);
      text(`${Math.round(len)} px`, (world.plankStart.x + p.x) / 2, (world.plankStart.y + p.y) / 2 - 14, 14, '#fff', 'center', '700');
    } else if (tool === TOOL_BOMB) {
      ctx.strokeStyle = 'rgba(229,83,75,0.8)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 230, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(229,83,75,0.15)';
      ctx.fill();
      text('BOOM', p.x, p.y - 240, 16, PALETTE.danger, 'center', '800');
    } else if (tool === TOOL_ERASE) {
      ctx.strokeStyle = 'rgba(229,83,75,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 46, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawHeightMeter(world) {
    const x = FIELD.width - 34;
    const top = 120;
    const bottom = FIELD.groundY - 10;
    ctx.fillStyle = 'rgba(29,38,54,0.75)';
    ctx.fillRect(x - 8, top, 16, bottom - top);
    const starY = top + ((STAR.y - 70) / (FIELD.groundY - 70)) * (bottom - top);
    ctx.fillStyle = PALETTE.star;
    starPath(ctx, x, Math.max(top + 12, Math.min(bottom - 12, starY)), 10);
    ctx.fill();
    const h = world.state.height;
    const frac = Math.min(1, h / (FIELD.groundY - STAR.y));
    const hy = bottom - frac * (bottom - top);
    ctx.fillStyle = PALETTE.accent;
    ctx.fillRect(x - 8, hy, 16, bottom - hy);
    ctx.fillStyle = '#fff';
    ctx.font = font(12, '700');
    ctx.textAlign = 'center';
    ctx.fillText(`${h}`, x, top - 8);
  }

  function drawHud(world, best) {
    const s = world.state;
    ctx.textBaseline = 'alphabetic';
    text(`SCORE ${s.score}`, 20, 44, 26, '#fff', 'left', '800');
    text(`BEST ${Math.max(best, s.score)}`, 20, 72, 15, 'rgba(255,255,255,0.75)', 'left', '600');
    const modeLabel = s.mode === 'star' ? 'REACH THE STAR' : s.mode === 'knock' ? 'KNOCKDOWN' : 'FREE BUILD';
    text(modeLabel, FIELD.width / 2, 40, 20, '#fff', 'center', '800');
    const goal = s.mode === 'star'
      ? `Build up to the star — height ${s.height}px`
      : s.mode === 'knock'
        ? `Topple the red tower — cannon balls left: ${s.ballsLeft} (F to fire)`
        : `${s.parts} parts standing`;
    text(goal, FIELD.width / 2, 66, 15, 'rgba(255,255,255,0.85)', 'center', '600');
    text(s.moon ? 'MOON GRAVITY' : 'EARTH GRAVITY', FIELD.width - 20, 40, 15, '#fff', 'right', '700');
    text(`${s.parts} parts`, FIELD.width - 20, 66, 15, 'rgba(255,255,255,0.75)', 'right', '600');
    if (s.hint) {
      text(s.hint, FIELD.width / 2, FIELD.groundY - 24, 17, '#fff', 'center', '600');
    }
    drawHeightMeter(world);
  }

  function drawBanner(title, sub) {
    ctx.fillStyle = 'rgba(16,22,35,0.72)';
    ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    ctx.fillStyle = PALETTE.panel;
    const w = 640;
    const h = 220;
    ctx.fillRect((FIELD.width - w) / 2, (FIELD.height - h) / 2, w, h);
    ctx.strokeStyle = PALETTE.panelEdge;
    ctx.lineWidth = 3;
    ctx.strokeRect((FIELD.width - w) / 2, (FIELD.height - h) / 2, w, h);
    text(title, FIELD.width / 2, FIELD.height / 2 - 18, 52, PALETTE.accent, 'center', '800');
    text(sub, FIELD.width / 2, FIELD.height / 2 + 34, 22, PALETTE.text, 'center', '600');
  }

  /** Paint one frame: the field, the parts, the effects, then the HUD or a panel. */
  function draw(world, effects, screen, best, pointer) {
    resize();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = PALETTE.backdrop;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x + effects.shakeX, view.y + effects.shakeY);
    const elapsed = world.state.elapsed;
    drawSky(elapsed);
    if (world.state.mode === 'star') drawStarGoal(elapsed);
    drawCrane(world.wrecker ? { anchorX: world.physics.particles[world.wrecker.anchor].x } : null);
    drawGround();
    // The knockdown target gets a red flag so the goal reads at a glance.
    if (world.state.mode === 'knock') {
      ctx.fillStyle = PALETTE.target;
      ctx.fillRect(KNOCKDOWN.baseX - 8, FIELD.groundY - KNOCKDOWN.floors * 64 - 52, 4, 52);
      ctx.beginPath();
      ctx.moveTo(KNOCKDOWN.baseX - 4, FIELD.groundY - KNOCKDOWN.floors * 64 - 52);
      ctx.lineTo(KNOCKDOWN.baseX + 34, FIELD.groundY - KNOCKDOWN.floors * 64 - 40);
      ctx.lineTo(KNOCKDOWN.baseX - 4, FIELD.groundY - KNOCKDOWN.floors * 64 - 28);
      ctx.closePath();
      ctx.fill();
    }
    drawParts(world.physics);
    drawBlast(world.lastBlast);
    // Dust and floating score text.
    for (const d of effects.dust) {
      if (!d.active) continue;
      ctx.globalAlpha = Math.max(0, d.life / d.max) * 0.8;
      ctx.fillStyle = d.color;
      ctx.beginPath();
      ctx.arc(d.x, d.y, d.size * (1 + (1 - d.life / d.max)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const t of effects.texts) {
      if (!t.active) continue;
      ctx.globalAlpha = Math.max(0, t.life / t.max);
      text(t.value, t.x, t.y, 20, '#fff', 'center', '800');
    }
    ctx.globalAlpha = 1;
    if (screen === SCREEN_PLAY || screen === SCREEN_WIN) drawGhost(world, pointer);
    drawHud(world, best);
    if (screen === SCREEN_TITLE) {
      // The title and mode buttons are an HTML overlay; the canvas only dims the scene.
      ctx.fillStyle = 'rgba(16,22,35,0.45)';
      ctx.fillRect(0, 0, FIELD.width, FIELD.height);
    } else if (screen === SCREEN_PAUSED) {
      drawBanner('PAUSED', 'Press P or click Resume to keep building.');
    } else if (screen === SCREEN_WIN) {
      drawBanner(world.state.winText || 'YOU WIN!', `Score ${world.state.score} — press R to play again.`);
    }
  }

  return { draw, resize, get view() { return view; } };
}
