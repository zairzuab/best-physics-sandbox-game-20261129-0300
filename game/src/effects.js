// Transient visual effects, kept apart from the world so the simulation never knows about
// them: dust puffs where things hit the ground, splinters where wood snaps, a flash ring
// where a bomb goes off, floating score text, and the camera shake that sells a collapse.
// Everything is pooled and recycled; nothing here allocates in the hot loop.
import { FIELD } from './config.js';

const MAX_DUST = 160;
const MAX_TEXTS = 24;

function makeDust() {
  return { active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, size: 4, color: '#cbb89a' };
}

function makeText() {
  return { active: false, x: 0, y: 0, life: 0, max: 1, value: '' };
}

export function createEffects(random) {
  const dust = [];
  const texts = [];
  for (let i = 0; i < MAX_DUST; i += 1) dust.push(makeDust());
  for (let i = 0; i < MAX_TEXTS; i += 1) texts.push(makeText());
  let shake = 0;
  let shakeX = 0;
  let shakeY = 0;

  function freeDust() {
    for (const d of dust) if (!d.active) return d;
    return null;
  }

  function puff(x, y, count, color, speed) {
    for (let i = 0; i < count; i += 1) {
      const d = freeDust();
      if (d === null) return;
      d.active = true;
      d.x = x + (random() - 0.5) * 14;
      d.y = y + (random() - 0.5) * 8;
      const angle = -Math.PI / 2 + (random() - 0.5) * 2.2;
      const v = speed * (0.4 + random() * 0.8);
      d.vx = Math.cos(angle) * v;
      d.vy = Math.sin(angle) * v;
      d.max = 0.5 + random() * 0.5;
      d.life = d.max;
      d.size = 3 + random() * 6;
      d.color = color;
    }
  }

  /** A burst of wood splinters at a snapped joint. */
  function splinters(x, y) {
    puff(x, y, 10, '#d9a35f', 190);
    puff(x, y, 6, '#8a5c28', 130);
  }

  /** Ground dust where a body hit hard. */
  function impactDust(x, y, strength) {
    puff(x, y, Math.min(14, 4 + Math.floor(strength / 60)), '#cbb89a', 120);
  }

  /** A ring of dust and smoke at a blast. */
  function blast(x, y) {
    puff(x, y, 26, '#b9b2a4', 320);
    puff(x, y, 12, '#e5534b', 260);
  }

  function floatText(x, y, value) {
    for (const t of texts) {
      if (t.active) continue;
      t.active = true;
      t.x = x;
      t.y = y;
      t.life = 1.1;
      t.max = 1.1;
      t.value = value;
      return;
    }
  }

  function addShake(amount) {
    shake = Math.min(16, shake + amount);
  }

  function step(dt) {
    for (const d of dust) {
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) { d.active = false; continue; }
      d.vy += 320 * dt;
      d.vx *= 0.985;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y > FIELD.groundY - 2) { d.y = FIELD.groundY - 2; d.vy = 0; d.vx *= 0.9; }
    }
    for (const t of texts) {
      if (!t.active) continue;
      t.life -= dt;
      t.y -= 34 * dt;
      if (t.life <= 0) t.active = false;
    }
    if (shake > 0.2) {
      shake *= Math.pow(0.02, dt);
      shakeX = (random() - 0.5) * shake;
      shakeY = (random() - 0.5) * shake;
    } else {
      shake = 0;
      shakeX = 0;
      shakeY = 0;
    }
  }

  return {
    dust, texts,
    splinters, impactDust, blast, floatText, addShake, step,
    get shakeX() { return shakeX; },
    get shakeY() { return shakeY; },
  };
}
