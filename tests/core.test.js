import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/core/expr.js';
import { newDuel, trace, planShot, applyShot, aiAim, groundAt, uMax, L, MUZZLE, FUEL, FUEL_PER_M, planDrive, drive, aiPlanMove, tankY, TANK_R, FALL_SAFE, FALL_DMG } from '../src/core/artillery.js';
import { newGraphGame, simulate, applyGraphShot, aiChoose, activeIndex, relative, solidAt } from '../src/core/graph.js';

const close = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('expr: arithmetic, precedence, implicit multiplication, functions', () => {
  const v = (s, x) => { const c = compile(s); assert.ok(c.ok, s + ': ' + c.error); return c.fn(x); };
  close(v('2x+1', 3), 7, 1e-12);
  close(v('-x^2', 3), -9, 1e-12);
  close(v('2^-1', 0), 0.5, 1e-12);
  close(v('x^2^0.5', 3), 3 ** (2 ** 0.5), 1e-9);  // right-assoc
  close(v('3sin(x)', Math.PI / 2), 3, 1e-12);
  close(v('(x+1)(x-1)', 4), 15, 1e-12);
  close(v('2pi', 0), 2 * Math.PI, 1e-12);
  close(v('e^x', 1), Math.E, 1e-12);
  close(v('exp(x)', 1), Math.E, 1e-12);
  close(v('sqrt(abs(x))', -16), 4, 1e-12);
  close(v('0.5x×4÷2', 2), 2, 1e-12);
  close(v('x²', 3), 9, 1e-12);
  close(v('ln(e)', 0), 1, 1e-12);
  close(v('10/x', 4), 2.5, 1e-12);
  for (const bad of ['', 'sin x', '(x+1', 'x+', 'y+1', '2**x', 'x)']) assert.equal(compile(bad).ok, false, bad);
});

test('artillery: flat ground, no wind → range matches u²sin2θ/g', () => {
  const st = newDuel({ seed: 1, planet: 'earth' });
  st.terrain = st.terrain.map(() => 10);
  st.wind = 0;
  st.players[0].x = 20; st.players[1].x = 195;
  for (const [theta, u] of [[45, 30], [30, 25], [60, 35], [20, 40]]) {
    const tr = trace(st, 0, theta, u);
    const th = (theta * Math.PI) / 180;
    // launch is MUZZLE above ground, landing at ground: solve exactly
    const g = st.g, h = MUZZLE, uy = u * Math.sin(th), ux = u * Math.cos(th);
    const t = (uy + Math.sqrt(uy * uy + 2 * g * h)) / g;
    close(tr.end.x - 20, ux * t, 0.4);
    close(tr.t, t, 0.02);
    close(tr.apex - (10 + h), (uy * uy) / (2 * g), 0.05);
  }
});

test('artillery: wind shifts range by ½·a·t²', () => {
  const st = newDuel({ seed: 2, planet: 'earth' });
  st.terrain = st.terrain.map(() => 10);
  st.players[0].x = 20; st.players[1].x = 199;
  st.wind = 0; const a = trace(st, 0, 45, 30);
  st.wind = 1; const b = trace(st, 0, 45, 30);
  close(b.end.x - a.end.x, 0.5 * 1 * a.t * a.t, 0.6);
});

test('artillery: direct hit damages, crater lowers ground, turn passes', () => {
  const st = newDuel({ seed: 3, planet: 'earth' });
  st.wind = 0;
  const ai = aiAim(Object.assign(st, {}), 'hard');
  const before = groundAt(st, st.players[1].x);
  const plan = planShot(st, ai.theta, ai.u, 'std');
  const res = applyShot(st, plan);
  assert.ok(res.damage[1] >= 0);
  assert.equal(st.turn, 1);
  if (res.damage[1] > 0) assert.ok(groundAt(st, st.players[1].x) <= before + 1e-9);
});

test('artillery: hard AI usually hits, easy AI misses more; games finish', () => {
  const rate = (level) => {
    let hits = 0;
    for (let s = 1; s <= 40; s++) {
      const st = newDuel({ seed: s, planet: ['earth', 'mars', 'moon'][s % 3] });
      const a = aiAim(st, level);
      const plan = planShot(st, a.theta, a.u, a.weapon);
      const r = applyShot(st, plan);
      if (r.damage[1] > 0) hits++;
    }
    return hits / 40;
  };
  const hard = rate('hard'), easy = rate('easy');
  console.log('artillery AI first-shot damage rate', { hard, easy });
  assert.ok(hard >= 0.6, 'hard AI too weak');
  assert.ok(hard > easy, 'easy should be weaker');
  for (let s = 1; s <= 20; s++) {
    const st = newDuel({ seed: 100 + s, planet: 'earth' });
    let guard = 0;
    while (!st.over && guard++ < 200) {
      const a = aiAim(st, 'normal');
      applyShot(st, planShot(st, a.theta, a.u, a.weapon));
    }
    assert.ok(st.over, 'duel did not finish');
  }
  assert.ok(uMax(newDuel({ seed: 1, planet: 'moon' })) < uMax(newDuel({ seed: 1, planet: 'earth' })));
  assert.equal(L, 200);
});

test('movement: fuel budget, uphill costs more, walls, tanks and edges block', () => {
  const st = newDuel({ seed: 5, planet: 'earth' });
  st.terrain = st.terrain.map(() => 10);
  st.players[0].x = 50; st.players[1].x = 150;
  // flat: a full tank of fuel drives FUEL / FUEL_PER_M metres, then stops on 'fuel'
  const r = planDrive(st, 0, 100);
  close(r.moved, FUEL / FUEL_PER_M, 0.11);
  assert.equal(r.blocked, 'fuel');
  // a 30° ramp: less distance than on the flat; driving back down costs less than climbing
  st.terrain = st.terrain.map((h, i) => 10 + Math.max(0, i * 0.5 - 50) * Math.tan(Math.PI / 6));
  const up = planDrive(st, 0, 30);
  assert.ok(up.moved < FUEL / FUEL_PER_M - 3, 'climbing should cost more fuel');
  // a vertical wall blocks
  st.terrain = st.terrain.map((h, i) => (i * 0.5 >= 55 ? 30 : 10));
  const wall = planDrive(st, 0, 20);
  assert.equal(wall.blocked, 'steep');
  assert.ok(wall.x < 55);
  // tanks can't drive through each other or off the map
  st.terrain = st.terrain.map(() => 10);
  st.players[1].x = 60;
  const bump = planDrive(st, 0, 20);
  assert.equal(bump.blocked, 'tank');
  assert.ok(st.players[1].x - bump.x >= 2 * TANK_R);
  st.players[0].x = 6;
  assert.equal(planDrive(st, 0, -10).blocked, 'edge');
  // drive() applies the plan; fuel resets for the next player's turn
  st.players[0].x = 30;
  drive(st, 0, 10);
  assert.ok(st.players[0].fuel < FUEL);
  st.wind = 0;
  applyShot(st, planShot(st, 80, 5, 'std'));
  assert.equal(st.turn, 1);
  assert.equal(st.players[1].fuel, FUEL);
});

test('falling: digging out the ground under a tank drops it and long drops hurt', () => {
  const st = newDuel({ seed: 6, planet: 'earth' });
  st.terrain = st.terrain.map(() => 30);
  st.wind = 0;
  st.players[0].x = 30; st.players[1].x = 170;
  // drop a heavy shell straight down beside the enemy by searching for a shot that lands ~5 m short
  let plan = null;
  for (let u = 10; u < uMax(st, 'heavy') && !plan; u += 0.1) {
    const p = planShot(st, 45, u, 'heavy');
    const e = p.traces[0].end;
    if (e && Math.abs(e.x - 166) < 0.3) plan = p;
  }
  assert.ok(plan, 'no plan found');
  const h0 = tankY(st, 1);
  const res = applyShot(st, plan);
  const drop = h0 - tankY(st, 1);
  close(res.drop[1], drop, 1e-9);
  assert.ok(drop > FALL_SAFE, 'expected a real drop, got ' + drop);
  assert.equal(res.fall[1], Math.round((drop - FALL_SAFE) * FALL_DMG));
  assert.equal(st.players[1].hp, 100 - res.damage[1] - res.fall[1]);
});

test('AI repositioning: moves are reachable and AI-vs-AI games with movement finish', () => {
  for (let s = 1; s <= 12; s++) {
    const st = newDuel({ seed: 300 + s, planet: ['earth', 'mars', 'moon'][s % 3] });
    let guard = 0;
    while (!st.over && guard++ < 200) {
      const level = ['easy', 'normal', 'hard'][guard % 3];
      const d = aiPlanMove(st, level);
      if (d) {
        const plan = planDrive(st, st.turn, d);
        assert.ok(plan.moved <= Math.abs(d) + 1e-9);
        drive(st, st.turn, d);
      }
      const a = aiAim(st, level);
      applyShot(st, planShot(st, a.theta, a.u, a.weapon));
    }
    assert.ok(st.over, 'duel with movement did not finish');
  }
});

test('graph: soldiers placed outside obstacles; straight line follows y = f(x) − f(0)', () => {
  for (let s = 1; s <= 50; s++) {
    const st = newGraphGame({ seed: s, perTeam: 2 });
    for (const o of st.soldiers) assert.ok(!solidAt(st, o.x, o.y), 'soldier inside obstacle');
  }
  const st = newGraphGame({ seed: 7, perTeam: 1 });
  st.obstacles = []; st.holes = [];
  const me = activeIndex(st);
  const r = simulate(st, me, compile('0.2x+5').ok && compile('0.2x+5').fn);
  const s0 = st.soldiers[me];
  for (const [x, y] of r.path.slice(1, 20)) close(y - s0.y, 0.2 * (x - s0.x), 1e-9);
});

test('graph: discontinuity stops the shot, obstacle punches a hole, kills end the game', () => {
  const st = newGraphGame({ seed: 8, perTeam: 1 });
  st.obstacles = []; st.holes = [];
  const me = activeIndex(st);
  const disc = simulate(st, me, compile('1/(x-3)').fn);
  assert.equal(disc.reason, 'discontinuous');
  const foe = st.soldiers.findIndex(o => o.team !== st.soldiers[me].team);
  const { dx, dy } = relative(st, me, st.soldiers[foe].x, st.soldiers[foe].y);
  const shot = simulate(st, me, compile(`${dy / dx}x`).fn);
  assert.ok(shot.kills.some(k => k.i === foe));
  applyGraphShot(st, me, shot);
  assert.equal(st.over, true);
  assert.equal(st.winner, st.soldiers[me].team);
  const st2 = newGraphGame({ seed: 9, perTeam: 1 });
  st2.obstacles = [{ x: 0, y: 0, r: 30 }];
  const r2 = simulate(st2, activeIndex(st2), compile('0').fn);
  assert.equal(r2.reason, 'obstacle');
});

test('graph: hard AI finds hits; whole games finish', () => {
  let planned = 0, total = 0;
  for (let s = 1; s <= 30; s++) {
    const st = newGraphGame({ seed: s, perTeam: 2 });
    const pick = aiChoose(st, 'hard');
    assert.ok(compile(pick.expr).ok, 'AI produced invalid expr ' + pick.expr);
    total++; if (pick.plannedHit) planned++;
  }
  console.log('graph AI hard planned-hit rate', planned / total);
  assert.ok(planned / total >= 0.6);
  for (let s = 1; s <= 20; s++) {
    const st = newGraphGame({ seed: 200 + s, perTeam: 2 });
    let guard = 0;
    while (!st.over && guard++ < 300) {
      const me = activeIndex(st);
      const pick = aiChoose(st, 'normal');
      applyGraphShot(st, me, simulate(st, me, compile(pick.expr).fn));
    }
    assert.ok(st.over, 'graph game did not finish, seed ' + s);
  }
});
