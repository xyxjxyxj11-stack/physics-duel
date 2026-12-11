// 抛体决斗: turn-based artillery with exact projectile motion
//   x(t) = x0 + u cosθ t + ½ a_wind t²
//   y(t) = y0 + u sinθ t − ½ g t²
// θ is measured in degrees anticlockwise from +x (0–180), so a player on the right aims near 135°.
import { makeRng, hashSeed } from './rng.js';

export const L = 200;          // world width (m)
export const HW = 95;          // visible world height (m)
export const DX = 0.5;         // terrain sample spacing (m)
export const N = L / DX + 1;
export const TANK_R = 2.2;     // hit radius of a tank (m)
export const MUZZLE = 1.6;     // launch height above tank base (m)
export const DT = 0.01;

export const PLANETS = {
  earth: { name: '地球', emoji: '🌍', g: 9.81, wind: 1.2 },
  mars: { name: '火星', emoji: '🔴', g: 3.71, wind: 0.6 },
  moon: { name: '月球', emoji: '🌕', g: 1.62, wind: 0 },
};

export const WEAPONS = {
  std: { name: '标准弹', emoji: '●', R: 8, dmg: 40, uses: Infinity, speed: 1 },
  heavy: { name: '重炮弹', emoji: '⬤', R: 12, dmg: 55, uses: 2, speed: 0.8 },
  triple: { name: '三连弹', emoji: '⁂', R: 6, dmg: 22, uses: 2, speed: 1, spread: 4 },
};

export function uMax(st, weapon) {
  return Math.sqrt(1.15 * st.g * L) * (WEAPONS[weapon || 'std'].speed);
}

function gauss(rng) {
  const u = Math.max(1e-9, rng.next()), v = rng.next();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

export function makeTerrain(rng) {
  const t = new Array(N);
  const a1 = rng.int(6, 16), a2 = rng.int(3, 8), a3 = rng.int(1, 3);
  const f1 = (2 * Math.PI) / rng.int(140, 240), f2 = (2 * Math.PI) / rng.int(40, 80), f3 = (2 * Math.PI) / rng.int(12, 24);
  const p1 = rng.next() * 6.28, p2 = rng.next() * 6.28, p3 = rng.next() * 6.28;
  const hill = rng.int(0, 28), hillW = rng.int(15, 30);
  for (let i = 0; i < N; i++) {
    const x = i * DX;
    let h = 22 + a1 * Math.sin(f1 * x + p1) + a2 * Math.sin(f2 * x + p2) + a3 * Math.sin(f3 * x + p3);
    h += hill * Math.exp(-(((x - L / 2) / hillW) ** 2));
    t[i] = Math.max(4, Math.min(60, h));
  }
  return t;
}

export function groundAt(st, x) {
  if (x <= 0) return st.terrain[0];
  if (x >= L) return st.terrain[N - 1];
  const i = Math.floor(x / DX), f = x / DX - i;
  return st.terrain[i] * (1 - f) + st.terrain[Math.min(N - 1, i + 1)] * f;
}

export function newDuel({ seed, planet }) {
  const s = seed >>> 0;
  const rng = makeRng(hashSeed(s, 'duel'));
  const P = PLANETS[planet || 'earth'];
  const st = {
    seed: s, planet: planet || 'earth', g: P.g, terrain: makeTerrain(rng), rng,
    wind: 0, turn: 0, shots: 0, over: false, winner: null,
    players: [
      { x: rng.int(14, 34), hp: 100, ammo: { heavy: WEAPONS.heavy.uses, triple: WEAPONS.triple.uses }, last: null, aim: { theta: 50, u: 0 } },
      { x: L - rng.int(14, 34), hp: 100, ammo: { heavy: WEAPONS.heavy.uses, triple: WEAPONS.triple.uses }, last: null, aim: { theta: 130, u: 0 } },
    ],
  };
  st.players.forEach(p => { p.aim.u = Math.round(uMax(st) * 0.6); });
  st.wind = rollWind(st, 0);
  return st;
}

function rollWind(st, prev) {
  const max = PLANETS[st.planet].wind;
  if (!max) return 0;
  const w = prev + (st.rng.next() * 2 - 1) * max * 0.5;
  return Math.round(Math.max(-max, Math.min(max, w)) * 10) / 10;
}

export const tankY = (st, i) => groundAt(st, st.players[i].x);

// Trace one shell. Returns { points, end: {x,y}, reason: 'ground'|'tank'|'out', hitTank, t, apex }.
export function trace(st, from, theta, u) {
  const p = st.players[from];
  const x0 = p.x, y0 = tankY(st, from) + MUZZLE;
  const th = (theta * Math.PI) / 180;
  const ux = u * Math.cos(th), uy = u * Math.sin(th), ax = st.wind, g = st.g;
  const points = [[x0, y0]];
  let apex = y0;
  for (let k = 1; k < 20000; k++) {
    const t = k * DT;
    const x = x0 + ux * t + 0.5 * ax * t * t;
    const y = y0 + uy * t - 0.5 * g * t * t;
    if (y > apex) apex = y;
    if (k % 3 === 0) points.push([x, y]);
    if (x < -5 || x > L + 5) return { points, end: { x, y }, reason: 'out', hitTank: null, t, apex };
    for (let j = 0; j < st.players.length; j++) {
      if (j === from && t < 0.4) continue;
      if (st.players[j].hp <= 0) continue;
      const tx = st.players[j].x, ty = tankY(st, j) + 1;
      if ((x - tx) ** 2 + (y - ty) ** 2 < TANK_R * TANK_R) { points.push([x, y]); return { points, end: { x, y }, reason: 'tank', hitTank: j, t, apex }; }
    }
    if (x >= 0 && x <= L && y <= groundAt(st, x)) { points.push([x, y]); return { points, end: { x, y }, reason: 'ground', hitTank: null, t, apex }; }
  }
  return { points, end: null, reason: 'out', hitTank: null, t: 200, apex };
}

// Plan a turn's shot(s) without changing state.
export function planShot(st, theta, u, weapon) {
  const w = WEAPONS[weapon];
  const angles = weapon === 'triple' ? [theta - w.spread, theta, theta + w.spread] : [theta];
  const um = uMax(st, weapon);
  const uu = Math.max(0, Math.min(um, u));
  return { weapon, theta, u: uu, from: st.turn, traces: angles.map(a => trace(st, st.turn, a, uu)) };
}

function carve(st, cx, cy, r) {
  for (let i = 0; i < N; i++) {
    const dx = i * DX - cx;
    if (Math.abs(dx) >= r) continue;
    const depth = Math.sqrt(r * r - dx * dx);
    if (st.terrain[i] > cy - depth) st.terrain[i] = Math.max(1, Math.min(st.terrain[i], cy - depth));
  }
}

// Apply a planned shot: damage, craters, ammo, next turn. Returns { damage: [d0, d1], direct }.
export function applyShot(st, plan) {
  const w = WEAPONS[plan.weapon];
  const shooter = st.players[plan.from];
  if (plan.weapon !== 'std') shooter.ammo[plan.weapon] = Math.max(0, shooter.ammo[plan.weapon] - 1);
  const damage = st.players.map(() => 0);
  let direct = false;
  for (const tr of plan.traces) {
    if (!tr.end || tr.reason === 'out') continue;
    const { x, y } = tr.end;
    st.players.forEach((p, j) => {
      if (p.hp <= 0) return;
      let d;
      if (tr.hitTank === j) { d = w.dmg; direct = direct || j !== plan.from; }
      else {
        const dist = Math.hypot(x - p.x, y - (tankY(st, j) + 1));
        d = dist < w.R ? Math.round(w.dmg * (1 - dist / w.R)) : 0;
      }
      damage[j] += d;
    });
    carve(st, x, y, w.R * 0.7);
  }
  st.players.forEach((p, j) => { p.hp = Math.max(0, p.hp - damage[j]); });
  shooter.last = { theta: plan.theta, u: plan.u, points: plan.traces[Math.floor(plan.traces.length / 2)].points };
  shooter.aim = { theta: plan.theta, u: plan.u };
  st.shots += 1;
  const alive = st.players.map(p => p.hp > 0);
  if (!alive[0] || !alive[1]) {
    st.over = true;
    st.winner = alive[0] ? 0 : alive[1] ? 1 : plan.from === 0 ? 1 : 0; // mutual KO: shooter loses
  } else {
    st.turn = 1 - st.turn;
    st.wind = rollWind(st, st.wind);
  }
  return { damage, direct };
}

// Shot report for the learning panel (flat-ground textbook values vs. actual).
export function report(st, tr, theta, u) {
  const th = (theta * Math.PI) / 180;
  const ux = u * Math.cos(th), uy = u * Math.sin(th);
  return { ux, uy, t: tr.t, apexRise: tr.apex - tr.points[0][1], range: tr.end ? Math.abs(tr.end.x - tr.points[0][0]) : null };
}

export const AI_LEVELS = {
  easy: { name: '简单', sTheta: 4, sU: 0.08 },
  normal: { name: '普通', sTheta: 2, sU: 0.035 },
  hard: { name: '困难', sTheta: 0.6, sU: 0.012 },
};

// AI: for several angles, bisect launch speed to land on the target; pick the best, then add aim noise.
export function aiAim(st, level, rngOverride) {
  const me = st.turn, foe = 1 - me;
  const tx = st.players[foe].x;
  const dirRight = tx > st.players[me].x;
  const weapon = st.players[me].ammo.heavy > 0 && st.rng.next() < 0.3 ? 'heavy'
    : st.players[me].ammo.triple > 0 && st.rng.next() < 0.3 ? 'triple' : 'std';
  const um = uMax(st, weapon);
  let best = null;
  for (let a = 20; a <= 85; a += 5) {
    const theta = dirRight ? a : 180 - a;
    let lo = 1, hi = um, sol = null;
    for (let k = 0; k < 22; k++) {
      const mid = (lo + hi) / 2;
      const tr = trace(st, me, theta, mid);
      if (tr.hitTank === foe) { sol = { theta, u: mid, miss: 0 }; break; }
      const ex = tr.end ? tr.end.x : (dirRight ? L + 10 : -10);
      const short = dirRight ? ex < tx : ex > tx;
      if (short) lo = mid; else hi = mid;
      sol = { theta, u: mid, miss: Math.abs(ex - tx) };
    }
    if (!best || sol.miss < best.miss || (sol.miss === best.miss && Math.abs(a - 45) < Math.abs(best.a - 45))) best = Object.assign({ a }, sol);
  }
  const L2 = AI_LEVELS[level] || AI_LEVELS.normal;
  const r = rngOverride || st.rng;
  return {
    weapon,
    theta: Math.round((best.theta + gauss(r) * L2.sTheta) * 10) / 10,
    u: Math.round(best.u * (1 + gauss(r) * L2.sU) * 10) / 10,
  };
}
