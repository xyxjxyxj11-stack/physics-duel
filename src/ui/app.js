import { C, rr, text, wrap, para, bar, paperBg } from './draw.js';
import { compile, pretty } from '../core/expr.js';
import {
  L as WL, HW, PLANETS, WEAPONS, newDuel, planShot, applyShot, aiAim, uMax, tankY, groundAt, trace, report, AI_LEVELS, MUZZLE,
} from '../core/artillery.js';
import {
  XMAX, YMAX, newGraphGame, simulate, applyGraphShot, aiChoose, activeIndex, relative, dirOf, GRAPH_AI,
} from '../core/graph.js';

const PROFILE_KEY = 'physics_duel_profile_v1';
const TEAM = [{ name: '红方', color: '#c0392b', soft: '#f3c9c2' }, { name: '蓝方', color: '#2f6db5', soft: '#c9dbf3' }];
const ASSIST = { novice: '新手', standard: '标准', hardcore: '硬核' };
const PREVIEW = { novice: 0.3, standard: 0.08, hardcore: 0 };

const DUEL_TIPS = [
  '水平和竖直分开看：uₓ = u cosθ 不变，uᵧ = u sinθ 受重力减小。',
  '同一高度、无风时射程 R = u² sin2θ / g，θ = 45° 最远。',
  '月球 g 只有 1.62 m s⁻²，同样的速度能飞得远得多。',
  '风在这里是一个水平加速度 a，会让落点多偏 ½at²。',
  '飞到最高点时竖直速度为 0，最大高度 H = uᵧ² / 2g。',
];
const GRAPH_TIPS = [
  '你永远站在原点，面朝 x 正方向。曲线一定穿过你，所以常数项没有用。',
  'y = kx 是直线：k = Δy / Δx 正好对准敌人（如果中间没有障碍）。',
  'y = ax² + bx 是抛物线：a 决定弯曲程度和开口方向。',
  'y = A·sin(bx)：A 是振幅，b 越大波越密。周期 = 2π / b。',
  '像 1/(x−3) 这样的函数在 x = 3 断开，炮弹会在断点爆炸。',
];

export function createApp(P) {
  const { ctx, W, H } = P;
  const SL = P.safe.l + 6, SR = P.safe.r + 6, SB = P.safe.b;
  const CAP = P.capsule || { x: W - 95, y: 8, w: 87, h: 32 };

  const S = {
    scene: 'title', hits: [], block: false, now: Date.now(), toast: null, fx: [],
    cfg: { mode: 'duel', opp: 'normal', planet: 'earth', assist: 'novice', perTeam: 2 },
    profile: Object.assign({ duel: {}, graph: {}, games: 0 }, P.storage.get(PROFILE_KEY) || {}),
    duel: null, graph: null, anim: null, result: null, aiAt: 0, aiPlan: null,
    weapon: 'std', exprs: ['', ''], lastPath: [null, null], err: '', marker: null, aiming: false, downHit: null, helpOpen: false, tip: 0,
  };

  // ---------------- helpers ----------------
  const saveProfile = () => P.storage.set(PROFILE_KEY, S.profile);
  const toast = (t, ms) => { S.toast = { text: t, t: S.now, ms: ms || 2200 }; };
  const isHumanTurn = () => {
    if (S.cfg.opp === 'pvp') return true;
    if (S.scene === 'duel') return S.duel.turn === 0;
    if (S.scene === 'graph') return S.graph.turnTeam === 0;
    return true;
  };

  function hit(x, y, w, h, onTap) { if (!S.block && onTap) S.hits.push({ x, y, w, h, onTap }); }
  function findHit(x, y) {
    for (let i = S.hits.length - 1; i >= 0; i--) {
      const h = S.hits[i];
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
    }
    return null;
  }
  function btn(x, y, w, h, label, onTap, opt) {
    opt = opt || {};
    const dis = !!opt.disabled;
    rr(ctx, x, y, w, h, opt.r || 9, dis ? '#cfc8ba' : (opt.fill || C.blue), opt.stroke || null, opt.lw);
    text(ctx, label, x + w / 2, y + h / 2 + 1, { size: opt.size || 14, bold: opt.bold !== false, color: dis ? '#8d877b' : (opt.color || C.white), align: 'center' });
    if (!dis) hit(x, y, w, h, onTap);
  }
  function choice(x, y, w, h, label, active, onTap) {
    btn(x, y, w, h, label, onTap, { fill: active ? C.ink : C.white, color: active ? C.white : C.ink, stroke: active ? null : '#bdb4a2', size: 13 });
  }

  // ---------------- input ----------------
  P.handlers.down = (x, y) => {
    S.downHit = findHit(x, y);
    if (!S.downHit && S.scene === 'duel' && canAim()) { S.aiming = true; aimTo(x, y); }
    else if (!S.downHit && S.scene === 'graph' && !S.result) markPoint(x, y);
  };
  P.handlers.move = (x, y) => { if (S.aiming) aimTo(x, y); };
  P.handlers.up = (x, y) => {
    if (S.aiming) { S.aiming = false; return; }
    const d = S.downHit; S.downHit = null;
    if (!d) return;
    // tap regions are rebuilt every frame, so match by position, not object identity
    const h = findHit(x, y);
    if (h && h.x === d.x && h.y === d.y && h.w === d.w && h.h === d.h) { h.onTap(x, y); render(); }
  };

  // ================= TITLE =================
  function drawTitle() {
    text(ctx, '物理对决', W / 2, 52, { size: 34, bold: true, align: 'center' });
    text(ctx, 'A-Level Physics & Maths · 回合制对战', W / 2, 84, { size: 13, color: C.soft, align: 'center' });
    const cw = Math.min(300, (W - SL - SR - 60) / 2), ch = 170, gap = 24;
    const x0 = (W - cw * 2 - gap) / 2, y0 = 112;
    const card = (x, mode, emoji, title, sub, lines, color) => {
      rr(ctx, x, y0, cw, ch, 16, C.white, color, 2.5);
      text(ctx, emoji, x + 34, y0 + 36, { size: 30, align: 'center' });
      text(ctx, title, x + 62, y0 + 30, { size: 22, bold: true, color });
      text(ctx, sub, x + 62, y0 + 52, { size: 12, color: C.soft });
      lines.forEach((ln, i) => text(ctx, '· ' + ln, x + 20, y0 + 86 + i * 22, { size: 13 }));
      hit(x, y0, cw, ch, () => { S.cfg.mode = mode; S.scene = 'setup'; S.tip = Math.floor(Math.random() * 5); });
    };
    card(x0, 'duel', '🎯', '抛体决斗', '物理 · 抛体运动', ['拖动瞄准：角度 θ + 速度 u', '地球 / 火星 / 月球，风会变', '可破坏地形，三种炮弹'], C.red);
    card(x0 + cw + gap, 'graph', '📈', '函数炮台', '数学 · 函数图像', ['输入 y = f(x)，炮弹沿曲线飞', '绕过障碍，消灭对面全队', '直线、抛物线、正弦随你写'], C.blue);
    const st = S.profile;
    text(ctx, `已对战 ${st.games || 0} 局`, W / 2, y0 + ch + 30, { size: 12, color: C.soft, align: 'center' });
  }

  // ================= SETUP =================
  function drawSetup() {
    const m = S.cfg.mode;
    const isDuel = m === 'duel';
    text(ctx, isDuel ? '🎯 抛体决斗' : '📈 函数炮台', SL + 20, 30, { size: 20, bold: true, color: isDuel ? C.red : C.blue });
    btn(SL + 14 + 170, 14, 64, 30, '‹ 返回', () => { S.scene = 'title'; }, { fill: C.soft, size: 12 });
    let y = 64;
    const lx = SL + 20, cx = SL + 110, bw = 74, bh = 32, gap = 8;
    text(ctx, '对手', lx, y + bh / 2, { size: 14, bold: true });
    [['easy', '人机·简单'], ['normal', '人机·普通'], ['hard', '人机·困难'], ['pvp', '同机双人']].forEach(([k, lab], i) =>
      choice(cx + i * (bw + 14 + gap), y, bw + 14, bh, lab, S.cfg.opp === k, () => { S.cfg.opp = k; }));
    y += 46;
    if (isDuel) {
      text(ctx, '星球', lx, y + bh / 2, { size: 14, bold: true });
      Object.keys(PLANETS).forEach((k, i) => {
        const p = PLANETS[k];
        choice(cx + i * (bw + 14 + gap), y, bw + 14, bh, `${p.emoji} ${p.name}`, S.cfg.planet === k, () => { S.cfg.planet = k; });
      });
      text(ctx, `g = ${PLANETS[S.cfg.planet].g} m s⁻²`, cx + 3 * (bw + 14 + gap) + 4, y + bh / 2, { size: 12, color: C.soft });
      y += 46;
      text(ctx, '瞄准辅助', lx, y + bh / 2, { size: 14, bold: true });
      Object.keys(ASSIST).forEach((k, i) => choice(cx + i * (bw + 14 + gap), y, bw + 14, bh, ASSIST[k], S.cfg.assist === k, () => { S.cfg.assist = k; }));
      text(ctx, { novice: '显示 30% 弹道', standard: '显示 8% 弹道', hardcore: '全靠计算' }[S.cfg.assist], cx + 3 * (bw + 14 + gap) + 4, y + bh / 2, { size: 12, color: C.soft });
    } else {
      text(ctx, '每队人数', lx, y + bh / 2, { size: 14, bold: true });
      [1, 2, 3].forEach((n, i) => choice(cx + i * (bw + 14 + gap), y, bw + 14, bh, `${n} 人`, S.cfg.perTeam === n, () => { S.cfg.perTeam = n; }));
      y += 46;
      text(ctx, '坐标辅助', lx, y + bh / 2, { size: 14, bold: true });
      [['novice', '新手'], ['standard', '标准']].forEach(([k, lab], i) => choice(cx + i * (bw + 14 + gap), y, bw + 14, bh, lab, S.cfg.assist !== 'standard' ? k === 'novice' : k === 'standard', () => { S.cfg.assist = k; }));
      text(ctx, S.cfg.assist === 'standard' ? '点场地看坐标' : '显示敌人相对坐标 + 曲线开头', cx + 2 * (bw + 14 + gap) + 4, y + bh / 2, { size: 12, color: C.soft });
    }
    y += 56;
    const tips = isDuel ? DUEL_TIPS : GRAPH_TIPS;
    rr(ctx, lx, y, W - SL - SR - 40, 48, 10, '#fff6d8', '#e5cf8a', 1);
    text(ctx, '💡 ' + tips[S.tip % tips.length], lx + 12, y + 24, { size: 13 });
    hit(lx, y, W - SL - SR - 40, 48, () => { S.tip += 1; });
    y += 62;
    btn(W / 2 - 90, Math.min(y, H - SB - 58), 180, 46, '开 始 对 战', startGame, { fill: isDuel ? C.red : C.blue, size: 17 });
  }

  function startGame() {
    const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
    S.result = null; S.anim = null; S.fx = []; S.aiAt = 0; S.aiPlan = null; S.err = ''; S.marker = null; S.weapon = 'std';
    if (S.cfg.mode === 'duel') {
      S.duel = newDuel({ seed, planet: S.cfg.planet });
      S.scene = 'duel';
      toast(S.cfg.opp === 'pvp' ? '红方先手：在场地上拖动瞄准，再点「开火」' : '在场地上拖动瞄准（方向 = 角度，长度 = 速度），再点「开火」', 3500);
    } else {
      S.graph = newGraphGame({ seed, perTeam: S.cfg.perTeam });
      S.exprs = ['', ''];
      S.lastPath = [null, null];
      S.scene = 'graph';
      toast('输入函数 y = f(x)，点「发射」。你在原点，面朝 x 正方向', 3500);
    }
  }

  function finish(winner) {
    const mode = S.cfg.mode, opp = S.cfg.opp;
    S.profile.games = (S.profile.games || 0) + 1;
    const rec = S.profile[mode][opp] || [0, 0];
    if (opp !== 'pvp') { if (winner === 0) rec[0]++; else rec[1]++; }
    S.profile[mode][opp] = rec;
    saveProfile();
    S.result = { winner, at: S.now };
  }

  function drawResult() {
    const R = S.result;
    if (!R || S.now - R.at < 900) return;
    ctx.fillStyle = C.dim; ctx.fillRect(0, 0, W, H);
    hit(0, 0, W, H, () => {});
    const w = 340, h = 210, x = (W - w) / 2, y = (H - h) / 2;
    rr(ctx, x, y, w, h, 16, C.white, C.ink, 2);
    const pvp = S.cfg.opp === 'pvp';
    const title = pvp ? `🏆 ${TEAM[R.winner].name}获胜！` : (R.winner === 0 ? '🏆 你赢了！' : '💥 你输了');
    text(ctx, title, W / 2, y + 40, { size: 24, bold: true, align: 'center', color: pvp ? TEAM[R.winner].color : (R.winner === 0 ? C.green : C.red) });
    const shots = S.cfg.mode === 'duel' ? S.duel.shots : S.graph.shots;
    let line = `共 ${shots} 发`;
    if (!pvp) {
      const rec = S.profile[S.cfg.mode][S.cfg.opp] || [0, 0];
      const lv = (S.cfg.mode === 'duel' ? AI_LEVELS : GRAPH_AI)[S.cfg.opp].name;
      line += ` · 对${lv}人机战绩 ${rec[0]} 胜 ${rec[1]} 负`;
    }
    text(ctx, line, W / 2, y + 76, { size: 13, color: C.soft, align: 'center' });
    btn(x + 20, y + 110, 140, 42, '再来一局', startGame, { fill: C.green });
    btn(x + w - 160, y + 110, 140, 42, '主菜单', () => { S.scene = 'title'; S.result = null; }, { fill: C.ink });
    if (P.isWx) btn(x + 20, y + 160, w - 40, 36, '📤 分享给同学', () => P.share(S.cfg.mode === 'duel' ? '我在「抛体决斗」里算准了弹道，来挑战我！' : '我在「函数炮台」里用一个函数打穿了全场，来试试！'), { fill: C.purple, size: 13 });
  }

  // ================= DUEL =================
  let ds = 1, dox = 0;
  const sx = (x) => dox + x * ds;
  const sy = (y) => H - y * ds;

  function canAim() { return S.duel && !S.duel.over && !S.anim && isHumanTurn() && !S.result; }

  function aimTo(x, y) {
    const st = S.duel, me = st.turn;
    const tx = sx(st.players[me].x), ty = sy(tankY(st, me) + MUZZLE);
    const dx = x - tx, dy = ty - y;
    let th = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (th < 0) th = dx >= 0 ? 0 : 180;
    const um = uMax(st, S.weapon);
    const len = Math.hypot(dx, dy);
    const u = Math.min(um, (len / (Math.min(W, H) * 0.55)) * um);
    st.players[me].aim = { theta: Math.round(th * 2) / 2, u: Math.round(u * 10) / 10 };
  }

  function nudge(dt, du) {
    const st = S.duel, a = st.players[st.turn].aim;
    a.theta = Math.max(0, Math.min(180, Math.round((a.theta + dt) * 2) / 2));
    a.u = Math.max(0, Math.min(uMax(st, S.weapon), Math.round((a.u + du) * 10) / 10));
  }

  function fireDuel(theta, u, weapon) {
    const st = S.duel;
    const plan = planShot(st, theta, u, weapon);
    const tmax = Math.max(...plan.traces.map(t => t.t));
    S.anim = { kind: 'duel', plan, start: S.now, dur: Math.max(900, Math.min(2600, tmax * 450)) };
    S.weapon = 'std';
  }

  function finishDuelAnim() {
    const st = S.duel, plan = S.anim.plan;
    S.anim = null;
    const res = applyShot(st, plan);
    for (const tr of plan.traces) if (tr.end && tr.reason !== 'out') S.fx.push({ kind: 'boom', x: sx(tr.end.x), y: sy(tr.end.y), r: WEAPONS[plan.weapon].R * ds, t: S.now });
    res.damage.forEach((d, j) => {
      if (d > 0) S.fx.push({ kind: 'num', text: `-${d}`, color: C.red, x: sx(st.players[j].x), y: sy(tankY(st, j)) - 40, t: S.now });
    });
    const mid = plan.traces[Math.floor(plan.traces.length / 2)];
    const r = report(st, mid, plan.theta, plan.u);
    const parts = [`飞行 ${r.t.toFixed(2)} s`, `最高 +${r.apexRise.toFixed(1)} m`];
    if (r.range != null && mid.reason !== 'out') parts.push(`水平位移 ${r.range.toFixed(1)} m`); else parts.push('飞出场地');
    if (res.direct) parts.unshift('🎯 直击！');
    toast(parts.join(' · '), 2600);
    if (st.over) finish(st.winner);
    else S.aiAt = 0;
  }

  function duelAI() {
    const st = S.duel;
    if (st.over || S.anim || isHumanTurn() || S.result) return;
    if (!S.aiAt) { S.aiAt = S.now + 900; S.aiPlan = null; return; }
    if (S.now < S.aiAt) return;
    if (!S.aiPlan) {
      S.aiPlan = aiAim(st, S.cfg.opp);
      st.players[st.turn].aim = { theta: S.aiPlan.theta, u: S.aiPlan.u };
      S.aiAt = S.now + 700;
      return;
    }
    const p = S.aiPlan; S.aiPlan = null; S.aiAt = 0;
    fireDuel(p.theta, p.u, p.weapon);
  }

  function drawDuel() {
    const st = S.duel;
    duelAI();
    ds = Math.min((W - SL - SR) / WL, H / HW);
    dox = SL + (W - SL - SR - WL * ds) / 2;
    // sky
    const sky = { earth: ['#cfe6f7', '#f4f1e6'], mars: ['#e9b48f', '#f6dcc4'], moon: ['#1d2230', '#3b4152'] }[st.planet];
    const grd = ctx.createLinearGradient(0, 0, 0, H);
    grd.addColorStop(0, sky[0]); grd.addColorStop(1, sky[1]);
    ctx.fillStyle = grd; ctx.fillRect(0, 0, W, H);
    if (st.planet === 'moon') {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      for (let i = 0; i < 60; i++) ctx.fillRect((i * 137.5) % W, (i * 61.7) % (H * 0.6), 1.5, 1.5);
    }
    // terrain
    const ground = { earth: ['#7fae5a', '#5d8a3f'], mars: ['#b5532f', '#8e3d22'], moon: ['#9a9a9a', '#6e6e6e'] }[st.planet];
    ctx.beginPath(); ctx.moveTo(sx(0), H);
    for (let i = 0; i < st.terrain.length; i += 2) ctx.lineTo(sx(i * 0.5), sy(st.terrain[i]));
    ctx.lineTo(sx(WL), sy(st.terrain[st.terrain.length - 1])); ctx.lineTo(sx(WL), H); ctx.closePath();
    ctx.fillStyle = ground[0]; ctx.fill();
    ctx.strokeStyle = ground[1]; ctx.lineWidth = 2; ctx.stroke();
    // previous shots
    st.players.forEach((p, j) => {
      if (!p.last) return;
      ctx.save(); ctx.globalAlpha = 0.35; ctx.strokeStyle = TEAM[j].color; ctx.setLineDash([3, 5]); ctx.lineWidth = 1.5;
      ctx.beginPath(); p.last.points.forEach(([x, y], k) => (k ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.stroke();
      ctx.restore();
    });
    // aim preview (assist)
    const me = st.turn;
    const aim = st.players[me].aim;
    if (!S.anim && !st.over && isHumanTurn() && PREVIEW[S.cfg.assist] > 0) {
      const tr = trace(st, me, aim.theta, Math.min(aim.u, uMax(st, S.weapon)));
      const n = Math.max(2, Math.floor(tr.points.length * PREVIEW[S.cfg.assist]));
      ctx.save(); ctx.strokeStyle = 'rgba(40,40,40,0.75)'; ctx.setLineDash([2, 4]); ctx.lineWidth = 2;
      ctx.beginPath(); tr.points.slice(0, n).forEach(([x, y], k) => (k ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.stroke();
      ctx.restore();
    }
    // tanks
    st.players.forEach((p, j) => {
      const gx = sx(p.x), gy = sy(tankY(st, j));
      const a = (p.aim.theta * Math.PI) / 180;
      ctx.strokeStyle = C.ink; ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(gx, gy - MUZZLE * ds); ctx.lineTo(gx + Math.cos(a) * 16, gy - MUZZLE * ds - Math.sin(a) * 16); ctx.stroke();
      rr(ctx, gx - 11, gy - 10, 22, 11, 4, p.hp > 0 ? TEAM[j].color : '#777', C.ink, 1.5);
      ctx.beginPath(); ctx.arc(gx, gy - 10, 6, Math.PI, 0); ctx.fillStyle = p.hp > 0 ? TEAM[j].color : '#777'; ctx.fill(); ctx.stroke();
      if (j === me && !st.over && !S.anim) { ctx.beginPath(); ctx.arc(gx, gy - 6, 20 + 2 * Math.sin(S.now / 150), 0, Math.PI * 2); ctx.strokeStyle = TEAM[j].color; ctx.lineWidth = 1.5; ctx.stroke(); }
      if (S.cfg.assist === 'novice' && j !== me && !st.over) {
        const dxm = Math.abs(p.x - st.players[me].x), dym = tankY(st, j) - tankY(st, me);
        text(ctx, `Δx ${dxm.toFixed(0)} m · Δy ${dym >= 0 ? '+' : ''}${dym.toFixed(0)} m`, gx, gy - 30, { size: 11, bold: true, color: C.ink, align: 'center' });
      }
    });
    // aim arrow while aiming
    if (canAim()) {
      const p = st.players[me];
      const gx = sx(p.x), gy = sy(tankY(st, me) + MUZZLE);
      const a = (aim.theta * Math.PI) / 180;
      const len = (aim.u / uMax(st, S.weapon)) * Math.min(W, H) * 0.55;
      ctx.save(); ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(a) * len, gy - Math.sin(a) * len); ctx.stroke(); ctx.restore();
    }
    // projectile animation
    if (S.anim && S.anim.kind === 'duel') {
      const f = Math.min(1, (S.now - S.anim.start) / S.anim.dur);
      for (const tr of S.anim.plan.traces) {
        const n = Math.max(1, Math.floor(tr.points.length * f));
        ctx.strokeStyle = 'rgba(40,40,40,0.6)'; ctx.lineWidth = 1.5; ctx.setLineDash([]);
        ctx.beginPath(); tr.points.slice(0, n).forEach(([x, y], k) => (k ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.stroke();
        const [x, y] = tr.points[n - 1];
        if (sy(y) < 0) text(ctx, '▲', sx(x), 50, { size: 14, color: C.red, align: 'center' });
        ctx.beginPath(); ctx.arc(sx(x), sy(y), 4, 0, Math.PI * 2); ctx.fillStyle = C.ink; ctx.fill();
      }
      if (f >= 1) finishDuelAnim();
    }
    drawDuelHud();
  }

  function drawDuelHud() {
    const st = S.duel;
    // HP bars
    const hpW = 150;
    [0, 1].forEach(j => {
      const p = st.players[j];
      const x = j === 0 ? SL + 8 : CAP.x - hpW - 16;
      rr(ctx, x, 8, hpW, 34, 8, 'rgba(255,253,248,0.9)', TEAM[j].color, st.turn === j && !st.over ? 2.5 : 1);
      const who = S.cfg.opp === 'pvp' ? TEAM[j].name : (j === 0 ? '你' : `人机·${AI_LEVELS[S.cfg.opp].name}`);
      text(ctx, who, x + 8, 19, { size: 12, bold: true, color: TEAM[j].color });
      text(ctx, `${p.hp}`, x + hpW - 8, 19, { size: 12, bold: true, align: 'right' });
      bar(ctx, x + 8, 29, hpW - 16, 7, p.hp / 100, TEAM[j].color);
    });
    // wind & planet
    const P2 = PLANETS[st.planet];
    const cx = (SL + 8 + hpW + CAP.x - hpW - 16) / 2;
    const windTxt = st.wind === 0 ? '无风' : `风 ${st.wind > 0 ? '→' : '←'} ${Math.abs(st.wind).toFixed(1)} m s⁻²`;
    text(ctx, `${P2.emoji} g = ${P2.g} m s⁻² · ${windTxt}`, cx, 18, { size: 12, bold: true, align: 'center', color: st.planet === 'moon' ? C.white : C.ink });
    const turnTxt = st.over ? '对局结束' : (isHumanTurn() ? `${S.cfg.opp === 'pvp' ? TEAM[st.turn].name : '你'}的回合` : '人机思考中…');
    text(ctx, turnTxt, cx, 36, { size: 12, color: st.planet === 'moon' ? '#ddd' : C.soft, align: 'center' });
    // exit
    btn(SL + 8, H - SB - 40, 54, 30, '退出', () => { S.scene = 'title'; }, { fill: 'rgba(43,43,43,0.7)', size: 12 });
    if (st.over || !isHumanTurn() || S.anim) return;
    // control panel
    const aim = st.players[st.turn].aim;
    const um = uMax(st, S.weapon);
    if (aim.u > um) aim.u = Math.round(um * 10) / 10;
    const pw = 470, ph = 74, px = (W - pw) / 2, py = 48;
    rr(ctx, px, py, pw, ph, 12, 'rgba(255,253,248,0.93)', '#bdb4a2', 1);
    const th = (aim.theta * Math.PI) / 180;
    text(ctx, `θ = ${aim.theta.toFixed(1)}°`, px + 12, py + 17, { size: 14, bold: true });
    btn(px + 92, py + 5, 28, 24, '−', () => nudge(-0.5, 0), { fill: C.soft, size: 15 });
    btn(px + 124, py + 5, 28, 24, '+', () => nudge(0.5, 0), { fill: C.soft, size: 15 });
    text(ctx, `u = ${aim.u.toFixed(1)} m/s`, px + 12, py + 47, { size: 14, bold: true });
    btn(px + 118, py + 37, 28, 24, '−', () => nudge(0, -0.5), { fill: C.soft, size: 15 });
    btn(px + 150, py + 37, 28, 24, '+', () => nudge(0, 0.5), { fill: C.soft, size: 15 });
    text(ctx, `uₓ = ${(aim.u * Math.cos(th)).toFixed(1)}`, px + 190, py + 17, { size: 12, color: C.soft });
    text(ctx, `uᵧ = ${(aim.u * Math.sin(th)).toFixed(1)}`, px + 190, py + 35, { size: 12, color: C.soft });
    text(ctx, `最大 ${um.toFixed(0)}`, px + 190, py + 53, { size: 11, color: C.faint });
    const p = st.players[st.turn];
    ['std', 'heavy', 'triple'].forEach((k, i) => {
      const w = WEAPONS[k];
      const left = k === 'std' ? '∞' : p.ammo[k];
      const sel = S.weapon === k;
      btn(px + 262 + i * 66, py + 6, 62, 28, `${w.name} ${left}`, () => { S.weapon = k; }, { fill: sel ? C.ink : C.white, color: sel ? C.white : C.ink, stroke: '#bdb4a2', size: 11, disabled: k !== 'std' && p.ammo[k] <= 0 });
    });
    btn(px + 262, py + 40, 194, 28, '🔥 开火', () => fireDuel(aim.theta, aim.u, S.weapon), { fill: C.red, size: 14 });
  }

  // ================= GRAPH =================
  let gs = 10, gox = 0, goy = 0;
  const gx = (x) => gox + (x + XMAX) * gs;
  const gy = (y) => goy + (YMAX - y) * gs;
  const PANEL_W = 250;

  function markPoint(x, y) {
    const st = S.graph;
    const wx = (x - gox) / gs - XMAX, wy = YMAX - (y - goy) / gs;
    if (Math.abs(wx) > XMAX || Math.abs(wy) > YMAX) return;
    const me = activeIndex(st);
    if (me < 0) return;
    const r = relative(st, me, wx, wy);
    S.marker = { x: wx, y: wy, t: S.now };
    toast(`以当前炮手为原点：(${r.dx.toFixed(1)}, ${r.dy.toFixed(1)})`, 1800);
  }

  function fireGraph(expr) {
    const st = S.graph;
    const c = compile(expr);
    if (!c.ok) { S.err = c.error; return; }
    S.err = '';
    const from = activeIndex(st);
    const result = simulate(st, from, c.fn);
    S.anim = { kind: 'graph', from, result, expr, start: S.now, dur: Math.max(700, Math.min(2600, result.path.length * 6)) };
    S.marker = null;
  }

  function finishGraphAnim() {
    const st = S.graph, a = S.anim;
    S.anim = null;
    const msg = { obstacle: '💥 撞上障碍', out: '飞出场地', discontinuous: '⚡ 函数在这里不连续，炮弹爆炸', invalid: '函数在 x = 0 没有定义' }[a.result.reason];
    const killed = a.result.kills.map(k => st.soldiers[k.i]);
    S.lastPath[st.soldiers[a.from].team] = a.result.path;
    applyGraphShot(st, a.from, a.result);
    const end = a.result.end;
    if (end) S.fx.push({ kind: 'boom', x: gx(end.x), y: gy(end.y), r: gs * 1.2, t: S.now });
    if (killed.length) toast(`🎯 命中 ${killed.map(s => s.name).join('、')}！`, 2000);
    else toast(msg, 1800);
    if (st.over) finish(st.winner);
    else S.aiAt = 0;
  }

  function graphAI() {
    const st = S.graph;
    if (st.over || S.anim || isHumanTurn() || S.result) return;
    if (!S.aiAt) { S.aiAt = S.now + 700; S.aiPlan = null; return; }
    if (S.now < S.aiAt) return;
    if (!S.aiPlan) {
      const pick = aiChoose(st, S.cfg.opp);
      S.aiPlan = { expr: pick.expr, typed: 0, next: S.now };
      return;
    }
    const p = S.aiPlan;
    if (p.typed < p.expr.length) {
      if (S.now >= p.next) { p.typed += 1; p.next = S.now + 70; S.exprs[st.turnTeam] = p.expr.slice(0, p.typed); }
      return;
    }
    if (!p.fired) { p.fired = true; p.at = S.now + 400; return; }
    if (S.now >= p.at) { S.aiPlan = null; S.aiAt = 0; fireGraph(p.expr); }
  }

  function keyInput(k) {
    const team = S.graph.turnTeam;
    let s = S.exprs[team];
    if (k === '⌫') {
      const m = /(sqrt\(|sin\(|cos\(|abs\(|x\^2|pi|.)$/.exec(s);
      s = m ? s.slice(0, -m[0].length) : s;
    } else if (k === '清空') s = '';
    else s += k;
    if (s.length <= 60) S.exprs[team] = s;
    S.err = '';
  }

  function drawGraph() {
    const st = S.graph;
    graphAI();
    const fw = W - SL - SR - PANEL_W - 12, fh = H - SB - 12;
    gs = Math.min(fw / (2 * XMAX), fh / (2 * YMAX));
    gox = SL + (fw - 2 * XMAX * gs) / 2; goy = 6 + (fh - 2 * YMAX * gs) / 2;
    // field
    rr(ctx, gox, goy, 2 * XMAX * gs, 2 * YMAX * gs, 4, C.white, '#a89f8c', 1.5);
    ctx.save(); ctx.beginPath(); ctx.rect(gox, goy, 2 * XMAX * gs, 2 * YMAX * gs); ctx.clip();
    ctx.lineWidth = 1;
    for (let x = -XMAX; x <= XMAX; x++) {
      ctx.strokeStyle = x % 5 === 0 ? '#d9d1c0' : '#efe9dc';
      ctx.beginPath(); ctx.moveTo(gx(x) + 0.5, goy); ctx.lineTo(gx(x) + 0.5, gy(-YMAX)); ctx.stroke();
    }
    for (let y = -YMAX; y <= YMAX; y++) {
      ctx.strokeStyle = y % 5 === 0 ? '#d9d1c0' : '#efe9dc';
      ctx.beginPath(); ctx.moveTo(gox, gy(y) + 0.5); ctx.lineTo(gx(XMAX), gy(y) + 0.5); ctx.stroke();
    }
    ctx.strokeStyle = '#8f8676'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(gx(0), goy); ctx.lineTo(gx(0), gy(-YMAX)); ctx.moveTo(gox, gy(0)); ctx.lineTo(gx(XMAX), gy(0)); ctx.stroke();
    for (let x = -20; x <= 20; x += 5) if (x) text(ctx, String(x), gx(x), gy(0) + 8, { size: 9, color: C.faint, align: 'center' });
    for (let y = -10; y <= 10; y += 5) if (y) text(ctx, String(y), gx(0) + 4, gy(y), { size: 9, color: C.faint });
    // obstacles + holes
    ctx.fillStyle = '#5b5346';
    for (const o of st.obstacles) { ctx.beginPath(); ctx.arc(gx(o.x), gy(o.y), o.r * gs, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = C.white;
    for (const h of st.holes) { ctx.beginPath(); ctx.arc(gx(h.x), gy(h.y), h.r * gs, 0, Math.PI * 2); ctx.fill(); }
    [0, 1].forEach(t => {
      const pth = S.lastPath && S.lastPath[t];
      if (!pth) return;
      ctx.save(); ctx.globalAlpha = 0.3; ctx.strokeStyle = TEAM[t].color; ctx.lineWidth = 1.5; ctx.setLineDash([3, 4]);
      ctx.beginPath(); pth.forEach(([x, y], k) => (k ? ctx.lineTo(gx(x), gy(y)) : ctx.moveTo(gx(x), gy(y)))); ctx.stroke();
      ctx.restore();
    });
    const me = activeIndex(st);
    const shooter = me >= 0 ? st.soldiers[me] : null;
    // relative axes + preview for the active soldier
    if (shooter && !st.over && !S.anim) {
      const d = dirOf(shooter.team);
      ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = TEAM[shooter.team].color; ctx.globalAlpha = 0.5; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(gox, gy(shooter.y)); ctx.lineTo(gx(XMAX), gy(shooter.y)); ctx.moveTo(gx(shooter.x), goy); ctx.lineTo(gx(shooter.x), gy(-YMAX)); ctx.stroke();
      ctx.restore();
      text(ctx, d > 0 ? 'x →' : '← x', gx(shooter.x) + d * 34, gy(shooter.y) - 10, { size: 11, bold: true, color: TEAM[shooter.team].color, align: 'center' });
      if (S.cfg.assist !== 'standard' && isHumanTurn()) {
        const c = compile(S.exprs[st.turnTeam]);
        if (c.ok) {
          const f0 = c.fn(0);
          ctx.save(); ctx.setLineDash([2, 3]); ctx.strokeStyle = TEAM[shooter.team].color; ctx.lineWidth = 2;
          ctx.beginPath();
          let started = false;
          for (let xr = 0; xr <= 5; xr += 0.05) {
            const y = shooter.y + c.fn(xr) - f0;
            if (!isFinite(y)) break;
            const px = gx(shooter.x + d * xr), py = gy(y);
            if (started) ctx.lineTo(px, py); else { ctx.moveTo(px, py); started = true; }
          }
          ctx.stroke(); ctx.restore();
        }
      }
    }
    // soldiers
    st.soldiers.forEach((s, i) => {
      const x = gx(s.x), y = gy(s.y);
      if (!s.alive) { text(ctx, '✖', x, y, { size: 14, color: '#999', align: 'center' }); return; }
      ctx.beginPath(); ctx.arc(x, y, Math.max(5, 0.7 * gs), 0, Math.PI * 2);
      ctx.fillStyle = TEAM[s.team].color; ctx.fill();
      if (i === me && !st.over) {
        ctx.beginPath(); ctx.arc(x, y, Math.max(9, gs * 1.2) + 2 * Math.sin(S.now / 150), 0, Math.PI * 2);
        ctx.strokeStyle = TEAM[s.team].color; ctx.lineWidth = 2; ctx.stroke();
      }
      text(ctx, s.name, x, y - Math.max(11, gs * 1.1), { size: 10, bold: true, color: TEAM[s.team].color, align: 'center' });
      if (shooter && S.cfg.assist !== 'standard' && s.team !== shooter.team && !st.over) {
        const r = relative(st, me, s.x, s.y);
        const lab = `(${r.dx.toFixed(1)}, ${r.dy.toFixed(1)})`;
        ctx.font = '10px sans-serif';
        const hw = ctx.measureText(lab).width / 2 + 2;
        const lx = Math.max(gx(-XMAX) + hw, Math.min(gx(XMAX) - hw, x));
        const ly = y > gy(-YMAX) - 16 ? y - Math.max(22, gs * 2.2) : y + Math.max(12, gs * 1.2);
        text(ctx, lab, lx, ly, { size: 10, color: C.ink, align: 'center' });
      }
    });
    if (S.marker && S.now - S.marker.t < 1800) {
      ctx.beginPath(); ctx.arc(gx(S.marker.x), gy(S.marker.y), 4, 0, Math.PI * 2); ctx.fillStyle = C.gold; ctx.fill();
    }
    // shot animation
    if (S.anim && S.anim.kind === 'graph') {
      const a = S.anim;
      const f = Math.min(1, (S.now - a.start) / a.dur);
      const n = Math.max(1, Math.floor(a.result.path.length * f));
      ctx.strokeStyle = TEAM[st.soldiers[a.from].team].color; ctx.lineWidth = 2.5;
      ctx.beginPath(); a.result.path.slice(0, n).forEach(([x, y], k) => (k ? ctx.lineTo(gx(x), gy(y)) : ctx.moveTo(gx(x), gy(y)))); ctx.stroke();
      const [hx, hy] = a.result.path[n - 1];
      ctx.beginPath(); ctx.arc(gx(hx), gy(hy), 4, 0, Math.PI * 2); ctx.fillStyle = C.ink; ctx.fill();
      for (const k of a.result.kills) if (k.at <= n) text(ctx, '💥', gx(st.soldiers[k.i].x), gy(st.soldiers[k.i].y), { size: 18, align: 'center' });
      if (f >= 1) finishGraphAnim();
    }
    ctx.restore();
    drawGraphPanel(me);
  }

  function drawGraphPanel(me) {
    const st = S.graph;
    const px = W - SR - PANEL_W, pw = PANEL_W - 4;
    let y = CAP.y + CAP.h + 6;
    const team = st.turnTeam;
    const who = S.cfg.opp === 'pvp' ? TEAM[team].name : (team === 0 ? '你' : `人机·${GRAPH_AI[S.cfg.opp].name}`);
    const alive = [0, 1].map(t => st.soldiers.filter(s => s.team === t && s.alive).length);
    text(ctx, `${who}${me >= 0 ? ' · ' + st.soldiers[me].name : ''}`, px + 4, y + 8, { size: 14, bold: true, color: TEAM[team].color });
    text(ctx, `红 ${alive[0]} : ${alive[1]} 蓝`, px + pw, y + 8, { size: 12, bold: true, align: 'right' });
    btn(SL + 4, CAP.y, 46, 26, '退出', () => { S.scene = 'title'; }, { fill: 'rgba(43,43,43,0.7)', size: 11 });
    y += 22;
    rr(ctx, px, y, pw, 36, 8, C.white, TEAM[team].color, 1.5);
    const shown = 'y = ' + (pretty(S.exprs[team]) || '');
    let fs = 16;
    ctx.font = `bold ${fs}px sans-serif`;
    while (ctx.measureText(shown).width > pw - 16 && fs > 10) { fs -= 1; ctx.font = `bold ${fs}px sans-serif`; }
    text(ctx, shown + (isHumanTurn() && Math.floor(S.now / 500) % 2 ? '|' : ''), px + 8, y + 18, { size: fs, bold: true });
    y += 40;
    text(ctx, S.err || (S.cfg.assist !== 'standard' ? '虚线 = 你的曲线开头' : '点场地可查看相对坐标'), px + 4, y + 6, { size: 11, color: S.err ? C.red : C.soft });
    y += 14;
    const human = isHumanTurn() && !S.anim && !st.over && !S.result;
    const keys = [
      ['x', 'x²', 'sin(', 'cos(', '⌫'],
      ['7', '8', '9', '(', ')'],
      ['4', '5', '6', '×', '÷'],
      ['1', '2', '3', '+', '−'],
      ['0', '.', '^', 'π', '清空'],
    ];
    const kw = (pw - 4 * 4) / 5;
    const rows = keys.length;
    const kh = Math.max(26, Math.min(36, (H - SB - 8 - 44 - y) / rows - 4));
    keys.forEach((row, r) => row.forEach((k, cidx) => {
      const val = { 'x²': 'x^2', '×': '*', '÷': '/', '−': '-', 'π': 'pi' }[k] || k;
      const fill = /[0-9.]/.test(k) ? C.white : (k === '⌫' || k === '清空' ? '#e8d6d2' : '#e6eef8');
      btn(px + cidx * (kw + 4), y + r * (kh + 4), kw, kh, k, () => keyInput(val), { fill, color: C.ink, stroke: '#cfc6b3', lw: 1, size: 14, disabled: !human });
    }));
    y += rows * (kh + 4) + 2;
    btn(px, y, pw - 48, 38, '🚀 发射', () => fireGraph(S.exprs[team]), { fill: TEAM[team].color, size: 15, disabled: !human || !S.exprs[team] });
    btn(px + pw - 42, y, 42, 38, '?', () => { S.helpOpen = true; }, { fill: C.soft, size: 16 });
  }

  function drawHelp() {
    ctx.fillStyle = C.dim; ctx.fillRect(0, 0, W, H);
    hit(0, 0, W, H, () => { S.helpOpen = false; });
    const w = Math.min(560, W - 40), h = 250, x = (W - w) / 2, y = (H - h) / 2;
    rr(ctx, x, y, w, h, 14, C.white, C.ink, 2);
    text(ctx, '📈 函数小抄（点任意处关闭）', x + 16, y + 22, { size: 15, bold: true });
    let yy = y + 44;
    for (const t of GRAPH_TIPS) yy += para(ctx, '· ' + t, x + 16, yy, w - 32, { size: 13, lh: 19 }) + 6;
    text(ctx, '例：0.3x · 0.02x²−0.5x · 0.2x+4sin(0.3x) · abs(x−10)', x + 16, yy + 8, { size: 12, color: C.blue });
  }

  // ---------------- fx / toast ----------------
  function drawFx() {
    S.fx = S.fx.filter(f => S.now - f.t < 900);
    for (const f of S.fx) {
      const k = (S.now - f.t) / 900;
      ctx.save(); ctx.globalAlpha = 1 - k;
      if (f.kind === 'boom') {
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * (0.4 + 0.6 * k), 0, Math.PI * 2);
        ctx.fillStyle = '#f5a623'; ctx.fill();
      } else text(ctx, f.text, f.x, f.y - 30 * k, { size: 20, bold: true, color: f.color, align: 'center' });
      ctx.restore();
    }
  }

  function drawToast() {
    if (!S.toast) return;
    const age = S.now - S.toast.t;
    if (age > S.toast.ms) { S.toast = null; return; }
    const lines = wrap(ctx, S.toast.text, Math.min(520, W - 120), 13);
    const w = Math.min(540, W - 100), h = lines.length * 19 + 14;
    const x = S.scene === 'graph' ? SL + (W - SL - SR - PANEL_W - w) / 2 : (W - w) / 2;
    const y = S.scene === 'duel' ? 128 : 54;
    ctx.save(); ctx.globalAlpha = age > S.toast.ms - 400 ? (S.toast.ms - age) / 400 : 1;
    rr(ctx, x, y, w, h, 10, 'rgba(43,43,43,0.85)');
    lines.forEach((ln, i) => text(ctx, ln, x + w / 2, y + 16 + i * 19, { size: 13, color: C.white, align: 'center' }));
    ctx.restore();
  }

  // ---------------- loop ----------------
  const SCENES = { title: drawTitle, setup: drawSetup, duel: drawDuel, graph: drawGraph };

  function render() {
    S.now = Date.now();
    S.hits = [];
    paperBg(ctx, W, H);
    const overlay = (S.result && S.now - S.result.at >= 900) || S.helpOpen;
    S.block = !!overlay;
    try { SCENES[S.scene](); } catch (e) {
      console.error(e);
      text(ctx, '出错了：' + e.message, 12, H - 14, { size: 11, color: C.red });
    }
    S.block = false;
    drawFx();
    drawToast();
    if (S.helpOpen) drawHelp();
    else if (S.result) drawResult();
  }

  function frame() { render(); P.raf(frame); }
  frame();
  return S;
}
