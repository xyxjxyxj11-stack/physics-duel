export const C = {
  paper: '#f6f1e4', grid: '#e4dccb', ink: '#2b2b2b', soft: '#6b6458', faint: '#a79f90',
  blue: '#3a6ea5', red: '#c0392b', green: '#2e8b57', gold: '#c99a2e', purple: '#7d5ba6',
  attack: '#f7dcd5', skill: '#d9e6f5', power: '#e7dcf3', curse: '#d6d2cb',
  white: '#fffdf8', dim: 'rgba(30,25,20,0.55)',
};

export const FONT = 'sans-serif';

export function font(ctx, size, bold) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
}

export function rr(ctx, x, y, w, h, r, fill, stroke, lw) {
  r = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1.5; ctx.stroke(); }
}

export function text(ctx, str, x, y, opt) {
  opt = opt || {};
  font(ctx, opt.size || 14, opt.bold);
  ctx.fillStyle = opt.color || C.ink;
  ctx.textAlign = opt.align || 'left';
  ctx.textBaseline = opt.baseline || 'middle';
  ctx.fillText(str, x, y);
}

// Word-aware wrap: keeps latin words/numbers together, breaks CJK per character.
export function wrap(ctx, str, maxW, size, bold) {
  font(ctx, size, bold);
  const lines = [];
  for (const para of String(str).split('\n')) {
    const tokens = para.match(/[A-Za-z0-9.,;:'’"()\-–=+×÷⁻⁰¹²³⁴⁵⁶⁷⁸⁹°%/√πηρσεθ½ΔΣ]+\s*|\s+|./gu) || [''];
    let line = '';
    for (const tk of tokens) {
      const test = line + tk;
      if (ctx.measureText(test.trimEnd()).width > maxW && line) {
        lines.push(line.trimEnd());
        line = tk.trimStart();
      } else line = test;
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

export function para(ctx, str, x, y, maxW, opt) {
  opt = opt || {};
  const size = opt.size || 14;
  const lh = opt.lh || Math.round(size * 1.4);
  const lines = wrap(ctx, str, maxW, size, opt.bold);
  lines.forEach((ln, i) => text(ctx, ln, x, y + i * lh, Object.assign({}, opt, { baseline: 'top' })));
  return lines.length * lh;
}

export function paraHeight(ctx, str, maxW, size, lh, bold) {
  return wrap(ctx, str, maxW, size, bold).length * (lh || Math.round(size * 1.4));
}

export function bar(ctx, x, y, w, h, frac, color, back) {
  rr(ctx, x, y, w, h, h / 2, back || '#ddd5c4');
  if (frac > 0) rr(ctx, x, y, Math.max(h, w * Math.min(1, frac)), h, h / 2, color);
}

export function paperBg(ctx, W, H) {
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = C.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x < W; x += 22) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
  for (let y = 0; y < H; y += 22) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
  ctx.stroke();
}
