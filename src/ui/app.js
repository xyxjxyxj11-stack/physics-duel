import { C, rr, text, wrap, para, paperBg } from './draw.js';
import { compile, pretty } from '../core/expr.js';
import { makeRng } from '../core/rng.js';
import {
  L as WL, HW, PLANETS, WEAPONS, newDuel, planShot, applyShot, aiAim, uMax, tankY, groundAt, trace, report, AI_LEVELS, MUZZLE,
} from '../core/artillery.js';
import {
  XMAX, YMAX, newGraphGame, simulate, applyGraphShot, aiChoose, activeIndex, relative, dirOf, GRAPH_AI,
} from '../core/graph.js';
import { createJuice } from './juice.js';
import { createAudio } from './audio.js';
import { THEME, makeScenery, drawSky, drawWindStreaks, drawTerrain, drawTank } from './scenery.js';

const PROFILE_KEY = 'physics_duel_profile_v1';
const TEAM = [{ name: '红方', color: '#c0392b', dark: '#8e2a20', soft: '#f3c9c2' }, { name: '蓝方', color: '#2f6db5', dark: '#1f4c82', soft: '#c9dbf3' }];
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
  const J = createJuice();
  const A = createAudio(P.isWx);

  const S = {
    scene: 'title', hits: [], block: false, now: Date.now(), gt: 0, dt: 0, toast: null, banner: null,
    cfg: { mode: 'duel', opp: 'normal', planet: 'earth', assist: 'novice', perTeam: 2 },
    profile: Object.assign({ duel: {}, graph: {}, games: 0, mute: false }, P.storage.get(PROFILE_KEY) || {}),
    duel: null, graph: null, anim: null, result: null, aiAt: 0, aiPlan: null, sc: null, tankFx: null, stats: null, confetti: [],
    weapon: 'std', exprs: ['', ''], lastPath: [null, null], err: '', marker: null, aiming: false, downHit: null, press: null, helpOpen: false, tip: 0,
  };
  A.setMuted(S.profile.mute);

  // ---------------- helpers ----------------
  const saveProfile = () => P.storage.set(PROFILE_KEY, S.profile);
  const toast = (t, ms) => { S.toast = { text: t, t: S.now, ms: ms || 2200 }; };
  const banner = (t, color, delay) => { S.banner = { text: t, color, t: S.now + (delay || 0), played: false }; };
  const isHumanTurn = () => {
    if (S.cfg.opp === 'pvp') return true;
    if (S.scene === 'duel') return S.duel.turn === 0;
    if (S.scene === 'graph') return S.graph.turnTeam === 0;
    return true;
  };
  const sameRect = (a, b) => a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

  function hit(x, y, w, h, onTap, sfx) { if (!S.block && onTap) S.hits.push({ x, y, w, h, onTap, sfx }); }
  function findHit(x, y) {
    for (let i = S.hits.length - 1; i >= 0; i--) {
      const h = S.hits[i];
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
    }
    return null;
  }
  const pressed = (x, y, w, h) => !S.block && sameRect(S.press, { x, y, w, h });
  function btn(x, y, w, h, label, onTap, opt) {
    opt = opt || {};
    const dis = !!opt.disabled;
    const down = !dis && pressed(x, y, w, h);
    const oy = down ? 1.5 : 0;
    if (!dis && !opt.flat) rr(ctx, x, y + 2.5, w, h, opt.r || 9, 'rgba(0,0,0,0.16)'); // drop shadow = "raised" button
    rr(ctx, x, y + oy, w, h, opt.r || 9, dis ? '#cfc8ba' : (opt.fill || C.blue), opt.stroke || null, opt.lw);
    if (down) rr(ctx, x, y + oy, w, h, opt.r || 9, 'rgba(0,0,0,0.14)');
    text(ctx, label, x + w / 2, y + h / 2 + 1 + oy, { size: opt.size || 14, bold: opt.bold !== false, color: dis ? '#8d877b' : (opt.color || C.white), align: 'center' });
    if (!dis) hit(x, y, w, h, onTap, opt.sfx || 'click');
  }
  function choice(x, y, w, h, label, active, onTap) {
    btn(x, y, w, h, label, onTap, { fill: active ? C.ink : C.white, color: active ? C.white : C.ink, stroke: active ? null : '#bdb4a2', size: 13 });
  }
  function muteBtn(x, y, dark) {
    btn(x, y, 32, 30, A.muted ? '🔇' : '🔊', () => {
      A.setMuted(!A.muted); S.profile.mute = A.muted; saveProfile();
    }, { fill: dark ? 'rgba(43,43,43,0.7)' : C.white, stroke: dark ? null : '#bdb4a2', size: 14, color: C.ink });
  }

  // ---------------- input ----------------
  P.handlers.down = (x, y) => {
    A.unlock(); // audio may only start after a user gesture
    S.downHit = findHit(x, y);
    S.press = S.downHit ? { x: S.downHit.x, y: S.downHit.y, w: S.downHit.w, h: S.downHit.h } : null;
    if (!S.downHit && S.scene === 'duel' && canAim()) { S.aiming = true; aimTo(x, y); }
    else if (!S.downHit && S.scene === 'graph' && !S.result) markPoint(x, y);
    render();
  };
  P.handlers.move = (x, y) => { if (S.aiming) aimTo(x, y); };
  P.handlers.up = (x, y) => {
    A.unlock(); // iOS Safari only unlocks audio on touchend
    S.press = null;
    if (S.aiming) { S.aiming = false; return; }
    const d = S.downHit; S.downHit = null;
    if (!d) return;
    // tap regions are rebuilt every frame, so match by position, not object identity
    const h = findHit(x, y);
    if (h && sameRect(h, d)) { A.play(h.sfx); h.onTap(x, y); render(); }
  };
  P.handlers.hide = () => A.suspend();
  P.handlers.show = () => A.resume();

  // ================= TITLE =================
  function drawTitle() {
    const bob = Math.sin(S.now / 700) * 2;
    text(ctx, '物理对决', W / 2 + 2, 52 + bob + 2, { size: 36, bold: true, align: 'center', color: 'rgba(0,0,0,0.12)' });
    text(ctx, '物理对决', W / 2, 52 + bob, { size: 36, bold: true, align: 'center' });
    text(ctx, 'A-Level Physics & Maths · 回合制对战', W / 2, 86, { size: 13, color: C.soft, align: 'center' });
    muteBtn(SL + 8, 10);
    const cw = Math.min(300, (W - SL - SR - 60) / 2), ch = 196, gap = 24;
    const x0 = (W - cw * 2 - gap) / 2, y0 = 106;
    const card = (x, mode, emoji, title, sub, lines, color, art) => {
      const down = pressed(x, y0, cw, ch);
      const oy = down ? 2 : 0;
      rr(ctx, x, y0 + 4, cw, ch, 16, 'rgba(0,0,0,0.12)');
      rr(ctx, x, y0 + oy, cw, ch, 16, C.white, color, 2.5);
      text(ctx, emoji, x + 30, y0 + 30 + oy, { size: 26, align: 'center' });
      text(ctx, title, x + 54, y0 + 25 + oy, { size: 21, bold: true, color });
      text(ctx, sub, x + 54, y0 + 46 + oy, { size: 12, color: C.soft });
      art(x + 12, y0 + 62 + oy, cw - 24, 64);
      lines.forEach((ln, i) => text(ctx, '· ' + ln, x + 18, y0 + 142 + oy + i * 19, { size: 12 }));
      hit(x, y0, cw, ch, () => { S.cfg.mode = mode; S.scene = 'setup'; S.tip = Math.floor(Math.random() * 5); }, 'click');
    };
    card(x0, 'duel', '🎯', '抛体决斗', '物理 · 抛体运动', ['拖动瞄准：角度 θ + 速度 u', '地球 / 火星 / 月球，风会变'], C.red, artDuel);
    card(x0 + cw + gap, 'graph', '📈', '函数炮台', '数学 · 函数图像', ['输入 y = f(x)，炮弹沿曲线飞', '绕过障碍，消灭对面全队'], C.blue, artGraph);
    const st = S.profile;
    text(ctx, `已对战 ${st.games || 0} 局 · 点卡片开始`, W / 2, Math.min(H - SB - 14, y0 + ch + 22), { size: 12, color: C.soft, align: 'center' });
  }
  // mini looping illustrations on the title cards
  function artDuel(x, y, w, h) {
    ctx.save(); rr(ctx, x, y, w, h, 8, '#d7ebf7'); ctx.clip();
    ctx.fillStyle = '#86b558'; ctx.beginPath(); ctx.moveTo(x, y + h);
    for (let i = 0; i <= 20; i++) ctx.lineTo(x + (i / 20) * w, y + h - 12 - 8 * Math.sin(i / 3) - (i > 8 && i < 13 ? 14 : 0));
    ctx.lineTo(x + w, y + h); ctx.fill();
    const t = (S.now % 1800) / 1800;
    const ax = x + 22, bx = x + w - 22, gy0 = y + h - 18;
    ctx.setLineDash([2, 3]); ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let k = 0; k <= t; k += 0.02) { const px = ax + (bx - ax) * k, py = gy0 - 4 * (h - 30) * k * (1 - k); k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
    ctx.stroke(); ctx.setLineDash([]);
    const px = ax + (bx - ax) * t, py = gy0 - 4 * (h - 30) * t * (1 - t);
    ctx.fillStyle = '#2b2b2b'; ctx.beginPath(); ctx.arc(px, py, 3, 0, Math.PI * 2); ctx.fill();
    if (t > 0.93) { ctx.fillStyle = 'rgba(245,166,35,0.8)'; ctx.beginPath(); ctx.arc(bx, gy0, 12 * (t - 0.93) / 0.07 + 2, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
    drawTank(ctx, ax, gy0 + 6, { color: TEAM[0].color, theta: 55 });
    drawTank(ctx, bx, gy0 + 6, { color: TEAM[1].color, theta: 125, flash: t > 0.95 ? 0.6 : 0 });
  }
  function artGraph(x, y, w, h) {
    ctx.save(); rr(ctx, x, y, w, h, 8, C.white, '#d9d1c0', 1); ctx.clip();
    ctx.strokeStyle = '#efe9dc'; ctx.lineWidth = 1;
    for (let gx0 = x; gx0 < x + w; gx0 += 10) { ctx.beginPath(); ctx.moveTo(gx0 + 0.5, y); ctx.lineTo(gx0 + 0.5, y + h); ctx.stroke(); }
    for (let gy0 = y; gy0 < y + h; gy0 += 10) { ctx.beginPath(); ctx.moveTo(x, gy0 + 0.5); ctx.lineTo(x + w, gy0 + 0.5); ctx.stroke(); }
    ctx.fillStyle = '#6e6455'; ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.5, 11, 0, Math.PI * 2); ctx.fill();
    const t = (S.now % 2200) / 2200;
    ctx.strokeStyle = C.blue; ctx.lineWidth = 2.2; ctx.beginPath();
    const fy = (k) => y + h * 0.62 - Math.sin(k * Math.PI * 1.6) * h * 0.33;
    for (let k = 0; k <= Math.min(1, t * 1.15); k += 0.01) { const px = x + 14 + k * (w - 28); k ? ctx.lineTo(px, fy(k)) : ctx.moveTo(px, fy(k)); }
    ctx.stroke();
    ctx.fillStyle = TEAM[0].color; ctx.beginPath(); ctx.arc(x + 14, fy(0), 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = t > 0.87 ? '#bbb' : TEAM[1].color; ctx.beginPath(); ctx.arc(x + w - 14, fy(1), 5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    text(ctx, 'y = 4 sin(0.3x)', x + w - 8, y + 10, { size: 10, color: C.blue, align: 'right', bold: true });
  }

  // ================= SETUP =================
  function drawSetup() {
    const m = S.cfg.mode;
    const isDuel = m === 'duel';
    text(ctx, isDuel ? '🎯 抛体决斗' : '📈 函数炮台', SL + 20, 30, { size: 20, bold: true, color: isDuel ? C.red : C.blue });
    btn(SL + 14 + 170, 14, 64, 30, '‹ 返回', () => { S.scene = 'title'; }, { fill: C.soft, size: 12 });
    muteBtn(SL + 14 + 242, 14);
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
    text(ctx, '换一条 ›', W - SR - 30, y + 24, { size: 11, color: C.faint, align: 'right' });
    hit(lx, y, W - SL - SR - 40, 48, () => { S.tip += 1; }, 'key');
    y += 62;
    // pulse is drawn via a transform only, so the tap region stays fixed between press and release
    const pulse = 1 + 0.03 * Math.sin(S.now / 260), by = Math.min(y, H - SB - 58);
    ctx.save(); ctx.translate(W / 2, by + 23); ctx.scale(pulse, pulse); ctx.translate(-W / 2, -(by + 23));
    btn(W / 2 - 90, by, 180, 46, '开 始 对 战', startGame, { fill: isDuel ? C.red : C.blue, size: 17 });
    ctx.restore();
  }

  function startGame() {
    const seed = (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
    S.result = null; S.anim = null; S.aiAt = 0; S.aiPlan = null; S.err = ''; S.marker = null; S.weapon = 'std';
    S.confetti = []; S.banner = null; J.clear(); A.setMood('calm');
    S.stats = { shots: [0, 0], hits: [0, 0], direct: [0, 0], dmg: [0, 0], kills: [0, 0] };
    const first = S.cfg.opp === 'pvp' ? '红方先手' : '你的回合';
    if (S.cfg.mode === 'duel') {
      S.duel = newDuel({ seed, planet: S.cfg.planet });
      S.sc = makeScenery(makeRng(seed ^ 0x5eed), W, H);
      S.tankFx = [0, 1].map(() => ({ recoil: 0, flash: 0, bob: 0 }));
      S.scene = 'duel';
      banner(first, TEAM[0].color, 150);
      toast('在场地上拖动瞄准（方向 = 角度，长度 = 速度），再点「开火」', 3800);
    } else {
      S.graph = newGraphGame({ seed, perTeam: S.cfg.perTeam });
      S.exprs = ['', ''];
      S.lastPath = [null, null];
      S.scene = 'graph';
      banner(first, TEAM[0].color, 150);
      toast('输入函数 y = f(x)，点「发射」。你在原点，面朝 x 正方向', 3800);
    }
  }

  function finish(winner) {
    const mode = S.cfg.mode, opp = S.cfg.opp;
    S.profile.games = (S.profile.games || 0) + 1;
    const rec = S.profile[mode][opp] || [0, 0];
    if (opp !== 'pvp') { if (winner === 0) rec[0]++; else rec[1]++; }
    S.profile[mode][opp] = rec;
    saveProfile();
    S.result = { winner, at: S.now, sfx: false };
    S.banner = null;
  }

  function drawResult() {
    const R = S.result;
    if (!R || S.now - R.at < 1100) return;
    const age = S.now - R.at - 1100;
    const pvp = S.cfg.opp === 'pvp';
    const good = pvp || R.winner === 0;
    if (!R.sfx) {
      R.sfx = true;
      A.play(good ? 'win' : 'lose');
      if (good) for (let i = 0; i < 90; i++) S.confetti.push({ x: Math.random() * W, y: -10 - Math.random() * H * 0.5, vx: (Math.random() - 0.5) * 60, vy: 60 + Math.random() * 120, r: Math.random() * 6, vr: (Math.random() - 0.5) * 8, c: ['#c0392b', '#2f6db5', '#f5a623', '#2e8b57', '#7d5ba6'][i % 5] });
    }
    ctx.fillStyle = `rgba(30,25,20,${Math.min(0.55, age / 400)})`; ctx.fillRect(0, 0, W, H);
    hit(0, 0, W, H, () => {});
    const k = Math.min(1, age / 220), s = 0.85 + 0.15 * (1 - Math.pow(1 - k, 3));
    const w = 360, h = 226, x = (W - w) / 2, y = (H - h) / 2;
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2); ctx.globalAlpha = k;
    rr(ctx, x, y + 4, w, h, 16, 'rgba(0,0,0,0.2)');
    rr(ctx, x, y, w, h, 16, C.white, C.ink, 2);
    const title = pvp ? `🏆 ${TEAM[R.winner].name}获胜！` : (R.winner === 0 ? '🏆 你赢了！' : '💥 你输了');
    text(ctx, title, W / 2, y + 36, { size: 25, bold: true, align: 'center', color: pvp ? TEAM[R.winner].color : (R.winner === 0 ? C.green : C.red) });
    const st = S.stats, me = pvp ? R.winner : 0;
    const line1 = S.cfg.mode === 'duel'
      ? `${pvp ? TEAM[me].name : '你'}：开火 ${st.shots[me]} · 命中 ${st.hits[me]} · 直击 ${st.direct[me]} · 伤害 ${st.dmg[me]}`
      : `${pvp ? TEAM[me].name : '你'}：发射 ${st.shots[me]} · 击杀 ${st.kills[me]}`;
    text(ctx, line1, W / 2, y + 68, { size: 13, align: 'center' });
    let line2 = `全场共 ${S.cfg.mode === 'duel' ? S.duel.shots : S.graph.shots} 发`;
    if (!pvp) {
      const rec = S.profile[S.cfg.mode][S.cfg.opp] || [0, 0];
      const lv = (S.cfg.mode === 'duel' ? AI_LEVELS : GRAPH_AI)[S.cfg.opp].name;
      line2 += ` · 对${lv}人机 ${rec[0]} 胜 ${rec[1]} 负`;
    }
    text(ctx, line2, W / 2, y + 90, { size: 12, color: C.soft, align: 'center' });
    btn(x + 20, y + 118, 150, 44, '再来一局', startGame, { fill: C.green });
    btn(x + w - 170, y + 118, 150, 44, '主菜单', () => { S.scene = 'title'; S.result = null; J.clear(); }, { fill: C.ink });
    if (P.isWx) btn(x + 20, y + 174, w - 40, 36, '📤 分享给同学', () => P.share(S.cfg.mode === 'duel' ? '我在「抛体决斗」里算准了弹道，来挑战我！' : '我在「函数炮台」里用一个函数打穿了全场，来试试！'), { fill: C.purple, size: 13 });
    ctx.restore();
  }

  function drawConfetti() {
    if (!S.confetti.length) return;
    for (const c of S.confetti) {
      c.x += c.vx * S.dt; c.y += c.vy * S.dt; c.r += c.vr * S.dt; c.vx += Math.sin(S.now / 300 + c.y / 40) * 4 * S.dt;
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.r); ctx.fillStyle = c.c; ctx.fillRect(-4, -2.5, 8, 5); ctx.restore();
    }
    S.confetti = S.confetti.filter(c => c.y < H + 20);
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

  const tankScreen = (st, j) => [sx(st.players[j].x), sy(tankY(st, j))];
  const tankSlope = (st, j) => {
    const x = st.players[j].x;
    return Math.atan((groundAt(st, x + 2.5) - groundAt(st, x - 2.5)) / 5) * 0.8;
  };
  function muzzle(st, j) {
    const [x, y] = tankScreen(st, j);
    const a = (st.players[j].aim.theta * Math.PI) / 180;
    return [x + Math.cos(a) * 18, y - 13 - Math.sin(a) * 18, a];
  }

  function fireDuel(theta, u, weapon) {
    const st = S.duel;
    const plan = planShot(st, theta, u, weapon);
    const tmax = Math.max(...plan.traces.map(t => t.t));
    S.anim = { kind: 'duel', plan, start: S.gt, dur: Math.max(900, Math.min(2600, tmax * 450)) };
    S.weapon = 'std';
    S.stats.shots[st.turn] += 1;
    st.players[st.turn].aim = { theta, u };
    const [mx, my, a] = muzzle(st, st.turn);
    S.tankFx[st.turn].recoil = 1;
    J.burst('small', mx, my, { now: S.now, dir: a, spread: 0.7, speed: 1.3, colors: ['#fff3c4', '#ffc35a', '#ff8a3d'], flash: weapon === 'heavy' ? 26 : 18, smokeColor: THEME[st.planet].smoke, wind: st.wind * 20, mult: 1.5 });
    A.play('fire', weapon === 'heavy');
    P.vibrate(false);
  }

  function finishDuelAnim() {
    const st = S.duel, plan = S.anim.plan, shooter = plan.from;
    S.anim = null;
    const res = applyShot(st, plan);
    const T = THEME[st.planet], w = WEAPONS[plan.weapon];
    const multi = plan.traces.length > 1 ? 0.6 : 1;
    let biggest = 'medium';
    for (const tr of plan.traces) {
      if (!tr.end || tr.reason === 'out') continue;
      const x = sx(tr.end.x), y = sy(tr.end.y);
      const direct = tr.hitTank != null && tr.hitTank !== shooter;
      const tier = direct ? 'heavy' : 'medium';
      if (direct) biggest = 'heavy';
      J.burst(tier, x, y, {
        now: S.now, mult: multi * (w.R / 8), debris: T.debris, smokeColor: T.smoke, wind: st.wind * 20,
        ring: w.R * ds * 1.4, flash: w.R * ds * 1.8, shake: direct ? 1 : 0.7, speed: 1.2,
      });
    }
    A.play('boom', w.R / 12);
    const foe = 1 - shooter;
    res.damage.forEach((d, j) => {
      if (d <= 0) return;
      const [tx, ty] = tankScreen(st, j);
      S.tankFx[j].flash = 1; S.tankFx[j].bob = -6;
      J.number(`-${d}`, tx, ty - 34, j === shooter ? C.gold : C.red, res.direct && j === foe);
      if (j === foe) { S.stats.hits[shooter] += 1; S.stats.dmg[shooter] += d; }
    });
    if (res.damage[foe] > 0) { A.play('hit'); P.vibrate(true); }
    if (res.direct) { S.stats.direct[shooter] += 1; const [tx, ty] = tankScreen(st, foe); J.number('直击！', tx, ty - 64, C.gold, true); }
    const mid = plan.traces[Math.floor(plan.traces.length / 2)];
    const r = report(st, mid, plan.theta, plan.u);
    const parts = [`飞行 ${r.t.toFixed(2)} s`, `最高 +${r.apexRise.toFixed(1)} m`];
    if (r.range != null && mid.reason !== 'out') parts.push(`水平位移 ${r.range.toFixed(1)} m`); else parts.push('飞出场地');
    toast(parts.join(' · '), 2600);
    if (st.over) {
      const loser = 1 - st.winner;
      const [lx, ly] = tankScreen(st, loser);
      J.burst('heavy', lx, ly - 8, { now: S.now, mult: 2, debris: ['#3d3b38', '#2b2b2b', TEAM[loser].color], ring: 70, flash: 80, smokeColor: 'rgba(50,50,50,', speed: 1.5 });
      J.slowUntil = S.now + 900; J.slow = 0.3; // KO slow-mo
      A.play('boom', 1);
      finish(st.winner);
    } else {
      S.aiAt = 0;
      const lowHp = st.players.some(p => p.hp <= 40);
      A.setMood(lowHp ? 'tense' : 'calm');
      const who = S.cfg.opp === 'pvp' ? `${TEAM[st.turn].name}回合` : (st.turn === 0 ? '你的回合' : '人机回合');
      banner(who, TEAM[st.turn].color, biggest === 'heavy' ? 900 : 650);
    }
  }

  function duelAI() {
    const st = S.duel;
    if (st.over || S.anim || isHumanTurn() || S.result) return;
    if (!S.aiAt) { S.aiAt = S.now + 1500; S.aiPlan = null; return; }
    if (S.now < S.aiAt) return;
    if (!S.aiPlan) {
      S.aiPlan = aiAim(st, S.cfg.opp);
      S.aiPlan.from = { ...st.players[st.turn].aim };
      S.aiPlan.t0 = S.now;
      S.aiAt = S.now + 750;
      return;
    }
    const p = S.aiPlan;
    p.done = true; S.aiPlan = null; S.aiAt = 0;
    fireDuel(p.theta, p.u, p.weapon);
  }

  function drawDuel() {
    const st = S.duel;
    duelAI();
    // AI barrel swings smoothly towards its chosen angle (readable "thinking")
    if (S.aiPlan && !S.aiPlan.done) {
      const p = S.aiPlan, k = Math.min(1, (S.now - p.t0) / 600), e = k * k * (3 - 2 * k);
      st.players[st.turn].aim = { theta: p.from.theta + (p.theta - p.from.theta) * e, u: p.from.u + (p.u - p.from.u) * e };
    }
    ds = Math.min((W - SL - SR) / WL, H / HW);
    dox = SL + (W - SL - SR - WL * ds) / 2;
    const T = THEME[st.planet];
    const [shx, shy] = J.shake(S.now);
    ctx.save(); ctx.translate(shx, shy);
    drawSky(ctx, W, H, st.planet, S.sc, S.now, st.wind);
    drawWindStreaks(ctx, W, H, st.wind, S.now, st.planet === 'moon');
    drawTerrain(ctx, st, sx, sy, H, st.planet, S.sc, ds);
    // previous shots
    st.players.forEach((p, j) => {
      if (!p.last) return;
      ctx.save(); ctx.globalAlpha = 0.45; ctx.strokeStyle = TEAM[j].color; ctx.setLineDash([3, 5]); ctx.lineWidth = 1.5;
      ctx.beginPath(); p.last.points.forEach(([x, y], k) => (k ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.stroke();
      ctx.restore();
    });
    // aim preview (assist)
    const me = st.turn;
    const aim = st.players[me].aim;
    if (!S.anim && !st.over && isHumanTurn() && PREVIEW[S.cfg.assist] > 0) {
      const tr = trace(st, me, aim.theta, Math.min(aim.u, uMax(st, S.weapon)));
      const n = Math.max(2, Math.floor(tr.points.length * PREVIEW[S.cfg.assist]));
      ctx.fillStyle = st.planet === 'moon' ? 'rgba(255,255,255,0.85)' : 'rgba(40,40,40,0.7)';
      const step = Math.max(1, Math.floor(n / 14));
      for (let k = 0; k < n; k += step) {
        const [x, y] = tr.points[k];
        ctx.globalAlpha = 1 - k / n * 0.7;
        ctx.beginPath(); ctx.arc(sx(x), sy(y), 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // tanks
    st.players.forEach((p, j) => {
      const [x, y] = tankScreen(st, j);
      const fx = S.tankFx[j];
      fx.recoil = Math.max(0, fx.recoil - S.dt * 4);
      fx.flash = Math.max(0, fx.flash - S.dt * 6);
      fx.bob += (0 - fx.bob) * Math.min(1, S.dt * 12);
      const dead = p.hp <= 0;
      drawTank(ctx, x, y, { color: TEAM[j].color, theta: p.aim.theta, recoil: fx.recoil, flash: fx.flash, dead, slope: tankSlope(st, j), bob: fx.bob });
      if ((p.hp <= 40 || dead) && Math.random() < S.dt * (dead ? 14 : 5)) {
        J.add({ kind: 'smoke', x: x + (Math.random() - 0.5) * 8, y: y - 16, vx: st.wind * 12, vy: -25 - Math.random() * 20, drag: 0.5, life: 1.4, size: 4 + Math.random() * 4, color: dead ? 'rgba(40,40,40,' : 'rgba(110,110,110,' });
        if (dead && Math.random() < 0.5) J.add({ kind: 'spark', x, y: y - 12, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 60, g: 40, drag: 1, life: 0.5, size: 2, color: '#ff8a3d' });
      }
      if (j === me && !st.over && !S.anim) {
        ctx.beginPath(); ctx.arc(x, y - 8, 24 + 2 * Math.sin(S.now / 150), 0, Math.PI * 2); ctx.strokeStyle = TEAM[j].color; ctx.lineWidth = 2; ctx.stroke();
      }
      if (S.cfg.assist === 'novice' && j !== me && !st.over) {
        const dxm = Math.abs(p.x - st.players[me].x), dym = tankY(st, j) - tankY(st, me);
        const lab = `Δx ${dxm.toFixed(0)} m · Δy ${dym >= 0 ? '+' : ''}${dym.toFixed(0)} m`;
        ctx.font = 'bold 11px sans-serif';
        const lw = ctx.measureText(lab).width + 12;
        rr(ctx, x - lw / 2, y - 48, lw, 18, 9, 'rgba(255,253,248,0.85)');
        text(ctx, lab, x, y - 39, { size: 11, bold: true, color: C.ink, align: 'center' });
      }
    });
    // aim gizmo: angle arc + power arrow (green → red)
    if (canAim()) {
      const [mx0, my0] = tankScreen(st, me);
      const gx0 = mx0, gy0 = my0 - 13;
      const a = (aim.theta * Math.PI) / 180;
      const pw = aim.u / uMax(st, S.weapon);
      const len = pw * Math.min(W, H) * 0.55;
      ctx.save();
      ctx.strokeStyle = st.planet === 'moon' ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(gx0, gy0, 34, a <= Math.PI / 2 ? -a : Math.PI, a <= Math.PI / 2 ? 0 : -a + 0, false); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(gx0 - 40, gy0); ctx.lineTo(gx0 + 40, gy0); ctx.setLineDash([2, 3]); ctx.stroke(); ctx.setLineDash([]);
      const col = `hsl(${Math.round(120 - 120 * pw)},75%,45%)`;
      ctx.strokeStyle = col; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      const ex = gx0 + Math.cos(a) * len, ey = gy0 - Math.sin(a) * len;
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(gx0 + Math.cos(a) * 22, gy0 - Math.sin(a) * 22); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.fillStyle = col; ctx.beginPath();
      ctx.moveTo(ex + Math.cos(a) * 8, ey - Math.sin(a) * 8);
      ctx.lineTo(ex + Math.cos(a + 2.5) * 8, ey - Math.sin(a + 2.5) * 8);
      ctx.lineTo(ex + Math.cos(a - 2.5) * 8, ey - Math.sin(a - 2.5) * 8); ctx.fill();
      ctx.restore();
      if (S.aiming) {
        const lab = `${aim.theta.toFixed(1)}° · ${aim.u.toFixed(1)} m/s`;
        ctx.font = 'bold 12px sans-serif';
        const lw = ctx.measureText(lab).width + 14;
        rr(ctx, ex - lw / 2, ey - 32, lw, 20, 10, 'rgba(43,43,43,0.85)');
        text(ctx, lab, ex, ey - 22, { size: 12, bold: true, color: C.white, align: 'center' });
      }
    }
    // projectile animation (game time, so hit-stop/slow-mo apply)
    if (S.anim && S.anim.kind === 'duel') {
      const f = Math.min(1, (S.gt - S.anim.start) / S.anim.dur);
      const heavy = S.anim.plan.weapon === 'heavy';
      for (const tr of S.anim.plan.traces) {
        const n = Math.max(1, Math.floor(tr.points.length * f));
        const tail = Math.max(0, n - 40);
        ctx.lineCap = 'round';
        for (let k = tail + 1; k < n; k++) { // fading glowing trail
          const q = (k - tail) / (n - tail);
          ctx.strokeStyle = `rgba(255,${Math.round(180 + 60 * q)},120,${0.55 * q})`;
          ctx.lineWidth = 1 + 4 * q;
          ctx.beginPath(); ctx.moveTo(sx(tr.points[k - 1][0]), sy(tr.points[k - 1][1])); ctx.lineTo(sx(tr.points[k][0]), sy(tr.points[k][1])); ctx.stroke();
        }
        const [x, y] = tr.points[n - 1];
        const px = sx(x), py = sy(y);
        if (py < 0) {
          rr(ctx, px - 22, 46, 44, 18, 9, 'rgba(192,57,43,0.9)');
          text(ctx, `▲ ${(y - HW).toFixed(0)}m`, px, 55, { size: 10, bold: true, color: C.white, align: 'center' });
        }
        const glow = ctx.createRadialGradient(px, py, 0, px, py, heavy ? 14 : 10);
        glow.addColorStop(0, 'rgba(255,240,190,0.9)'); glow.addColorStop(1, 'rgba(255,170,60,0)');
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(px, py, heavy ? 14 : 10, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#2b2b2b'; ctx.beginPath(); ctx.arc(px, py, heavy ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
        if (Math.random() < S.dt * 30) J.add({ kind: 'smoke', x: px, y: py, vx: st.wind * 10, vy: -8, drag: 1, life: 0.7, size: 2.5, color: T.smoke });
      }
      if (f >= 1) finishDuelAnim();
    }
    J.drawWorld(ctx);
    J.drawNums(ctx);
    ctx.restore();
    drawDuelHud();
  }

  function drawDuelHud() {
    const st = S.duel;
    const light = st.planet === 'moon';
    // HP bars (animated drain: a lighter "ghost" bar lags behind)
    const hpW = 150;
    [0, 1].forEach(j => {
      const p = st.players[j];
      const fx = S.tankFx[j];
      fx.ghost = fx.ghost == null ? p.hp : Math.max(p.hp, fx.ghost - S.dt * 40);
      const x = j === 0 ? SL + 8 : CAP.x - hpW - 16;
      const active = st.turn === j && !st.over;
      rr(ctx, x, 8, hpW, 36, 9, 'rgba(255,253,248,0.93)', TEAM[j].color, active ? 2.5 : 1);
      const who = S.cfg.opp === 'pvp' ? TEAM[j].name : (j === 0 ? '你' : `人机·${AI_LEVELS[S.cfg.opp].name}`);
      text(ctx, who, x + 8, 19, { size: 12, bold: true, color: TEAM[j].color });
      text(ctx, `${p.hp}`, x + hpW - 8, 19, { size: 13, bold: true, align: 'right', color: p.hp <= 40 ? C.red : C.ink });
      rr(ctx, x + 8, 29, hpW - 16, 8, 4, '#e6dfd0');
      rr(ctx, x + 8, 29, (hpW - 16) * fx.ghost / 100, 8, 4, '#f0b8a8');
      if (p.hp > 0) rr(ctx, x + 8, 29, (hpW - 16) * p.hp / 100, 8, 4, p.hp <= 40 && Math.floor(S.now / 300) % 2 ? '#e0533f' : TEAM[j].color);
    });
    // planet + wind gauge
    const P2 = PLANETS[st.planet];
    const cx = (SL + 8 + hpW + CAP.x - hpW - 16) / 2;
    text(ctx, `${P2.emoji} g = ${P2.g} m s⁻²`, cx - 6, 17, { size: 12, bold: true, align: 'right', color: light ? C.white : C.ink });
    const wx0 = cx + 6, wy0 = 17;
    if (st.wind === 0) text(ctx, '无风', wx0, wy0, { size: 12, bold: true, color: light ? C.white : C.ink });
    else {
      const dir = Math.sign(st.wind), m = Math.abs(st.wind);
      const len = 14 + m * 18;
      ctx.strokeStyle = light ? '#cfe3ff' : '#2f6db5'; ctx.fillStyle = ctx.strokeStyle; ctx.lineWidth = 3; ctx.lineCap = 'round';
      const ax = wx0 + 4 + (dir > 0 ? 0 : len), bx = ax + dir * len;
      ctx.beginPath(); ctx.moveTo(ax, wy0); ctx.lineTo(bx, wy0); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bx + dir * 5, wy0); ctx.lineTo(bx - dir * 2, wy0 - 5); ctx.lineTo(bx - dir * 2, wy0 + 5); ctx.fill();
      text(ctx, `风 ${m.toFixed(1)} m s⁻²`, wx0 + len + 14, wy0, { size: 12, bold: true, color: light ? C.white : C.ink });
    }
    const turnTxt = st.over ? '对局结束' : (isHumanTurn() ? `${S.cfg.opp === 'pvp' ? TEAM[st.turn].name : '你'}的回合` : '人机瞄准中…');
    text(ctx, turnTxt, cx, 36, { size: 12, color: light ? '#ddd' : C.soft, align: 'center' });
    // exit + mute
    btn(SL + 8, H - SB - 40, 54, 30, '退出', () => { S.scene = 'title'; J.clear(); }, { fill: 'rgba(43,43,43,0.7)', size: 12 });
    muteBtn(SL + 68, H - SB - 40, true);
    if (st.over || !isHumanTurn() || S.anim) return;
    // control panel
    const aim = st.players[st.turn].aim;
    const um = uMax(st, S.weapon);
    if (aim.u > um) aim.u = Math.round(um * 10) / 10;
    const pw = 470, ph = 74, px = (W - pw) / 2, py = 50;
    rr(ctx, px, py + 3, pw, ph, 12, 'rgba(0,0,0,0.12)');
    rr(ctx, px, py, pw, ph, 12, 'rgba(255,253,248,0.95)', '#bdb4a2', 1);
    const th = (aim.theta * Math.PI) / 180;
    text(ctx, `θ = ${aim.theta.toFixed(1)}°`, px + 12, py + 17, { size: 14, bold: true });
    btn(px + 92, py + 5, 28, 24, '−', () => nudge(-0.5, 0), { fill: C.soft, size: 15, sfx: 'key' });
    btn(px + 124, py + 5, 28, 24, '+', () => nudge(0.5, 0), { fill: C.soft, size: 15, sfx: 'key' });
    text(ctx, `u = ${aim.u.toFixed(1)} m/s`, px + 12, py + 47, { size: 14, bold: true });
    btn(px + 118, py + 37, 28, 24, '−', () => nudge(0, -0.5), { fill: C.soft, size: 15, sfx: 'key' });
    btn(px + 150, py + 37, 28, 24, '+', () => nudge(0, 0.5), { fill: C.soft, size: 15, sfx: 'key' });
    text(ctx, `uₓ = ${(aim.u * Math.cos(th)).toFixed(1)}`, px + 190, py + 17, { size: 12, color: C.soft });
    text(ctx, `uᵧ = ${(aim.u * Math.sin(th)).toFixed(1)}`, px + 190, py + 35, { size: 12, color: C.soft });
    text(ctx, `最大 ${um.toFixed(0)}`, px + 190, py + 53, { size: 11, color: C.faint });
    const p = st.players[st.turn];
    ['std', 'heavy', 'triple'].forEach((k, i) => {
      const w = WEAPONS[k];
      const left = k === 'std' ? '∞' : p.ammo[k];
      const sel = S.weapon === k;
      btn(px + 262 + i * 66, py + 6, 62, 28, `${w.name} ${left}`, () => { S.weapon = k; }, { fill: sel ? C.ink : C.white, color: sel ? C.white : C.ink, stroke: '#bdb4a2', size: 11, disabled: k !== 'std' && p.ammo[k] <= 0, sfx: 'key' });
    });
    btn(px + 262, py + 40, 194, 28, '🔥 开火', () => fireDuel(aim.theta, aim.u, S.weapon), { fill: C.red, size: 14, sfx: 'tick' });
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
    A.play('key');
    toast(`以当前炮手为原点：(${r.dx.toFixed(1)}, ${r.dy.toFixed(1)})`, 1800);
  }

  function fireGraph(expr) {
    const st = S.graph;
    const c = compile(expr);
    if (!c.ok) { S.err = c.error; A.play('spark'); J.trauma = Math.min(1, J.trauma + 0.12); return; }
    S.err = '';
    const from = activeIndex(st);
    const result = simulate(st, from, c.fn);
    S.anim = { kind: 'graph', from, result, expr, start: S.gt, dur: Math.max(700, Math.min(2600, result.path.length * 6)), killed: new Set() };
    S.marker = null;
    S.stats.shots[st.soldiers[from].team] += 1;
    const s = st.soldiers[from];
    J.burst('small', gx(s.x), gy(s.y), { now: S.now, colors: [TEAM[s.team].color, '#fff', '#ffd27a'], flash: 16, smoke: false, dir: dirOf(s.team) > 0 ? 0 : Math.PI, spread: 1.2 });
    A.play('zap');
  }

  function finishGraphAnim() {
    const st = S.graph, a = S.anim;
    S.anim = null;
    const msg = { obstacle: '💥 撞上障碍', out: '飞出场地', discontinuous: '⚡ 函数在这里不连续，炮弹爆炸', invalid: '函数在 x = 0 没有定义' }[a.result.reason];
    const killed = a.result.kills.map(k => st.soldiers[k.i]);
    const team = st.soldiers[a.from].team;
    S.lastPath[team] = a.result.path;
    S.stats.kills[team] += killed.filter(s => s.team !== team).length;
    applyGraphShot(st, a.from, a.result);
    const end = a.result.end;
    if (end) {
      const x = gx(end.x), y = gy(end.y);
      if (a.result.reason === 'discontinuous') {
        J.burst('medium', x, y, { now: S.now, colors: ['#b48cff', '#ffffff', '#7d5ba6'], ring: gs * 2.5, ringColor: 'rgba(180,140,255,', flash: gs * 2, smoke: false });
        A.play('spark');
      } else {
        J.burst('medium', x, y, { now: S.now, debris: ['#6e6455', '#8b8070', '#4f483d'], ring: gs * 2.2, flash: gs * 2.4, smokeColor: 'rgba(120,110,95,' });
        A.play('boom', 0.45);
      }
    }
    if (killed.length) toast(`🎯 命中 ${killed.map(s => s.name).join('、')}！`, 2000);
    else toast(msg, 1800);
    if (st.over) { J.slowUntil = S.now + 700; J.slow = 0.35; finish(st.winner); }
    else {
      S.aiAt = 0;
      const who = S.cfg.opp === 'pvp' ? `${TEAM[st.turnTeam].name}回合` : (st.turnTeam === 0 ? '你的回合' : '人机回合');
      banner(`${who} · ${st.soldiers[activeIndex(st)].name}`, TEAM[st.turnTeam].color, 450);
    }
  }

  function graphAI() {
    const st = S.graph;
    if (st.over || S.anim || isHumanTurn() || S.result) return;
    if (!S.aiAt) { S.aiAt = S.now + 1300; S.aiPlan = null; return; }
    if (S.now < S.aiAt) return;
    if (!S.aiPlan) {
      const pick = aiChoose(st, S.cfg.opp);
      S.aiPlan = { expr: pick.expr, typed: 0, next: S.now };
      S.exprs[st.turnTeam] = '';
      return;
    }
    const p = S.aiPlan;
    if (p.typed < p.expr.length) {
      if (S.now >= p.next) { p.typed += 1; p.next = S.now + 70; S.exprs[st.turnTeam] = p.expr.slice(0, p.typed); A.play('tick'); }
      return;
    }
    if (!p.fired) { p.fired = true; p.at = S.now + 450; return; }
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

  function drawSoldier(s, i, me, st) {
    const x = gx(s.x), y = gy(s.y), r = Math.max(6, 0.75 * gs);
    if (!s.alive) {
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#9a948a'; ctx.beginPath(); ctx.ellipse(x, y + r * 0.5, r * 1.1, r * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      text(ctx, '✖', x, y, { size: 13, color: '#6f6a62', align: 'center', bold: true });
      ctx.globalAlpha = 1;
      return;
    }
    const bob = Math.sin(S.now / 400 + i) * 1.2;
    const d = dirOf(s.team);
    ctx.fillStyle = 'rgba(0,0,0,0.15)'; ctx.beginPath(); ctx.ellipse(x, y + r + 1, r * 0.9, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = TEAM[s.team].color; ctx.beginPath(); ctx.arc(x, y + bob, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = TEAM[s.team].dark; ctx.beginPath(); ctx.arc(x, y + bob - r * 0.15, r * 1.02, Math.PI * 1.05, Math.PI * 1.95); ctx.fill(); // helmet
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x + d * r * 0.2, y + bob + r * 0.1, r * 0.26, 0, Math.PI * 2); ctx.arc(x + d * r * 0.62, y + bob + r * 0.1, r * 0.26, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1b1b1b';
    ctx.beginPath(); ctx.arc(x + d * r * 0.28, y + bob + r * 0.12, r * 0.12, 0, Math.PI * 2); ctx.arc(x + d * r * 0.7, y + bob + r * 0.12, r * 0.12, 0, Math.PI * 2); ctx.fill();
    if (i === me && !st.over) {
      ctx.beginPath(); ctx.arc(x, y, Math.max(10, gs * 1.3) + 2 * Math.sin(S.now / 150), 0, Math.PI * 2);
      ctx.strokeStyle = TEAM[s.team].color; ctx.lineWidth = 2; ctx.stroke();
    }
    text(ctx, s.name, x, y - Math.max(13, gs * 1.3), { size: 10, bold: true, color: TEAM[s.team].color, align: 'center' });
  }

  function drawGraph() {
    const st = S.graph;
    graphAI();
    const fw = W - SL - SR - PANEL_W - 12, fh = H - SB - 12;
    gs = Math.min(fw / (2 * XMAX), fh / (2 * YMAX));
    const [shx, shy] = J.shake(S.now);
    gox = SL + (fw - 2 * XMAX * gs) / 2 + shx; goy = 6 + (fh - 2 * YMAX * gs) / 2 + shy;
    // field
    rr(ctx, gox, goy + 3, 2 * XMAX * gs, 2 * YMAX * gs, 4, 'rgba(0,0,0,0.1)');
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
    // obstacles: shaded rocks; craters: paper-coloured holes with a scorched rim
    for (const o of st.obstacles) {
      const x = gx(o.x), y = gy(o.y), r = o.r * gs;
      const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
      g.addColorStop(0, '#8d826f'); g.addColorStop(1, '#4b4338');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    for (const h of st.holes) {
      const x = gx(h.x), y = gy(h.y), r = h.r * gs;
      ctx.fillStyle = C.white; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(60,50,35,0.35)'; ctx.lineWidth = 2; ctx.stroke();
    }
    [0, 1].forEach(t => {
      const pth = S.lastPath && S.lastPath[t];
      if (!pth) return;
      ctx.save(); ctx.globalAlpha = 0.35; ctx.strokeStyle = TEAM[t].color; ctx.lineWidth = 1.5; ctx.setLineDash([3, 4]);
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
      text(ctx, d > 0 ? 'x →' : '← x', gx(shooter.x) + d * 36, gy(shooter.y) - 10, { size: 11, bold: true, color: TEAM[shooter.team].color, align: 'center' });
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
      if (S.anim && S.anim.killed.has(i)) return; // popped mid-shot
      drawSoldier(s, i, me, st);
      if (shooter && S.cfg.assist !== 'standard' && s.alive && s.team !== shooter.team && !st.over) {
        const x = gx(s.x), y = gy(s.y);
        const r = relative(st, me, s.x, s.y);
        const lab = `(${r.dx.toFixed(1)}, ${r.dy.toFixed(1)})`;
        ctx.font = '10px sans-serif';
        const hw = ctx.measureText(lab).width / 2 + 2;
        const lx = Math.max(gx(-XMAX) + hw, Math.min(gx(XMAX) - hw, x));
        const ly = y > gy(-YMAX) - 16 ? y - Math.max(24, gs * 2.4) : y + Math.max(14, gs * 1.4);
        text(ctx, lab, lx, ly, { size: 10, color: C.ink, align: 'center' });
      }
    });
    if (S.marker && S.now - S.marker.t < 1800) {
      ctx.beginPath(); ctx.arc(gx(S.marker.x), gy(S.marker.y), 4, 0, Math.PI * 2); ctx.fillStyle = C.gold; ctx.fill();
    }
    // shot animation (game time)
    if (S.anim && S.anim.kind === 'graph') {
      const a = S.anim;
      const f = Math.min(1, (S.gt - a.start) / a.dur);
      const n = Math.max(1, Math.floor(a.result.path.length * f));
      const col = TEAM[st.soldiers[a.from].team].color;
      const pts = a.result.path.slice(0, n);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.save(); ctx.globalAlpha = 0.22; ctx.strokeStyle = col; ctx.lineWidth = 8;
      ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(gx(x), gy(y)) : ctx.moveTo(gx(x), gy(y)))); ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = col; ctx.lineWidth = 2.5;
      ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(gx(x), gy(y)) : ctx.moveTo(gx(x), gy(y)))); ctx.stroke();
      const [hx, hy] = a.result.path[n - 1];
      const glow = ctx.createRadialGradient(gx(hx), gy(hy), 0, gx(hx), gy(hy), 11);
      glow.addColorStop(0, 'rgba(255,245,200,1)'); glow.addColorStop(1, 'rgba(255,190,80,0)');
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(gx(hx), gy(hy), 11, 0, Math.PI * 2); ctx.fill();
      if (Math.random() < S.dt * 40) J.add({ kind: 'spark', x: gx(hx), y: gy(hy), vx: (Math.random() - 0.5) * 60, vy: (Math.random() - 0.5) * 60, g: 60, drag: 2, life: 0.35, size: 1.6, color: '#ffd27a' });
      for (const k of a.result.kills) {
        if (k.at > n || a.killed.has(k.i)) continue;
        a.killed.add(k.i); // the moment the curve reaches a soldier: heavy feedback
        const s = st.soldiers[k.i];
        J.burst('heavy', gx(s.x), gy(s.y), { now: S.now, colors: [TEAM[s.team].color, TEAM[s.team].dark, '#ffffff'], ring: gs * 3, ringColor: 'rgba(255,255,255,', flash: gs * 3, smoke: false, mult: 1.2 });
        J.number('击倒！', gx(s.x), gy(s.y) - 16, TEAM[1 - s.team].color, true);
        A.play('pop'); A.play('hit'); P.vibrate(true);
      }
      if (f >= 1) finishGraphAnim();
    }
    J.drawWorld(ctx);
    J.drawNums(ctx);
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
    btn(SL + 4, CAP.y, 46, 26, '退出', () => { S.scene = 'title'; J.clear(); }, { fill: 'rgba(43,43,43,0.7)', size: 11 });
    muteBtn(SL + 56, CAP.y - 2, true);
    y += 22;
    rr(ctx, px, y, pw, 36, 8, C.white, TEAM[team].color, S.err ? 2.5 : 1.5);
    const shown = 'y = ' + (pretty(S.exprs[team]) || '');
    let fs = 16;
    ctx.font = `bold ${fs}px sans-serif`;
    while (ctx.measureText(shown).width > pw - 16 && fs > 10) { fs -= 1; ctx.font = `bold ${fs}px sans-serif`; }
    text(ctx, shown + ((isHumanTurn() || S.aiPlan) && Math.floor(S.now / 500) % 2 ? '|' : ''), px + 8, y + 18, { size: fs, bold: true });
    y += 40;
    text(ctx, S.err || (S.cfg.assist !== 'standard' ? '虚线 = 你的曲线开头' : '点场地可查看相对坐标'), px + 4, y + 6, { size: 11, color: S.err ? C.red : C.soft, bold: !!S.err });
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
      btn(px + cidx * (kw + 4), y + r * (kh + 4), kw, kh, k, () => keyInput(val), { fill, color: C.ink, stroke: '#cfc6b3', lw: 1, size: 14, disabled: !human, sfx: 'key' });
    }));
    y += rows * (kh + 4) + 2;
    btn(px, y, pw - 48, 38, '🚀 发射', () => fireGraph(S.exprs[team]), { fill: TEAM[team].color, size: 15, disabled: !human || !S.exprs[team], sfx: 'tick' });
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

  // ---------------- banner / toast ----------------
  function drawBanner() {
    const B = S.banner;
    if (!B || S.now < B.t || S.result) return;
    const age = S.now - B.t, life = 1150;
    if (age > life) { S.banner = null; return; }
    if (!B.played) { B.played = true; A.play('turn'); }
    const kin = Math.min(1, age / 180), kout = age > life - 250 ? (life - age) / 250 : 1;
    const ease = 1 - Math.pow(1 - kin, 3);
    const bh = 46, by = H * 0.44 - bh / 2;
    ctx.save(); ctx.globalAlpha = kout;
    ctx.fillStyle = 'rgba(20,18,16,0.62)'; ctx.fillRect(0, by, W, bh);
    ctx.fillStyle = B.color; ctx.fillRect(0, by, W, 3); ctx.fillRect(0, by + bh - 3, W, 3);
    text(ctx, B.text, W / 2 + (1 - ease) * -W * 0.4, by + bh / 2, { size: 22, bold: true, color: C.white, align: 'center' });
    ctx.restore();
  }

  function drawToast() {
    if (!S.toast) return;
    const age = S.now - S.toast.t;
    if (age > S.toast.ms) { S.toast = null; return; }
    const lines = wrap(ctx, S.toast.text, Math.min(520, W - 120), 13);
    const w = Math.min(540, W - 100), h = lines.length * 19 + 14;
    const x = S.scene === 'graph' ? SL + (W - SL - SR - PANEL_W - w) / 2 : (W - w) / 2;
    const y = S.scene === 'duel' ? 130 : 54;
    ctx.save(); ctx.globalAlpha = age > S.toast.ms - 400 ? (S.toast.ms - age) / 400 : Math.min(1, age / 120);
    rr(ctx, x, y, w, h, 10, 'rgba(43,43,43,0.85)');
    lines.forEach((ln, i) => text(ctx, ln, x + w / 2, y + 16 + i * 19, { size: 13, color: C.white, align: 'center' }));
    ctx.restore();
  }

  // ---------------- loop ----------------
  const SCENES = { title: drawTitle, setup: drawSetup, duel: drawDuel, graph: drawGraph };

  function render() {
    const now = Date.now();
    // gameplay clock follows real time (so a slow phone doesn't stretch shots); effects step with a capped dt
    const real = Math.min(0.25, Math.max(0, (now - S.now) / 1000));
    S.now = now;
    S.dt = Math.min(0.05, real);
    S.gt += J.gameDt(now, real) * 1000;
    J.update(S.dt, J.gameDt(now, S.dt));
    S.hits = [];
    paperBg(ctx, W, H);
    const overlay = (S.result && S.now - S.result.at >= 1100) || S.helpOpen;
    S.block = !!overlay;
    try { SCENES[S.scene](); } catch (e) {
      console.error(e);
      text(ctx, '出错了：' + e.message, 12, H - 14, { size: 11, color: C.red });
    }
    S.block = false;
    if (S.scene === 'duel' || S.scene === 'graph') drawBanner();
    drawToast();
    if (S.helpOpen) drawHelp();
    else if (S.result) drawResult();
    drawConfetti();
  }

  function frame() { render(); P.raf(frame); }
  frame();
  return S;
}
