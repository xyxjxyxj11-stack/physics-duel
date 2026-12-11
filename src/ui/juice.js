// Game feel: proportional feedback tiers (camera trauma, hit-stop, particles), floating numbers, flashes.
// Tiers follow the OpenGame "Proportional Feedback" table: small / medium / heavy.

export const TIERS = {
  small: { trauma: 0.14, stop: 0, parts: 4 },
  medium: { trauma: 0.35, stop: 55, parts: 10 },
  heavy: { trauma: 0.75, stop: 100, parts: 22 },
};

export function createJuice() {
  const J = {
    trauma: 0, stopUntil: 0, slowUntil: 0, slow: 1,
    parts: [], rings: [], nums: [], flashes: [],
  };

  J.add = (p) => { if (J.parts.length < 400) J.parts.push(Object.assign({ age: 0, g: 0, drag: 0, vx: 0, vy: 0 }, p)); };

  // Hit-stop and slow-mo affect gameplay time only; shake + UI run on real time.
  J.gameDt = (now, dt) => (now < J.stopUntil ? 0 : now < J.slowUntil ? dt * J.slow : dt);

  J.burst = (tier, x, y, o) => {
    o = o || {};
    const T = TIERS[tier];
    J.trauma = Math.min(1, J.trauma + T.trauma * (o.shake == null ? 1 : o.shake));
    if (T.stop) J.stopUntil = Math.max(J.stopUntil, o.now + T.stop);
    const n = Math.round(T.parts * (o.mult || 1));
    const colors = o.colors || ['#ffd27a', '#f5a623', '#ff7b39'];
    for (let i = 0; i < n; i++) { // sparks
      const a = (o.dir != null ? o.dir + (Math.random() - 0.5) * (o.spread || Math.PI) : Math.random() * Math.PI * 2);
      const v = (90 + Math.random() * 220) * (o.speed || 1);
      J.add({ kind: 'spark', x, y, vx: Math.cos(a) * v, vy: -Math.sin(a) * v, g: 260, drag: 2.2, life: 0.35 + Math.random() * 0.35, size: 1.5 + Math.random() * 2, color: colors[i % colors.length] });
    }
    if (o.debris) for (let i = 0; i < Math.round(n * 0.8); i++) { // terrain chunks with gravity
      const a = Math.PI * (0.15 + Math.random() * 0.7);
      const v = 80 + Math.random() * 200;
      J.add({ kind: 'chunk', x, y, vx: Math.cos(a) * v * (Math.random() < 0.5 ? -1 : 1), vy: -Math.sin(a) * v, g: 520, drag: 0.4, life: 0.8 + Math.random() * 0.5, size: 2 + Math.random() * 3.5, color: o.debris[i % o.debris.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14 });
    }
    if (o.smoke !== false) for (let i = 0; i < Math.ceil(n / 3); i++) {
      J.add({ kind: 'smoke', x: x + (Math.random() - 0.5) * 14, y: y + (Math.random() - 0.5) * 8, vx: (Math.random() - 0.5) * 30 + (o.wind || 0), vy: -20 - Math.random() * 30, drag: 0.8, life: 1.1 + Math.random() * 0.8, size: 6 + Math.random() * 8, color: o.smokeColor || 'rgba(90,90,90,' });
    }
    if (o.ring) J.rings.push({ x, y, r: o.ring, age: 0, life: 0.45, color: o.ringColor || 'rgba(255,240,200,' });
    if (o.flash) J.flashes.push({ x, y, r: o.flash, age: 0, life: 0.16 });
  };

  J.number = (text, x, y, color, big) => J.nums.push({ text, x, y, color, big, age: 0, life: 1.3 });

  J.update = (dt, gdt) => {
    J.trauma = Math.max(0, J.trauma - dt * 1.6);
    for (const p of J.parts) {
      p.age += gdt;
      p.vx *= Math.max(0, 1 - p.drag * gdt); p.vy *= Math.max(0, 1 - p.drag * gdt);
      p.vy += p.g * gdt;
      p.x += p.vx * gdt; p.y += p.vy * gdt;
      if (p.vr) p.rot += p.vr * gdt;
      if (p.floor != null && p.y > p.floor) { p.y = p.floor; p.vy *= -0.3; p.vx *= 0.6; }
    }
    J.parts = J.parts.filter(p => p.age < p.life);
    for (const r of J.rings) r.age += gdt;
    J.rings = J.rings.filter(r => r.age < r.life);
    for (const f of J.flashes) f.age += dt;
    J.flashes = J.flashes.filter(f => f.age < f.life);
    for (const n of J.nums) n.age += dt;
    J.nums = J.nums.filter(n => n.age < n.life);
  };

  J.shake = (now) => {
    const t = J.trauma * J.trauma, m = 12 * t;
    return [m * Math.sin(now / 23.1) * Math.cos(now / 41.7), m * Math.cos(now / 29.3) * Math.sin(now / 37.9)];
  };

  J.drawWorld = (ctx) => {
    for (const p of J.parts) {
      const k = p.age / p.life;
      if (p.kind === 'smoke') {
        ctx.fillStyle = p.color + (0.45 * (1 - k)).toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 + 1.5 * k), 0, Math.PI * 2); ctx.fill();
      } else if (p.kind === 'chunk') {
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = Math.min(1, 3 * (1 - k));
        ctx.fillStyle = p.color; ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.8);
        ctx.restore();
      } else {
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = p.color; ctx.lineWidth = p.size; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    for (const r of J.rings) {
      const k = r.age / r.life;
      ctx.strokeStyle = r.color + (0.8 * (1 - k)).toFixed(3) + ')';
      ctx.lineWidth = 3 * (1 - k) + 1;
      ctx.beginPath(); ctx.arc(r.x, r.y, r.r * (0.3 + 0.9 * k), 0, Math.PI * 2); ctx.stroke();
    }
    for (const f of J.flashes) {
      const k = f.age / f.life;
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r);
      g.addColorStop(0, `rgba(255,255,240,${0.95 * (1 - k)})`);
      g.addColorStop(0.5, `rgba(255,210,120,${0.6 * (1 - k)})`);
      g.addColorStop(1, 'rgba(255,160,60,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
    }
  };

  J.drawNums = (ctx) => {
    for (const n of J.nums) {
      const k = n.age / n.life;
      const pop = k < 0.12 ? 1.7 - 5 * k : 1; // pop then settle
      const size = (n.big ? 30 : 22) * pop;
      ctx.save();
      ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      ctx.font = `bold ${size}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const y = n.y - 34 * Math.min(1, k * 1.5);
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.strokeText(n.text, n.x, y);
      ctx.fillStyle = n.color; ctx.fillText(n.text, n.x, y);
      ctx.restore();
    }
  };

  J.clear = () => { J.parts = []; J.rings = []; J.nums = []; J.flashes = []; J.trauma = 0; J.stopUntil = 0; J.slowUntil = 0; };
  return J;
}
