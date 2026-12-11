import { C, rr, text, wrap, para, paperBg } from './draw.js';
import { compile, pretty } from '../core/expr.js';
import { makeRng } from '../core/rng.js';
import {
  L as WL, PLANETS, WEAPONS, newDuel, planShot, applyShot, aiAim, aiPlanMove, uMax, tankY, groundAt, trace, report, AI_LEVELS, MUZZLE,
  FUEL, DRIVE_SPEED, drive,
} from '../core/artillery.js';
import {
  XMAX, YMAX, newGraphGame, simulate, applyGraphShot, aiChoose, activeIndex, relative, dirOf, GRAPH_AI,
} from '../core/graph.js';
import { createJuice } from './juice.js';
import { createAudio } from './audio.js';
import { THEME, makeScenery, drawSky, drawWindStreaks, drawTerrain, drawSurface, blastProps, drawTank } from './scenery.js';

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
    hold: null, dragFn: null, keys: {}, ai: null, focus: null, ko: null, driving: null,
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

  // onTap fires on release; opts.hold(dt, first, h) runs every frame while pressed; opts.drag(x, y) follows the finger
  function hit(x, y, w, h, onTap, sfx, opts) {
    if (S.block || !(onTap || opts)) return;
    S.hits.push(Object.assign({ x, y, w, h, onTap, sfx }, opts || {}));
  }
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
    if (!dis) hit(x, y, w, h, onTap, opt.sfx || 'click', opt.hold ? { hold: opt.hold } : null);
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
    const h = findHit(x, y);
    S.downHit = h;
    S.press = h ? { x: h.x, y: h.y, w: h.w, h: h.h } : null;
    if (h && h.hold) { S.downHit = null; S.hold = { fn: h.hold, t0: S.now, lastRep: S.now }; A.play(h.sfx || 'key'); h.hold(0, true, S.hold); }
    else if (h && h.drag) { S.downHit = null; S.dragFn = h.drag; h.drag(x, y); }
    else if (!h && S.scene === 'duel' && canAim() && y < H - SB - BOT) { S.aiming = true; aimTo(...toBase(x, y)); }
    else if (!h && S.scene === 'graph' && !S.result) markPoint(x, y);
    render();
  };
  P.handlers.move = (x, y) => {
    if (S.aiming && canAim()) aimTo(...toBase(x, y));
    else if (S.dragFn) S.dragFn(x, y);
  };
  P.handlers.up = (x, y) => {
    A.unlock(); // iOS Safari only unlocks audio on touchend
    S.press = null;
    if (S.hold) { S.hold = null; return; }
    if (S.dragFn) { S.dragFn = null; return; }
    if (S.aiming) { S.aiming = false; return; }
    const d = S.downHit; S.downHit = null;
    if (!d) return;
    // tap regions are rebuilt every frame, so match by position, not object identity
    const h = findHit(x, y);
    if (h && sameRect(h, d)) { A.play(h.sfx); h.onTap(x, y); render(); }
  };
  // desktop keyboard: ←→/AD drive · ↑↓/WS raise/lower the barrel · Q/E speed · Space fire · 1-3 shells
  // (function cannon: type the formula, Enter fires). Returns true when the key was used.
  P.handlers.key = (k, down, repeat) => {
    if (k === '*blur*') { S.keys = {}; return false; }
    if (down) A.unlock();
    const lk = k.length === 1 ? k.toLowerCase() : k.toLowerCase();
    if (S.scene === 'duel' && S.duel) {
      if (lk === 'arrowleft' || lk === 'a') { S.keys.left = down; return true; }
      if (lk === 'arrowright' || lk === 'd') { S.keys.right = down; return true; }
      if (!down || !canAim()) return ['arrowup', 'arrowdown', ' '].includes(lk);
      const p = S.duel.players[S.duel.turn];
      const up = p.aim.theta <= 90 ? 0.5 : -0.5;
      if (lk === 'arrowup' || lk === 'w') { nudge(up, 0); return true; }
      if (lk === 'arrowdown' || lk === 's') { nudge(-up, 0); return true; }
      if (lk === 'e' || lk === 'pageup' || lk === '=' || lk === '+') { nudge(0, 0.5); return true; }
      if (lk === 'q' || lk === 'pagedown' || lk === '-') { nudge(0, -0.5); return true; }
      if ((lk === ' ' || lk === 'enter') && !repeat) { A.play('tick'); fireDuel(p.aim.theta, p.aim.u, S.weapon); return true; }
      if (lk === '1' || lk === '2' || lk === '3') {
        const w = ['std', 'heavy', 'triple'][+lk - 1];
        if (w === 'std' || p.ammo[w] > 0) { S.weapon = w; A.play('key'); }
        return true;
      }
      return false;
    }
    if (S.scene === 'graph' && S.graph && down && !S.result && !S.helpOpen) {
      const st = S.graph;
      if (!(isHumanTurn() && !S.anim && !st.over)) return false;
      if (k === 'Enter') { if (S.exprs[st.turnTeam]) { A.play('tick'); fireGraph(S.exprs[st.turnTeam]); } return true; }
      if (k === 'Backspace') { keyInput('⌫'); A.play('key'); return true; }
      if (k === 'Escape') { keyInput('清空'); return true; }
      if (/^[0-9a-z.+\-*/^()]$/i.test(k)) { keyInput(lk); A.play('key'); return true; }
    }
    return false;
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
    S.result = null; S.anim = null; S.aiAt = 0; S.aiPlan = null; S.err = ''; S.marker = null; S.weapon = 'std'; S.hold = null; S.dragFn = null;
    S.confetti = []; S.banner = null; J.clear(); A.setMood('calm');
    S.stats = { shots: [0, 0], hits: [0, 0], direct: [0, 0], dmg: [0, 0], kills: [0, 0] };
    const first = S.cfg.opp === 'pvp' ? '红方先手' : '你的回合';
    if (S.cfg.mode === 'duel') {
      S.duel = newDuel({ seed, planet: S.cfg.planet });
      S.sc = makeScenery(makeRng(seed ^ 0x5eed), W, H, S.duel, groundAt);
      S.tankFx = [0, 1].map(j => ({ recoil: 0, flash: 0, bob: 0, y: tankY(S.duel, j), vy: 0, slope: 0, wheel: 0, speed: 0, sway: 0, pendingFall: 0, ghost: 100, lastX: null, driveAt: 0 }));
      S.ai = null; S.hold = null; S.dragFn = null; S.keys = {}; S.focus = null; S.ko = null; S.driving = null;
      CAM.x = W / 2; CAM.y = H / 2; CAM.z = 1;
      S.scene = 'duel';
      banner(first, TEAM[0].color, 150);
      toast(P.touch ? '拖动场地瞄准 · 按住 ◀ ▶ 开动坦克 · 点「开火」' : '拖动瞄准 · ←→ 开动 · ↑↓ 角度 · Q/E 速度 · 空格 开火', 4200);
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
  // Base mapping: the whole 200 m world fits the screen width and ground level (y = 0) sits on top of the
  // control bar. A camera (zoom + pan, like the genre's shell-following camera) is applied on top as a canvas
  // transform, so terrain, tanks, particles and numbers all live in the same base coordinates.
  const BOT = 66; // control bar height
  let ds = 1, dox = 0, gy0 = 0;
  const sx = (x) => dox + x * ds;
  const sy = (y) => gy0 - y * ds;
  const CAM = { x: W / 2, y: H / 2, z: 1 };
  const toBase = (x, y) => [(x - W / 2) / CAM.z + CAM.x, (y - H / 2) / CAM.z + CAM.y];
  const toScreen = (bx, by) => [(bx - CAM.x) * CAM.z + W / 2, (by - CAM.y) * CAM.z + H / 2];
  const tankK = () => (MUZZLE * ds) / 13; // drawTank design units → base px (turret pivot = MUZZLE m)

  function layoutDuel() {
    ds = Math.min((W - SL - SR) / WL, (H - SB - BOT - 54) / 66);
    dox = SL + (W - SL - SR - WL * ds) / 2;
    gy0 = H - SB - BOT;
  }

  function canAim() { return S.scene === 'duel' && S.duel && !S.duel.over && !S.anim && isHumanTurn() && !S.result; }

  const tankBase = (j) => [sx(S.duel.players[j].x), sy(S.tankFx[j].y)];
  const tilt = (st, j) => Math.atan((groundAt(st, st.players[j].x + 2.5) - groundAt(st, st.players[j].x - 2.5)) / 5);
  function muzzleBase(j) {
    const [x, y] = tankBase(j), k = tankK();
    const a = (S.duel.players[j].aim.theta * Math.PI) / 180;
    return [x + Math.cos(a) * 18 * k, y - 13 * k - Math.sin(a) * 18 * k, a];
  }

  function aimTo(bx, by) {
    const st = S.duel, me = st.turn;
    const tx = sx(st.players[me].x), ty = sy(S.tankFx[me].y + MUZZLE);
    const dx = bx - tx, dy = ty - by;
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
  // ± buttons: one step on press, then auto-repeat while held
  const repeater = (fn) => (dt, first, h) => {
    if (!canAim()) return;
    if (first) { fn(); return; }
    if (S.now - h.t0 > 380 && S.now - h.lastRep > 55) { h.lastRep = S.now; fn(); }
  };

  // ---- driving ----
  function driveStep(dir, dt, maxDist, quiet) {
    const st = S.duel, me = st.turn, fx = S.tankFx[me];
    fx.speed = Math.min(1, fx.speed + dt * 4);
    let want = DRIVE_SPEED * (0.25 + 0.75 * fx.speed) * dt;
    if (maxDist != null) want = Math.min(want, maxDist);
    const r = drive(st, me, dir * want);
    S.driving = { dir, at: S.now };
    fx.driveAt = S.now;
    if (r.moved > 0) {
      const k = tankK(), [bx, by] = tankBase(me), T = THEME[st.planet];
      fx.wheel += (dir * r.moved) / 0.45;
      fx.sway = Math.max(-1.2, Math.min(1.2, fx.sway - dir * r.moved * 0.9));
      if (Math.random() < dt * 28) J.add({ kind: 'smoke', x: bx - dir * 13 * k, y: by - 1, vx: -dir * (20 + Math.random() * 25), vy: -10 - Math.random() * 15, drag: 1.6, life: 0.6 + Math.random() * 0.4, size: 1.5 + Math.random() * 2.5, color: T.dust });
      if (Math.random() < dt * 7) J.add({ kind: 'smoke', x: bx - dir * 14 * k, y: by - 12 * k, vx: -dir * 8, vy: -14, drag: 1, life: 0.8, size: 1.5, color: 'rgba(70,70,70,' });
    }
    if (r.blocked && r.moved < want * 0.5) {
      fx.speed = 0;
      if (!quiet && (!S.blockMsgAt || S.now - S.blockMsgAt > 1300)) {
        S.blockMsgAt = S.now;
        toast({ steep: '坡太陡了，开不上去', fuel: '油量用完了，这回合不能再开', edge: '已经到地图边缘了', tank: '前面有坦克挡着' }[r.blocked], 1400);
        A.play('clank'); fx.bob = -1.5;
      }
      return false;
    }
    return true;
  }
  const moveHold = (dir) => (dt) => { if (canAim() && dt > 0) driveStep(dir, dt); };

  // ---- firing ----
  function fireDuel(theta, u, weapon) {
    const st = S.duel;
    if (weapon !== 'std' && st.players[st.turn].ammo[weapon] <= 0) weapon = 'std';
    S.hold = null; S.keys.left = S.keys.right = false;
    const plan = planShot(st, theta, u, weapon);
    const tmax = Math.max(...plan.traces.map(t => t.t));
    const mid = plan.traces[Math.floor(plan.traces.length / 2)];
    let apex = 0;
    mid.points.forEach((p, i) => { if (p[1] > mid.points[apex][1]) apex = i; });
    S.anim = { kind: 'duel', plan, start: S.gt, dur: Math.max(1100, Math.min(3200, tmax * 520)), apexF: apex / mid.points.length, whistled: false, head: null, headW: null };
    S.weapon = 'std';
    S.stats.shots[st.turn] += 1;
    st.players[st.turn].aim = { theta, u };
    S.tankFx[st.turn].lastX = st.players[st.turn].x;
    const [mx, my, a] = muzzleBase(st.turn);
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
      if (direct) biggest = 'heavy';
      J.burst(direct ? 'heavy' : 'medium', x, y, {
        now: S.now, mult: multi * (w.R / 8), debris: T.debris, smokeColor: T.smoke, wind: st.wind * 20,
        ring: w.R * ds * 1.4, flash: w.R * ds * 1.8, shake: direct ? 1 : 0.7, speed: 1.2,
      });
      S.sc.scorch.push({ x: tr.end.x, y: tr.end.y, r: w.R * 0.75 });
      if (S.sc.scorch.length > 40) S.sc.scorch.shift();
      for (const p of blastProps(S.sc, tr.end.x, tr.end.y, w.R * 0.9)) {
        const cols = p.kind === 'pine' || p.kind === 'bush' ? ['#4f8f45', '#6b4a2b', '#3f7a3a'] : T.debris;
        J.burst('small', sx(p.x), sy(p.h0) - 4, { now: S.now, debris: cols, smoke: false, shake: 0, mult: 1.2, colors: ['#ffd27a'] });
      }
    }
    A.play('boom', w.R / 12);
    const foe = 1 - shooter;
    res.damage.forEach((d, j) => {
      if (d <= 0) return;
      const [tx, ty] = tankBase(j);
      S.tankFx[j].flash = 1; S.tankFx[j].bob = -6;
      J.number(`-${d}`, tx, ty - 34, j === shooter ? C.gold : C.red, res.direct && j === foe);
      if (j === foe) { S.stats.hits[shooter] += 1; S.stats.dmg[shooter] += d; }
    });
    res.fall.forEach((f, j) => { S.tankFx[j].pendingFall = f; if (j === foe && f > 0) S.stats.dmg[shooter] += f; });
    if (res.damage[foe] > 0) { A.play('hit'); P.vibrate(true); }
    if (res.direct) { S.stats.direct[shooter] += 1; const [tx, ty] = tankBase(foe); J.number('直击！', tx, ty - 64, C.gold, true); }
    const mid = plan.traces[Math.floor(plan.traces.length / 2)];
    if (mid.end && mid.reason !== 'out') S.focus = { x: sx(mid.end.x), y: sy(mid.end.y), until: S.now + 900 };
    const r = report(st, mid, plan.theta, plan.u);
    const parts = [`飞行 ${r.t.toFixed(2)} s`, `最高 +${r.apexRise.toFixed(1)} m`];
    if (r.range != null && mid.reason !== 'out') parts.push(`水平位移 ${r.range.toFixed(1)} m`); else parts.push('飞出场地');
    toast(parts.join(' · '), 2600);
    if (st.over) {
      const loser = 1 - st.winner;
      const [lx, ly] = tankBase(loser);
      J.burst('heavy', lx, ly - 8, { now: S.now, mult: 2, debris: ['#3d3b38', '#2b2b2b', TEAM[loser].color], ring: 70, flash: 80, smokeColor: 'rgba(50,50,50,', speed: 1.5 });
      J.slowUntil = S.now + 900; J.slow = 0.3; // KO slow-mo
      S.ko = { x: lx, y: ly, until: S.now + 1700 };
      A.play('boom', 1);
      finish(st.winner);
    } else {
      S.ai = null;
      const lowHp = st.players.some(p => p.hp <= 40);
      A.setMood(lowHp ? 'tense' : 'calm');
      const who = S.cfg.opp === 'pvp' ? `${TEAM[st.turn].name}回合` : (st.turn === 0 ? '你的回合' : '人机回合');
      banner(who, TEAM[st.turn].color, biggest === 'heavy' ? 1000 : 800);
    }
  }

  // ---- AI turn: think → (drive) → swing barrel → fire ----
  function duelAI() {
    const st = S.duel;
    if (st.over || S.anim || isHumanTurn() || S.result) return;
    if (!S.ai) { S.ai = { phase: 'think', at: S.now + 1300 }; return; }
    const ai = S.ai;
    if (ai.phase === 'think') {
      if (S.now < ai.at) return;
      const d = aiPlanMove(st, S.cfg.opp);
      if (Math.abs(d) > 0.5) { ai.phase = 'drive'; ai.left = Math.abs(d); ai.dir = Math.sign(d); }
      else { ai.phase = 'aim0'; ai.at = S.now + 150; }
      return;
    }
    if (ai.phase === 'drive') {
      const x0 = st.players[st.turn].x;
      const ok = driveStep(ai.dir, S.dt, ai.left, true);
      ai.left -= Math.abs(st.players[st.turn].x - x0);
      if (!ok || ai.left <= 0.05) { ai.phase = 'aim0'; ai.at = S.now + 500; }
      return;
    }
    if (ai.phase === 'aim0') {
      if (S.now < ai.at) return;
      ai.plan = aiAim(st, S.cfg.opp);
      ai.from = { ...st.players[st.turn].aim }; ai.t0 = S.now; ai.phase = 'aim'; ai.at = S.now + 950;
      return;
    }
    const k = Math.min(1, (S.now - ai.t0) / 650), e = k * k * (3 - 2 * k);
    st.players[st.turn].aim = { theta: ai.from.theta + (ai.plan.theta - ai.from.theta) * e, u: ai.from.u + (ai.plan.u - ai.from.u) * e };
    if (S.now < ai.at) return;
    const p = ai.plan; S.ai = null;
    fireDuel(p.theta, p.u, p.weapon);
  }

  // ---- per-frame tank physics for display: settle/fall onto the ground, wheel/sway/recoil decay ----
  function updateTanks() {
    const st = S.duel;
    st.players.forEach((p, j) => {
      const fx = S.tankFx[j];
      const target = tankY(st, j);
      if (fx.falling || fx.y - target > Math.max(0.35, 14 * S.dt)) {
        fx.falling = true;
        fx.vy += 34 * S.dt;
        fx.y -= fx.vy * S.dt;
        if (fx.y <= target) { fx.y = target; fx.falling = false; landTank(j); }
      } else fx.y = target;
      fx.slope += (tilt(st, j) - fx.slope) * Math.min(1, S.dt * 10);
      fx.recoil = Math.max(0, fx.recoil - S.dt * 4);
      fx.flash = Math.max(0, fx.flash - S.dt * 6);
      fx.bob += (0 - fx.bob) * Math.min(1, S.dt * 12);
      if (!fx.driveAt || S.now - fx.driveAt > 60) fx.speed = Math.max(0, fx.speed - S.dt * 6);
      fx.sway += ((st.wind || 0) * 0.25 + Math.sin(S.now / 500 + j) * 0.08 - fx.sway) * Math.min(1, S.dt * 3);
      fx.ghost = fx.ghost == null ? p.hp : Math.max(p.hp, fx.ghost - S.dt * 40);
    });
  }
  function landTank(j) {
    const fx = S.tankFx[j], [x, y] = tankBase(j);
    if (fx.vy > 6) {
      J.burst('small', x, y, { now: S.now, debris: THEME[S.duel.planet].debris, smokeColor: THEME[S.duel.planet].dust, colors: ['#bba98a'], shake: 1.2, mult: 1.5 });
      A.play('thud');
    }
    if (fx.pendingFall > 0) { J.number(`坠落 -${fx.pendingFall}`, x, y - 52, C.red, false); fx.flash = 0.6; fx.pendingFall = 0; P.vibrate(false); }
    fx.vy = 0;
  }

  // ---- camera director ----
  function camTarget() {
    const st = S.duel;
    if (S.ko && S.now < S.ko.until) return { x: S.ko.x, y: S.ko.y - 25, z: 2 };
    if (S.anim && S.anim.head) return { x: S.anim.head[0], y: S.anim.head[1], z: 1.5 };
    if (S.focus && S.now < S.focus.until) return { x: S.focus.x, y: S.focus.y - 15, z: 1.6 };
    const [tx, ty] = tankBase(st.turn);
    if (S.driving && S.now - S.driving.at < 700) return { x: tx + S.driving.dir * 70, y: ty - 35, z: 1.45 };
    if (!st.over && !isHumanTurn()) return { x: tx, y: ty - 45, z: 1.25 };
    return { x: W / 2, y: H / 2, z: 1 };
  }
  function updateCam() {
    const T = camTarget();
    const kp = 1 - Math.exp(-S.dt * (S.anim ? 8 : 4.5)), kz = 1 - Math.exp(-S.dt * 3.5);
    CAM.z += (T.z - CAM.z) * kz;
    CAM.x += (T.x - CAM.x) * kp; CAM.y += (T.y - CAM.y) * kp;
    const hw = W / (2 * CAM.z), hh = H / (2 * CAM.z);
    CAM.x = Math.max(hw, Math.min(W - hw, CAM.x));
    CAM.y = Math.min(H - hh, CAM.y);
  }

  function drawDuel() {
    const st = S.duel;
    layoutDuel();
    duelAI();
    if (canAim()) {
      const dir = (S.keys.right ? 1 : 0) - (S.keys.left ? 1 : 0);
      if (dir) driveStep(dir, S.dt);
    }
    updateTanks();
    // shell position for the camera (game time, so hit-stop/slow-mo apply)
    if (S.anim) {
      const f = Math.min(1, (S.gt - S.anim.start) / S.anim.dur);
      const mid = S.anim.plan.traces[Math.floor(S.anim.plan.traces.length / 2)];
      const [hx, hy] = mid.points[Math.max(0, Math.floor(mid.points.length * f) - 1)];
      S.anim.head = [sx(hx), sy(hy)]; S.anim.headW = [hx, hy];
      if (!S.anim.whistled && f >= S.anim.apexF) {
        S.anim.whistled = true;
        const left = ((1 - f) * S.anim.dur) / 1000;
        if (left > 0.45) A.play('whistle', left);
      }
    }
    updateCam();
    const driving = S.driving && S.now - S.driving.at < 90;
    A.engine(driving ? 0.35 + 0.65 * S.tankFx[st.turn].speed : 0);
    const T = THEME[st.planet];
    const [shx, shy] = J.shake(S.now);
    drawSky(ctx, W, H, st.planet, S.sc, S.now, st.wind, { ox: (CAM.x - W / 2) * CAM.z, oy: (CAM.y - H / 2) * CAM.z });
    drawWindStreaks(ctx, W, H, st.wind, S.now, st.planet === 'moon');
    ctx.save();
    ctx.translate(shx + W / 2, shy + H / 2); ctx.scale(CAM.z, CAM.z); ctx.translate(-CAM.x, -CAM.y);
    drawTerrain(ctx, st, sx, sy, st.planet, S.sc, ds);
    drawSurface(ctx, st, sx, sy, st.planet, S.sc, ds, groundAt, S.now, st.wind);
    const me = st.turn;
    // previous shot of each tank, only while it is still standing where it fired from
    st.players.forEach((p, j) => {
      const fx = S.tankFx[j];
      if (!p.last || fx.lastX == null || Math.abs(p.x - fx.lastX) > 0.05) return;
      ctx.save(); ctx.globalAlpha = 0.45; ctx.strokeStyle = TEAM[j].color; ctx.setLineDash([3, 5]); ctx.lineWidth = 1.5 / CAM.z;
      ctx.beginPath(); p.last.points.forEach(([x, y], k) => (k ? ctx.lineTo(sx(x), sy(y)) : ctx.moveTo(sx(x), sy(y)))); ctx.stroke();
      ctx.restore();
    });
    // aim preview (assist)
    const aim = st.players[me].aim;
    if (canAim() && PREVIEW[S.cfg.assist] > 0) {
      const tr = trace(st, me, aim.theta, Math.min(aim.u, uMax(st, S.weapon)));
      const n = Math.max(2, Math.floor(tr.points.length * PREVIEW[S.cfg.assist]));
      ctx.fillStyle = st.planet === 'moon' ? 'rgba(255,255,255,0.85)' : 'rgba(40,40,40,0.7)';
      const step = Math.max(1, Math.floor(n / 14));
      for (let k = 0; k < n; k += step) {
        const [x, y] = tr.points[k];
        ctx.globalAlpha = 1 - (k / n) * 0.7;
        ctx.beginPath(); ctx.arc(sx(x), sy(y), 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    // tanks
    st.players.forEach((p, j) => {
      const [x, y] = tankBase(j);
      const fx = S.tankFx[j], k = tankK();
      const dead = p.hp <= 0;
      drawTank(ctx, x, y, { color: TEAM[j].color, theta: p.aim.theta, recoil: fx.recoil, flash: fx.flash, dead, slope: fx.slope, bob: fx.bob, scale: k, wheel: fx.wheel, sway: fx.sway });
      if ((p.hp <= 40 || dead) && Math.random() < S.dt * (dead ? 14 : 5)) {
        J.add({ kind: 'smoke', x: x + (Math.random() - 0.5) * 8 * k, y: y - 16 * k, vx: st.wind * 12, vy: -25 - Math.random() * 20, drag: 0.5, life: 1.4, size: 4 + Math.random() * 4, color: dead ? 'rgba(40,40,40,' : 'rgba(110,110,110,' });
        if (dead && Math.random() < 0.5) J.add({ kind: 'spark', x, y: y - 12 * k, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 60, g: 40, drag: 1, life: 0.5, size: 2, color: '#ff8a3d' });
      }
      if (j === me && canAim()) {
        ctx.beginPath(); ctx.arc(x, y - 8 * k, 26 * k + 2 * Math.sin(S.now / 150), 0, Math.PI * 2); ctx.strokeStyle = TEAM[j].color; ctx.lineWidth = 2 / CAM.z; ctx.stroke();
      }
      if (S.cfg.assist === 'novice' && j !== me && !st.over && isHumanTurn() && !S.anim) {
        const dxm = Math.abs(p.x - st.players[me].x), dym = tankY(st, j) - tankY(st, me);
        const lab = `Δx ${dxm.toFixed(0)} m · Δy ${dym >= 0 ? '+' : ''}${dym.toFixed(0)} m`;
        ctx.font = 'bold 11px sans-serif';
        const lw = ctx.measureText(lab).width + 12;
        rr(ctx, x - lw / 2, y - 30 * k - 22, lw, 18, 9, 'rgba(255,253,248,0.88)');
        text(ctx, lab, x, y - 30 * k - 13, { size: 11, bold: true, color: C.ink, align: 'center' });
      }
    });
    // aim gizmo: angle arc + power arrow (green → red) from the turret pivot
    if (canAim()) {
      const [px0, py0] = tankBase(me);
      const gx0 = px0, gyy = py0 - 13 * tankK();
      const a = (aim.theta * Math.PI) / 180;
      const pw = aim.u / uMax(st, S.weapon);
      const len = pw * Math.min(W, H) * 0.55;
      ctx.save();
      ctx.strokeStyle = st.planet === 'moon' ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(gx0, gyy, 34, a <= Math.PI / 2 ? -a : Math.PI, a <= Math.PI / 2 ? 0 : -a, false); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(gx0 - 40, gyy); ctx.lineTo(gx0 + 40, gyy); ctx.setLineDash([2, 3]); ctx.stroke(); ctx.setLineDash([]);
      const col = `hsl(${Math.round(120 - 120 * pw)},75%,45%)`;
      ctx.strokeStyle = col; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      const ex = gx0 + Math.cos(a) * len, ey = gyy - Math.sin(a) * len;
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.moveTo(gx0 + Math.cos(a) * 24, gyy - Math.sin(a) * 24); ctx.lineTo(ex, ey); ctx.stroke();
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
    // shells in flight: glowing trail + shell body pointing along its velocity
    if (S.anim && S.anim.kind === 'duel') {
      const f = Math.min(1, (S.gt - S.anim.start) / S.anim.dur);
      const heavy = S.anim.plan.weapon === 'heavy';
      for (const tr of S.anim.plan.traces) {
        const n = Math.max(1, Math.floor(tr.points.length * f));
        const tail = Math.max(0, n - 40);
        ctx.lineCap = 'round';
        for (let k = tail + 1; k < n; k++) {
          const q = (k - tail) / (n - tail);
          ctx.strokeStyle = `rgba(255,${Math.round(180 + 60 * q)},120,${0.55 * q})`;
          ctx.lineWidth = 1 + 4 * q;
          ctx.beginPath(); ctx.moveTo(sx(tr.points[k - 1][0]), sy(tr.points[k - 1][1])); ctx.lineTo(sx(tr.points[k][0]), sy(tr.points[k][1])); ctx.stroke();
        }
        const [x, y] = tr.points[n - 1];
        const [x1, y1] = tr.points[Math.max(0, n - 2)];
        const px = sx(x), py = sy(y), ang = Math.atan2(sy(y) - sy(y1), sx(x) - sx(x1));
        const glow = ctx.createRadialGradient(px, py, 0, px, py, heavy ? 14 : 10);
        glow.addColorStop(0, 'rgba(255,240,190,0.9)'); glow.addColorStop(1, 'rgba(255,170,60,0)');
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(px, py, heavy ? 14 : 10, 0, Math.PI * 2); ctx.fill();
        ctx.save(); ctx.translate(px, py); ctx.rotate(ang);
        const sl = heavy ? 7 : 5, sw = heavy ? 3.4 : 2.5;
        ctx.fillStyle = '#3a3a3a'; ctx.beginPath(); ctx.ellipse(0, 0, sl, sw, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#c9a227'; ctx.beginPath(); ctx.ellipse(sl * 0.55, 0, sl * 0.45, sw * 0.8, 0, -Math.PI / 2, Math.PI / 2); ctx.fill();
        ctx.restore();
        if (Math.random() < S.dt * 30) J.add({ kind: 'smoke', x: px, y: py, vx: st.wind * 10, vy: -8, drag: 1, life: 0.7, size: 2.5, color: T.smoke });
      }
      if (f >= 1) finishDuelAnim();
    }
    J.drawWorld(ctx);
    J.drawNums(ctx);
    ctx.restore();
    drawEdgeMarkers();
    drawDuelHud();
  }

  // arrows at the screen edge for tanks the camera can't see
  function drawEdgeMarkers() {
    const st = S.duel;
    if (CAM.z < 1.05) return;
    st.players.forEach((p, j) => {
      if (p.hp <= 0) return;
      const [bx, by] = tankBase(j);
      const [px, py] = toScreen(bx, by - 8);
      const top = 64, bottom = H - SB - BOT - 10;
      if (px >= 0 && px <= W && py >= top && py <= bottom) return;
      const cx = Math.max(SL + 22, Math.min(W - SR - 22, px)), cy = Math.max(top + 12, Math.min(bottom - 6, py));
      const a = Math.atan2(py - cy, px - cx);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      ctx.fillStyle = TEAM[j].color; ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, -8); ctx.lineTo(-6, 8); ctx.closePath(); ctx.fill();
      ctx.restore();
      const d = Math.abs(p.x - st.players[st.turn].x);
      if (j !== st.turn) text(ctx, `${d.toFixed(0)} m`, cx - Math.cos(a) * 22, cy - Math.sin(a) * 16, { size: 11, bold: true, color: TEAM[j].color, align: 'center' });
    });
  }

  function drawMiniMap(cx, y, w, h) {
    const st = S.duel;
    rr(ctx, cx - w / 2, y, w, h, 6, 'rgba(255,253,248,0.82)', 'rgba(0,0,0,0.25)', 1);
    const mx = (x) => cx - w / 2 + 3 + (x / WL) * (w - 6);
    const my = (v) => y + h - 3 - (v / 80) * (h - 6);
    ctx.save(); ctx.beginPath(); ctx.rect(cx - w / 2 + 1, y + 1, w - 2, h - 2); ctx.clip();
    ctx.fillStyle = THEME[st.planet].ground[1];
    ctx.beginPath(); ctx.moveTo(mx(0), y + h);
    for (let i = 0; i < st.terrain.length; i += 6) ctx.lineTo(mx(i * 0.5), my(st.terrain[i]));
    ctx.lineTo(mx(WL), my(st.terrain[st.terrain.length - 1])); ctx.lineTo(mx(WL), y + h); ctx.closePath(); ctx.fill();
    if (CAM.z > 1.02 || CAM.y < H / 2 - 2) {
      const [vx0, vy0] = toBase(0, 0), [vx1, vy1] = toBase(W, H - SB - BOT);
      const wx0 = (vx0 - dox) / ds, wx1 = (vx1 - dox) / ds, wy0 = (gy0 - vy0) / ds, wy1 = (gy0 - vy1) / ds;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1;
      ctx.strokeRect(mx(wx0), my(wy0), mx(wx1) - mx(wx0), my(wy1) - my(wy0));
    }
    st.players.forEach((p, j) => {
      ctx.fillStyle = p.hp > 0 ? TEAM[j].color : '#777';
      ctx.beginPath(); ctx.arc(mx(p.x), my(S.tankFx[j].y + 2), 3, 0, Math.PI * 2); ctx.fill();
    });
    if (S.anim && S.anim.headW) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#2b2b2b'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(mx(S.anim.headW[0]), Math.max(y + 3, my(S.anim.headW[1])), 2.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  function drawDuelHud() {
    const st = S.duel;
    const light = st.planet === 'moon';
    // HP cards (animated drain: a lighter "ghost" bar lags behind)
    const hpW = 150;
    [0, 1].forEach(j => {
      const p = st.players[j];
      const fx = S.tankFx[j];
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
    btn(SL + 8, 50, 46, 24, '退出', () => { S.scene = 'title'; J.clear(); S.hold = null; }, { fill: 'rgba(43,43,43,0.7)', size: 11 });
    muteBtn(SL + 58, 48, true);
    // planet + wind gauge, then the mini-map
    const P2 = PLANETS[st.planet];
    const cx = (SL + 8 + hpW + CAP.x - hpW - 16) / 2;
    text(ctx, `${P2.emoji} g = ${P2.g} m s⁻²`, cx - 6, 14, { size: 12, bold: true, align: 'right', color: light ? C.white : C.ink });
    const wx0 = cx + 6, wy0 = 14;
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
    const mmW = Math.min(200, CAP.x - hpW - 16 - (SL + 8 + hpW) - 24);
    drawMiniMap(cx, 25, mmW, 28);
    drawDuelBar();
  }

  // bottom control bar: move (◀ ▶ + fuel) · angle / speed · weapons · fire
  function drawDuelBar() {
    const st = S.duel, me = st.turn, p = st.players[me];
    const by = H - SB - BOT;
    ctx.fillStyle = '#fbf8f0'; ctx.fillRect(0, by, W, BOT + SB);
    ctx.fillStyle = TEAM[me].color; ctx.fillRect(0, by, W, 2.5);
    if (!canAim()) {
      let msg = '';
      if (st.over) msg = '对局结束';
      else if (S.anim) msg = '炮弹飞行中…';
      else if (S.ai) msg = { think: '人机思考中…', drive: '人机移动中…', aim0: '人机瞄准中…', aim: '人机瞄准中…' }[S.ai.phase];
      else msg = '…';
      text(ctx, msg, W / 2, by + BOT / 2 + 1, { size: 14, bold: true, color: C.soft, align: 'center' });
      return;
    }
    const aim = p.aim, um = uMax(st, S.weapon);
    if (aim.u > um) aim.u = Math.round(um * 10) / 10;
    // move cluster
    const mxL = SL + 8;
    btn(mxL, by + 7, 48, 40, '◀', null, { fill: C.ink, size: 18, hold: moveHold(-1), sfx: 'key' });
    btn(mxL + 52, by + 7, 48, 40, '▶', null, { fill: C.ink, size: 18, hold: moveHold(1), sfx: 'key' });
    const fuel = p.fuel / FUEL;
    rr(ctx, mxL, by + 52, 100, 8, 4, '#e6dfd0');
    if (fuel > 0) rr(ctx, mxL, by + 52, 100 * fuel, 8, 4, fuel < 0.25 ? '#e0533f' : '#d9a21b');
    text(ctx, '油', mxL + 104, by + 56, { size: 10, bold: true, color: C.soft });
    // aim panel
    const fireW = 108, fireX = W - SR - fireW - 4;
    const ax = mxL + 122, ar = fireX - 10;
    const th = (aim.theta * Math.PI) / 180;
    text(ctx, `θ ${aim.theta.toFixed(1)}°`, ax, by + 18, { size: 14, bold: true });
    btn(ax + 74, by + 6, 28, 24, '−', null, { fill: C.soft, size: 15, hold: repeater(() => nudge(-0.5, 0)), sfx: 'key' });
    btn(ax + 106, by + 6, 28, 24, '+', null, { fill: C.soft, size: 15, hold: repeater(() => nudge(0.5, 0)), sfx: 'key' });
    const chipW = 54, chips = 3;
    if (ax + 142 + 108 < ar - chips * (chipW + 4)) text(ctx, `uₓ ${(aim.u * Math.cos(th)).toFixed(1)} · uᵧ ${(aim.u * Math.sin(th)).toFixed(1)}`, ax + 142, by + 18, { size: 11, color: C.soft });
    ['std', 'heavy', 'triple'].forEach((k, i) => {
      const w = WEAPONS[k];
      const left = k === 'std' ? '∞' : p.ammo[k];
      const sel = S.weapon === k;
      btn(ar - (chips - i) * (chipW + 4) + 4, by + 6, chipW, 24, `${w.name.slice(0, 2)} ${left}`, () => { S.weapon = k; }, { fill: sel ? C.ink : C.white, color: sel ? C.white : C.ink, stroke: '#bdb4a2', size: 11, disabled: k !== 'std' && p.ammo[k] <= 0, sfx: 'key' });
    });
    // speed slider with the previous shot's speed marked
    text(ctx, `u ${aim.u.toFixed(1)}`, ax, by + 48, { size: 14, bold: true });
    btn(ax + 74, by + 36, 28, 24, '−', null, { fill: C.soft, size: 15, hold: repeater(() => nudge(0, -0.5)), sfx: 'key' });
    const tx0 = ax + 110, tx1 = ar - 34, ty = by + 48;
    btn(ar - 28, by + 36, 28, 24, '+', null, { fill: C.soft, size: 15, hold: repeater(() => nudge(0, 0.5)), sfx: 'key' });
    const fr = Math.max(0, Math.min(1, aim.u / um));
    rr(ctx, tx0, ty - 4, tx1 - tx0, 8, 4, '#e6dfd0');
    const grd = ctx.createLinearGradient(tx0, 0, tx1, 0);
    grd.addColorStop(0, '#3aa655'); grd.addColorStop(0.6, '#e2b23a'); grd.addColorStop(1, '#d9483b');
    if (fr > 0) rr(ctx, tx0, ty - 4, (tx1 - tx0) * fr, 8, 4, grd);
    if (p.last) {
      const lx = tx0 + (tx1 - tx0) * Math.min(1, p.last.u / um);
      ctx.fillStyle = TEAM[me].color; ctx.beginPath(); ctx.moveTo(lx, ty - 6); ctx.lineTo(lx - 4, ty - 12); ctx.lineTo(lx + 4, ty - 12); ctx.fill();
      text(ctx, '上次', lx, ty + 12, { size: 9, color: TEAM[me].color, align: 'center' });
    }
    ctx.fillStyle = C.white; ctx.strokeStyle = C.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(tx0 + (tx1 - tx0) * fr, ty, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    text(ctx, `最大 ${um.toFixed(0)}`, tx1, ty + 12, { size: 9, color: C.faint, align: 'right' });
    hit(tx0 - 6, by + 34, tx1 - tx0 + 12, 28, null, null, {
      drag: (x) => { const f2 = Math.max(0, Math.min(1, (x - tx0) / (tx1 - tx0))); st.players[st.turn].aim.u = Math.round(f2 * um * 10) / 10; },
    });
    btn(fireX, by + 7, fireW, BOT - 14, '🔥 开火', () => fireDuel(aim.theta, aim.u, S.weapon), { fill: C.red, size: 16, sfx: 'tick' });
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
    const y = S.scene === 'duel' ? 62 : 54;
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
    if (S.hold) S.hold.fn(S.dt, false, S.hold);
    if (S.scene !== 'duel') A.engine(0);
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
