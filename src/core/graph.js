// 函数炮台: the shot follows y = f(x) with the shooter as origin and "forward" as +x.
// World: x ∈ [-XMAX, XMAX], y ∈ [-YMAX, YMAX]. The curve is shifted so it passes through the
// shooter: y_world = y0 + f(x_rel) − f(0). Obstacles are circles; explosions punch holes in them.
import { makeRng, hashSeed } from './rng.js';
import { compile } from './expr.js';

export const XMAX = 25, YMAX = 15;
export const SOLDIER_R = 0.7;
export const STEP = 0.01;
export const JUMP = 1.0;        // max |Δy| per step before we call it discontinuous

export function newGraphGame({ seed, perTeam }) {
  const s = seed >>> 0;
  const rng = makeRng(hashSeed(s, 'graph'));
  const st = { seed: s, rng, obstacles: [], holes: [], soldiers: [], turnTeam: 0, ptr: [0, 0], shots: 0, over: false, winner: null };
  const nObs = rng.int(8, 12);
  for (let i = 0; i < nObs; i++) {
    st.obstacles.push({ x: rng.int(-170, 170) / 10, y: rng.int(-130, 130) / 10, r: rng.int(15, 42) / 10 });
  }
  const n = perTeam || 2;
  for (let team = 0; team < 2; team++) {
    for (let k = 0; k < n; k++) {
      let x, y, guard = 0;
      do {
        x = (team === 0 ? -1 : 1) * rng.int(130, 235) / 10;
        y = rng.int(-120, 120) / 10;
        guard++;
      } while (guard < 500 && (solidAt(st, x, y, 1.5) || st.soldiers.some(o => Math.hypot(o.x - x, o.y - y) < 4)));
      st.soldiers.push({ team, x, y, alive: true, name: (team === 0 ? '红' : '蓝') + (k + 1) });
    }
  }
  return st;
}

export function solidAt(st, x, y, margin) {
  const m = margin || 0;
  let inObs = false;
  for (const o of st.obstacles) if ((x - o.x) ** 2 + (y - o.y) ** 2 < (o.r + m) ** 2) { inObs = true; break; }
  if (!inObs) return false;
  if (m) return true;
  for (const h of st.holes) if ((x - h.x) ** 2 + (y - h.y) ** 2 < h.r * h.r) return false;
  return true;
}

export function teamSoldiers(st, team) {
  return st.soldiers.map((s, i) => i).filter(i => st.soldiers[i].team === team);
}

export function activeIndex(st) {
  const list = teamSoldiers(st, st.turnTeam);
  for (let k = 0; k < list.length; k++) {
    const i = list[(st.ptr[st.turnTeam] + k) % list.length];
    if (st.soldiers[i].alive) return i;
  }
  return -1;
}

export const dirOf = (team) => (team === 0 ? 1 : -1);

// Relative coordinates of a world point as seen by soldier i (forward = +x).
export function relative(st, i, x, y) {
  const s = st.soldiers[i];
  return { dx: (x - s.x) * dirOf(s.team), dy: y - s.y };
}

// Simulate a shot from soldier `from` along fn. Pure: does not modify st.
// Returns { path, kills: [{i, at}], end: {x,y}, reason }
export function simulate(st, from, fn) {
  const s = st.soldiers[from];
  const dir = dirOf(s.team);
  const f0 = fn(0);
  if (!isFinite(f0)) return { path: [[s.x, s.y]], kills: [], end: { x: s.x, y: s.y }, reason: 'invalid' };
  const path = [[s.x, s.y]];
  const kills = [];
  const dead = new Set();
  let prevY = s.y;
  for (let k = 1; k < 10000; k++) {
    const xr = k * STEP;
    const x = s.x + dir * xr;
    const fy = fn(xr);
    const y = s.y + fy - f0;
    if (!isFinite(y) || Math.abs(y - prevY) > JUMP) return { path, kills, end: { x, y: prevY }, reason: 'discontinuous' };
    if (k % 5 === 0) path.push([x, y]);
    if (Math.abs(x) > XMAX || Math.abs(y) > YMAX) { path.push([x, y]); return { path, kills, end: { x, y }, reason: 'out' }; }
    for (let j = 0; j < st.soldiers.length; j++) {
      const o = st.soldiers[j];
      if (!o.alive || dead.has(j) || (j === from && xr < 1.2)) continue;
      if ((x - o.x) ** 2 + (y - o.y) ** 2 < SOLDIER_R * SOLDIER_R) { dead.add(j); kills.push({ i: j, at: path.length }); }
    }
    if (solidAt(st, x, y)) { path.push([x, y]); return { path, kills, end: { x, y }, reason: 'obstacle' }; }
    prevY = y;
  }
  return { path, kills, end: path[path.length - 1] && { x: path[path.length - 1][0], y: path[path.length - 1][1] }, reason: 'out' };
}

export function applyGraphShot(st, from, result) {
  for (const k of result.kills) st.soldiers[k.i].alive = false;
  if (result.reason === 'obstacle') st.holes.push({ x: result.end.x, y: result.end.y, r: 1.0 });
  st.shots += 1;
  const alive = [0, 1].map(t => st.soldiers.some(s => s.team === t && s.alive));
  if (!alive[0] || !alive[1]) {
    st.over = true;
    st.winner = alive[0] ? 0 : alive[1] ? 1 : 1 - st.soldiers[from].team;
    return;
  }
  const team = st.turnTeam;
  const list = teamSoldiers(st, team);
  st.ptr[team] = (list.indexOf(from) + 1) % list.length;
  st.turnTeam = 1 - team;
}

// ---------------- AI ----------------
function c(v) { return Number(v.toPrecision(3)); }

export function buildExpr(terms) {
  // terms: [[coef, suffix]] e.g. [[0.02,'x^2'],[-1.5,'x'],[3,'sin(0.2x)']]
  let s = '';
  for (const [k, suf] of terms) {
    const v = c(k);
    if (v === 0) continue;
    const abs = Math.abs(v);
    const coef = abs === 1 && suf ? '' : String(abs);
    s += (s ? (v < 0 ? '-' : '+') : (v < 0 ? '-' : '')) + coef + suf;
  }
  return s || '0';
}

export function aiCandidates(dx, dy) {
  const out = [];
  out.push(buildExpr([[dy / dx, 'x']]));
  for (const b of [-2, -1, -0.5, 0, 0.5, 1, 2]) {
    const a = (dy - b * dx) / (dx * dx);
    out.push(buildExpr([[a, 'x^2'], [b, 'x']]));
  }
  const w = c(Math.PI / dx), w2 = c((2 * Math.PI) / dx);
  for (const A of [-9, -6, -3, 3, 6, 9]) {
    out.push(buildExpr([[dy / dx, 'x'], [A, `sin(${w}x)`]]));
    out.push(buildExpr([[dy / dx, 'x'], [A, `sin(${w2}x)`]]));
  }
  return out;
}

export const GRAPH_AI = {
  easy: { name: '简单', pHit: 0.3, jitter: 0.25 },
  normal: { name: '普通', pHit: 0.6, jitter: 0.12 },
  hard: { name: '困难', pHit: 0.92, jitter: 0.06 },
};

function jitterExpr(expr, rng, amount) {
  return expr.replace(/\d+\.?\d*/g, (m) => String(c(parseFloat(m) * (1 + (rng.next() * 2 - 1) * amount))));
}

// Returns { expr, plannedHit } for the active soldier.
export function aiChoose(st, level) {
  const L = GRAPH_AI[level] || GRAPH_AI.normal;
  const rng = st.rng;
  const me = activeIndex(st);
  const s = st.soldiers[me];
  const enemies = st.soldiers.map((o, i) => i).filter(i => st.soldiers[i].alive && st.soldiers[i].team !== s.team)
    .sort((a, b) => Math.abs(st.soldiers[a].x - s.x) - Math.abs(st.soldiers[b].x - s.x));
  let good = null, fallback = null;
  for (const e of enemies) {
    const { dx, dy } = relative(st, me, st.soldiers[e].x, st.soldiers[e].y);
    if (dx <= 0.5) continue;
    for (const expr of aiCandidates(dx, dy)) {
      const cmp = compile(expr);
      if (!cmp.ok) continue;
      const r = simulate(st, me, cmp.fn);
      const killsFoe = r.kills.some(k => st.soldiers[k.i].team !== s.team);
      const killsFriend = r.kills.some(k => st.soldiers[k.i].team === s.team);
      if (!fallback) fallback = expr;
      if (killsFoe && !killsFriend) { good = expr; break; }
    }
    if (good) break;
  }
  if (good && rng.next() < L.pHit) return { expr: good, plannedHit: true };
  const base = good || fallback || '0.5x';
  return { expr: jitterExpr(base, rng, L.jitter * (good ? 1 : 0.5)), plannedHit: false };
}
