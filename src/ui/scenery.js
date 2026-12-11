// Duel scenery: planet skies, parallax ridges, clouds/stars, layered terrain, tanks.
// Luminance order (OpenGame readability rule): sky/background < terrain < tanks & projectiles.

export const THEME = {
  earth: {
    sky: ['#7fb8e6', '#cfe7f6', '#f7efd9'], far: '#a8c4c9', mid: '#93b79a',
    ground: ['#86b558', '#5f8c3c', '#4a3a26'], rim: '#a6d36b', edge: '#4c7a2c', pebble: 'rgba(60,45,30,0.25)',
    debris: ['#6b5236', '#86b558', '#5a4128'], smoke: 'rgba(110,105,100,', ink: '#2b2b2b',
  },
  mars: {
    sky: ['#c9744a', '#e8a97f', '#f6d6b8'], far: '#cf9372', mid: '#bd7754',
    ground: ['#b65a34', '#93411f', '#5e2814'], rim: '#d77a4f', edge: '#7b3315', pebble: 'rgba(70,25,10,0.3)',
    debris: ['#93411f', '#d77a4f', '#6b2d14'], smoke: 'rgba(150,95,70,', ink: '#2b2b2b',
  },
  moon: {
    sky: ['#070a16', '#141a2e', '#2b3149'], far: '#3a3f52', mid: '#4b5164',
    ground: ['#9b9ea6', '#73767e', '#46484f'], rim: '#c4c7ce', edge: '#5d6068', pebble: 'rgba(40,40,50,0.35)',
    debris: ['#9b9ea6', '#c4c7ce', '#6d7078'], smoke: 'rgba(170,170,180,', ink: '#f2f2f2',
  },
};

// Pre-baked, seeded decorations so nothing flickers between frames.
export function makeScenery(rng, W, H) {
  const ridge = (amp, base, n) => {
    const ph = [rng.next() * 6.28, rng.next() * 6.28, rng.next() * 6.28];
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      pts.push(base - amp * (0.5 * Math.sin(u * 5 + ph[0]) + 0.3 * Math.sin(u * 11 + ph[1]) + 0.2 * Math.sin(u * 23 + ph[2])));
    }
    return pts;
  };
  const stars = [];
  for (let i = 0; i < 90; i++) stars.push({ x: rng.next(), y: rng.next() * 0.7, s: 0.6 + rng.next() * 1.4, tw: rng.next() * 6.28 });
  const clouds = [];
  for (let i = 0; i < 6; i++) clouds.push({ x: rng.next() * 1.3 - 0.15, y: 0.12 + rng.next() * 0.3, s: 0.6 + rng.next() * 0.8 });
  const pebbles = [];
  for (let i = 0; i < 140; i++) pebbles.push({ x: rng.next(), d: 4 + rng.next() * 40, r: 0.8 + rng.next() * 1.8 });
  return { far: ridge(0.09, 0.62, 60), mid: ridge(0.1, 0.72, 60), stars, clouds, pebbles, sun: { x: 0.12 + rng.next() * 0.2, y: 0.16 } };
}

export function drawSky(ctx, W, H, planet, sc, now, wind) {
  const T = THEME[planet];
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, T.sky[0]); g.addColorStop(0.55, T.sky[1]); g.addColorStop(1, T.sky[2]);
  ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);
  if (planet === 'moon') {
    for (const s of sc.stars) {
      ctx.globalAlpha = 0.45 + 0.4 * Math.sin(now / 600 + s.tw);
      ctx.fillStyle = '#fff'; ctx.fillRect(s.x * W, s.y * H, s.s, s.s);
    }
    ctx.globalAlpha = 1;
    const ex = W * 0.78, ey = H * 0.2, er = Math.min(W, H) * 0.07; // Earth in the lunar sky
    const eg = ctx.createRadialGradient(ex - er * 0.3, ey - er * 0.3, er * 0.2, ex, ey, er);
    eg.addColorStop(0, '#7ec3ff'); eg.addColorStop(1, '#1f4f9a');
    ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(110,190,110,0.85)';
    ctx.beginPath(); ctx.ellipse(ex - er * 0.25, ey - er * 0.1, er * 0.35, er * 0.22, 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(ex + er * 0.35, ey + er * 0.35, er * 0.22, er * 0.15, -0.3, 0, Math.PI * 2); ctx.fill();
  } else {
    const sx = sc.sun.x * W, sy = sc.sun.y * H, sr = Math.min(W, H) * (planet === 'mars' ? 0.035 : 0.055);
    const glow = ctx.createRadialGradient(sx, sy, sr * 0.5, sx, sy, sr * 4);
    glow.addColorStop(0, planet === 'mars' ? 'rgba(255,235,200,0.7)' : 'rgba(255,250,215,0.85)');
    glow.addColorStop(1, 'rgba(255,250,215,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(sx, sy, sr * 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = planet === 'mars' ? '#fff1dc' : '#fff8d6';
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
    // clouds drift with the wind (Earth) / dust haze (Mars)
    const drift = (now / 1000) * (6 + Math.abs(wind) * 14) * Math.sign(wind || 1);
    for (const c of sc.clouds) {
      const x = ((((c.x * W + drift * c.s) % (W + 240)) + W + 240) % (W + 240)) - 120, y = c.y * H, s = c.s * 26;
      ctx.fillStyle = planet === 'mars' ? 'rgba(255,225,200,0.35)' : 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(x, y, s, 0, Math.PI * 2); ctx.arc(x + s * 1.1, y + s * 0.15, s * 0.8, 0, Math.PI * 2);
      ctx.arc(x - s * 1.0, y + s * 0.2, s * 0.7, 0, Math.PI * 2); ctx.arc(x + s * 0.3, y - s * 0.5, s * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const ridge = (pts, color, shift) => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-20, H + 20);
    pts.forEach((v, i) => ctx.lineTo(-20 + (i / (pts.length - 1)) * (W + 40) + shift, v * H));
    ctx.lineTo(W + 40, H + 20); ctx.closePath(); ctx.fill();
  };
  ridge(sc.far, T.far, 0);
  ridge(sc.mid, T.mid, 0);
}

// Wind streaks across the sky: count and speed scale with |a|.
export function drawWindStreaks(ctx, W, H, wind, now, light) {
  if (!wind) return;
  const n = Math.round(4 + Math.abs(wind) * 8);
  ctx.strokeStyle = light ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.2;
  for (let i = 0; i < n; i++) {
    const speed = 120 + Math.abs(wind) * 160;
    const y = H * (0.18 + ((i * 0.618) % 1) * 0.45);
    const span = W + 200;
    let x = ((now / 1000) * speed + i * 173) % span;
    x = wind > 0 ? x - 100 : W + 100 - x;
    const len = 18 + Math.abs(wind) * 16;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - Math.sign(wind) * len, y); ctx.stroke();
  }
}

export function drawTerrain(ctx, st, sx, sy, H, planet, sc, ds) {
  const T = THEME[planet];
  const path = () => {
    ctx.beginPath(); ctx.moveTo(sx(0), H + 20);
    for (let i = 0; i < st.terrain.length; i += 2) ctx.lineTo(sx(i * 0.5), sy(st.terrain[i]));
    ctx.lineTo(sx(st.terrain.length * 0.5), sy(st.terrain[st.terrain.length - 1]));
    ctx.lineTo(sx(st.terrain.length * 0.5), H + 20); ctx.closePath();
  };
  let top = H;
  for (const v of st.terrain) top = Math.min(top, sy(v));
  const g = ctx.createLinearGradient(0, top, 0, H);
  g.addColorStop(0, T.ground[0]); g.addColorStop(0.45, T.ground[1]); g.addColorStop(1, T.ground[2]);
  path(); ctx.fillStyle = g; ctx.fill();
  // pebbles follow the current surface, so craters keep their texture
  ctx.save(); path(); ctx.clip();
  ctx.fillStyle = T.pebble;
  const Lw = (st.terrain.length - 1) * 0.5;
  for (const p of sc.pebbles) {
    const x = p.x * Lw, i = Math.round(x / 0.5);
    ctx.beginPath(); ctx.arc(sx(x), sy(st.terrain[i]) + p.d * ds * 0.25 + 6, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // surface: thick lighter rim + dark edge line
  ctx.beginPath();
  for (let i = 0; i < st.terrain.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, sx(i * 0.5), sy(st.terrain[i]) + 2);
  ctx.strokeStyle = T.rim; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < st.terrain.length; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, sx(i * 0.5), sy(st.terrain[i]));
  ctx.strokeStyle = T.edge; ctx.lineWidth = 1.5; ctx.stroke();
}

// A small readable tank: treads, hull, turret, barrel (with recoil), hit flash, damage smoke handled by caller.
export function drawTank(ctx, x, y, o) {
  const { color, theta, recoil = 0, flash = 0, dead = false, slope = 0, bob = 0 } = o;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.rotate(-slope);
  const body = dead ? '#3d3b38' : color;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(0, 1, 16, 3, 0, 0, Math.PI * 2); ctx.fill();
  // barrel (drawn first so the turret covers its root)
  const a = (theta * Math.PI) / 180, len = 18 - recoil * 6;
  ctx.strokeStyle = dead ? '#2a2826' : '#2b2b2b'; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(Math.cos(a) * len, -13 - Math.sin(a) * len); ctx.stroke();
  ctx.lineWidth = 6.5;
  ctx.beginPath(); ctx.moveTo(Math.cos(a) * (len - 1), -13 - Math.sin(a) * (len - 1)); ctx.lineTo(Math.cos(a) * len, -13 - Math.sin(a) * len); ctx.stroke();
  // treads
  ctx.fillStyle = '#2f2f2f';
  ctx.beginPath(); ctx.moveTo(-14, -1); ctx.lineTo(14, -1); ctx.arc(14, -4.5, 3.5, Math.PI / 2, -Math.PI / 2, true); ctx.lineTo(-14, -8); ctx.arc(-14, -4.5, 3.5, -Math.PI / 2, Math.PI / 2, true); ctx.fill();
  ctx.fillStyle = '#6a6a6a';
  for (let i = -10; i <= 10; i += 6.7) { ctx.beginPath(); ctx.arc(i, -4.5, 2, 0, Math.PI * 2); ctx.fill(); }
  // hull
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.moveTo(-15, -8); ctx.lineTo(15, -8); ctx.lineTo(11, -14); ctx.lineTo(-11, -14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(-11, -14, 22, 2);
  // turret
  ctx.fillStyle = body; ctx.beginPath(); ctx.arc(0, -13, 7, Math.PI, 0); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.arc(-2, -16, 2.2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(-15, -8); ctx.lineTo(15, -8); ctx.lineTo(11, -14); ctx.lineTo(-11, -14); ctx.closePath(); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, -13, 7, Math.PI, 0); ctx.stroke();
  if (flash > 0) { // white hit flash
    ctx.globalAlpha = flash; ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, -9, 17, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
