// Duel scenery: planet skies with parallax, layered terrain with scorch marks, surface props, tanks.
// Luminance order (OpenGame readability rule): sky/background < terrain < tanks & projectiles.

export const THEME = {
  earth: {
    sky: ['#7fb8e6', '#cfe7f6', '#f7efd9'], far: '#a8c4c9', mid: '#93b79a',
    ground: ['#86b558', '#5f8c3c', '#4a3a26'], rim: '#a6d36b', edge: '#4c7a2c', pebble: 'rgba(60,45,30,0.25)',
    debris: ['#6b5236', '#86b558', '#5a4128'], smoke: 'rgba(110,105,100,', ink: '#2b2b2b', dust: 'rgba(150,125,90,',
  },
  mars: {
    sky: ['#c9744a', '#e8a97f', '#f6d6b8'], far: '#cf9372', mid: '#bd7754',
    ground: ['#b65a34', '#93411f', '#5e2814'], rim: '#d77a4f', edge: '#7b3315', pebble: 'rgba(70,25,10,0.3)',
    debris: ['#93411f', '#d77a4f', '#6b2d14'], smoke: 'rgba(150,95,70,', ink: '#2b2b2b', dust: 'rgba(200,120,80,',
  },
  moon: {
    sky: ['#070a16', '#141a2e', '#2b3149'], far: '#3a3f52', mid: '#4b5164',
    ground: ['#9b9ea6', '#73767e', '#46484f'], rim: '#c4c7ce', edge: '#5d6068', pebble: 'rgba(40,40,50,0.35)',
    debris: ['#9b9ea6', '#c4c7ce', '#6d7078'], smoke: 'rgba(170,170,180,', ink: '#f2f2f2', dust: 'rgba(190,190,200,',
  },
};

// Pre-baked, seeded decorations so nothing flickers between frames. Props/tufts remember the ground
// height they grew on (h0): once the ground under them is blown away they are gone.
export function makeScenery(rng, W, H, st, groundAt) {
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
  for (let i = 0; i < 6; i++) clouds.push({ x: rng.next() * 1.3 - 0.15, y: 0.1 + rng.next() * 0.25, s: 0.6 + rng.next() * 0.8 });
  const pebbles = [];
  for (let i = 0; i < 140; i++) pebbles.push({ x: rng.next(), d: 4 + rng.next() * 40, r: 0.8 + rng.next() * 1.8 });
  const Lw = (st.terrain.length - 1) * 0.5;
  const tufts = [];
  for (let x = 1; x < Lw - 1; x += 0.9 + rng.next() * 0.8) tufts.push({ x, h0: groundAt(st, x), len: 0.5 + rng.next() * 0.8, lean: rng.next() * 2 - 1, k: rng.int(2, 3) });
  const props = [];
  const avoid = st.players.map(p => p.x);
  const kinds = st.planet === 'earth' ? ['pine', 'pine', 'bush', 'rock'] : ['rock', 'rock', 'boulder'];
  for (let i = 0; i < (st.planet === 'earth' ? 14 : 10); i++) {
    const x = 6 + rng.next() * (Lw - 12);
    if (avoid.some(a => Math.abs(a - x) < 7)) continue;
    props.push({ x, h0: groundAt(st, x), kind: rng.pick(kinds), size: 0.8 + rng.next() * 0.7, alive: true, ph: rng.next() * 6.28 });
  }
  return { far: ridge(0.09, 0.6, 60), mid: ridge(0.1, 0.7, 60), stars, clouds, pebbles, tufts, props, sun: { x: 0.12 + rng.next() * 0.2, y: 0.14 }, scorch: [] };
}

// cam: { ox, oy } = how far the camera has moved from rest, in screen px (for parallax).
export function drawSky(ctx, W, H, planet, sc, now, wind, cam) {
  const T = THEME[planet];
  const ox = cam ? cam.ox : 0, oy = cam ? cam.oy : 0;
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, T.sky[0]); g.addColorStop(0.55, T.sky[1]); g.addColorStop(1, T.sky[2]);
  ctx.fillStyle = g; ctx.fillRect(-20, -20, W + 40, H + 40);
  if (planet === 'moon') {
    for (const s of sc.stars) {
      ctx.globalAlpha = 0.45 + 0.4 * Math.sin(now / 600 + s.tw);
      ctx.fillStyle = '#fff'; ctx.fillRect(s.x * W - ox * 0.05, s.y * H - oy * 0.05, s.s, s.s);
    }
    ctx.globalAlpha = 1;
    const ex = W * 0.78 - ox * 0.08, ey = H * 0.2 - oy * 0.08, er = Math.min(W, H) * 0.07; // Earth in the lunar sky
    const eg = ctx.createRadialGradient(ex - er * 0.3, ey - er * 0.3, er * 0.2, ex, ey, er);
    eg.addColorStop(0, '#7ec3ff'); eg.addColorStop(1, '#1f4f9a');
    ctx.fillStyle = eg; ctx.beginPath(); ctx.arc(ex, ey, er, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(110,190,110,0.85)';
    ctx.beginPath(); ctx.ellipse(ex - er * 0.25, ey - er * 0.1, er * 0.35, er * 0.22, 0.6, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(ex + er * 0.35, ey + er * 0.35, er * 0.22, er * 0.15, -0.3, 0, Math.PI * 2); ctx.fill();
  } else {
    const sx = sc.sun.x * W - ox * 0.05, sy = sc.sun.y * H - oy * 0.05, sr = Math.min(W, H) * (planet === 'mars' ? 0.035 : 0.055);
    const glow = ctx.createRadialGradient(sx, sy, sr * 0.5, sx, sy, sr * 4);
    glow.addColorStop(0, planet === 'mars' ? 'rgba(255,235,200,0.7)' : 'rgba(255,250,215,0.85)');
    glow.addColorStop(1, 'rgba(255,250,215,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(sx, sy, sr * 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = planet === 'mars' ? '#fff1dc' : '#fff8d6';
    ctx.beginPath(); ctx.arc(sx, sy, sr, 0, Math.PI * 2); ctx.fill();
    const drift = (now / 1000) * (6 + Math.abs(wind) * 14) * Math.sign(wind || 1);
    for (const c of sc.clouds) {
      const x = ((((c.x * W + drift * c.s - ox * 0.15) % (W + 240)) + W + 240) % (W + 240)) - 120, y = c.y * H - oy * 0.15, s = c.s * 26;
      ctx.fillStyle = planet === 'mars' ? 'rgba(255,225,200,0.35)' : 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(x, y, s, 0, Math.PI * 2); ctx.arc(x + s * 1.1, y + s * 0.15, s * 0.8, 0, Math.PI * 2);
      ctx.arc(x - s * 1.0, y + s * 0.2, s * 0.7, 0, Math.PI * 2); ctx.arc(x + s * 0.3, y - s * 0.5, s * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const ridge = (pts, color, f) => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(-60, H + 400);
    pts.forEach((v, i) => ctx.lineTo(-60 + (i / (pts.length - 1)) * (W + 120) - ox * f, v * H - oy * f));
    ctx.lineTo(W + 60, H + 400); ctx.closePath(); ctx.fill();
  };
  ridge(sc.far, T.far, 0.12);
  ridge(sc.mid, T.mid, 0.25);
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

export function drawTerrain(ctx, st, sx, sy, planet, sc, ds) {
  const T = THEME[planet];
  const n = st.terrain.length, Lw = (n - 1) * 0.5;
  const deep = sy(-400);
  const path = () => {
    ctx.beginPath(); ctx.moveTo(sx(-60), deep); ctx.lineTo(sx(-60), sy(st.terrain[0]));
    for (let i = 0; i < n; i += 2) ctx.lineTo(sx(i * 0.5), sy(st.terrain[i]));
    ctx.lineTo(sx(Lw), sy(st.terrain[n - 1])); ctx.lineTo(sx(Lw + 60), sy(st.terrain[n - 1]));
    ctx.lineTo(sx(Lw + 60), deep); ctx.closePath();
  };
  let top = sy(0);
  for (const v of st.terrain) top = Math.min(top, sy(v));
  const g = ctx.createLinearGradient(0, top, 0, sy(-12));
  g.addColorStop(0, T.ground[0]); g.addColorStop(0.5, T.ground[1]); g.addColorStop(1, T.ground[2]);
  path(); ctx.fillStyle = g; ctx.fill();
  ctx.save(); path(); ctx.clip();
  // strata: faint darker bands following the surface
  ctx.strokeStyle = 'rgba(0,0,0,0.06)'; ctx.lineWidth = 3 * ds / 4;
  for (const d of [6, 13, 21]) {
    ctx.beginPath();
    for (let i = 0; i < n; i += 4) (i ? ctx.lineTo : ctx.moveTo).call(ctx, sx(i * 0.5), sy(st.terrain[i] - d));
    ctx.stroke();
  }
  // pebbles follow the current surface, so craters keep their texture
  ctx.fillStyle = T.pebble; ctx.beginPath();
  for (const p of sc.pebbles) {
    const x = p.x * Lw, i = Math.round(x / 0.5), cx = sx(x), cy = sy(st.terrain[i]) + p.d * ds * 0.25 + 6, r = p.r * ds / 4;
    ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, Math.PI * 2);
  }
  ctx.fill();
  // scorch marks from explosions
  for (const m of sc.scorch) {
    const x = sx(m.x), y = sy(m.y), r = m.r * ds * 1.35;
    const sg = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
    sg.addColorStop(0, 'rgba(25,18,12,0.55)'); sg.addColorStop(0.6, 'rgba(35,25,15,0.28)'); sg.addColorStop(1, 'rgba(35,25,15,0)');
    ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // surface: thick lighter rim + dark edge line
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < n; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, sx(i * 0.5), sy(st.terrain[i]) + 2);
  ctx.strokeStyle = T.rim; ctx.lineWidth = 4; ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < n; i += 2) (i ? ctx.lineTo : ctx.moveTo).call(ctx, sx(i * 0.5), sy(st.terrain[i]));
  ctx.strokeStyle = T.edge; ctx.lineWidth = 1.5; ctx.stroke();
}

// Grass on Earth (gone where the ground was blown away), props (trees, bushes, rocks) on every planet.
export function drawSurface(ctx, st, sx, sy, planet, sc, ds, groundAt, now, wind) {
  const T = THEME[planet];
  if (planet === 'earth') {
    ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1, ds * 0.22);
    for (const odd of [0, 1]) {
      ctx.strokeStyle = odd ? '#6ea845' : '#8fc95d'; ctx.beginPath();
      for (const t of sc.tufts) {
        const gy = groundAt(st, t.x);
        if (gy < t.h0 - 0.4) continue;
        const bx = sx(t.x), by = sy(gy);
        const sway = Math.sin(now / 700 + t.x) * 0.15 + wind * 0.12;
        for (let k = odd; k < t.k; k += 2) {
          const a = -Math.PI / 2 + t.lean * 0.35 + (k - 1) * 0.35 + sway;
          const len = t.len * ds * (1 - k * 0.15);
          ctx.moveTo(bx + (k - 1) * ds * 0.15, by); ctx.lineTo(bx + Math.cos(a) * len, by + Math.sin(a) * len);
        }
      }
      ctx.stroke();
    }
  }
  for (const p of sc.props) {
    if (!p.alive) continue;
    const gy = groundAt(st, p.x);
    if (gy < p.h0 - 0.8) { p.alive = false; continue; }
    const x = sx(p.x), y = sy(gy), u = ds * p.size;
    if (p.kind === 'pine') {
      const sway = (Math.sin(now / 900 + p.ph) * 0.03 + wind * 0.025);
      ctx.save(); ctx.translate(x, y); ctx.rotate(sway);
      ctx.fillStyle = '#6b4a2b'; ctx.fillRect(-0.35 * u, -1.6 * u, 0.7 * u, 1.6 * u);
      for (let k = 0; k < 3; k++) {
        const w = (2.2 - k * 0.55) * u, yb = -(1.3 + k * 1.3) * u;
        ctx.fillStyle = k % 2 ? '#3f7a3a' : '#4f8f45';
        ctx.beginPath(); ctx.moveTo(-w, yb); ctx.lineTo(w, yb); ctx.lineTo(0, yb - 2.2 * u); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    } else if (p.kind === 'bush') {
      ctx.fillStyle = '#5c9a48';
      ctx.beginPath(); ctx.arc(x - 0.8 * u, y - 0.6 * u, 0.9 * u, 0, Math.PI * 2); ctx.arc(x + 0.7 * u, y - 0.7 * u, 1.0 * u, 0, Math.PI * 2); ctx.arc(x, y - 1.3 * u, 1.0 * u, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.15)'; ctx.beginPath(); ctx.arc(x - 0.2 * u, y - 1.6 * u, 0.45 * u, 0, Math.PI * 2); ctx.fill();
    } else {
      const big = p.kind === 'boulder' ? 1.6 : 1;
      const rg = ctx.createLinearGradient(x, y - 1.6 * u * big, x, y);
      rg.addColorStop(0, T.rim); rg.addColorStop(1, T.edge);
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.ellipse(x, y - 0.45 * u * big, 1.2 * u * big, 0.75 * u * big, 0, Math.PI, 0); ctx.fill();
    }
  }
}

// Remove props caught in a blast; returns the ones destroyed (for debris).
export function blastProps(sc, x, y, r) {
  const hitList = [];
  for (const p of sc.props) {
    if (!p.alive) continue;
    if (Math.hypot(p.x - x, p.h0 - y) < r) { p.alive = false; hitList.push(p); }
  }
  return hitList;
}

// A readable tank with moving treads. Drawn in "design units"; o.scale maps them to the world
// (the app passes scale so the turret pivot sits exactly MUZZLE metres above the ground).
export function drawTank(ctx, x, y, o) {
  const { color, theta, recoil = 0, flash = 0, dead = false, slope = 0, bob = 0, scale = 1, wheel = 0, sway = 0 } = o;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(scale, scale);
  const body = dead ? '#3d3b38' : color;
  ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(0, 1, 17, 3, -slope, 0, Math.PI * 2); ctx.fill();
  // hull + tracks follow the ground slope
  ctx.save();
  ctx.rotate(-slope);
  ctx.fillStyle = '#2a2a2a';
  ctx.beginPath(); ctx.moveTo(-14, -1); ctx.lineTo(14, -1); ctx.arc(14, -4.5, 3.5, Math.PI / 2, -Math.PI / 2, true); ctx.lineTo(-14, -8); ctx.arc(-14, -4.5, 3.5, -Math.PI / 2, Math.PI / 2, true); ctx.fill();
  // track links slide along the top and bottom runs
  ctx.strokeStyle = '#555'; ctx.lineWidth = 0.9;
  const off = ((wheel * 2.2) % 3 + 3) % 3;
  for (let k = -15 + off; k <= 15; k += 3) {
    ctx.beginPath(); ctx.moveTo(k, -8); ctx.lineTo(k, -6.9); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-k, -1); ctx.lineTo(-k, -2.1); ctx.stroke();
  }
  // road wheels with rotating spokes
  for (let i = -11; i <= 11; i += 5.5) {
    ctx.fillStyle = '#6a6a6a'; ctx.beginPath(); ctx.arc(i, -4.5, 2.3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#3d3d3d'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(i + Math.cos(wheel) * 2, -4.5 + Math.sin(wheel) * 2); ctx.lineTo(i - Math.cos(wheel) * 2, -4.5 - Math.sin(wheel) * 2); ctx.stroke();
    ctx.fillStyle = '#8a8a8a'; ctx.beginPath(); ctx.arc(i, -4.5, 0.8, 0, Math.PI * 2); ctx.fill();
  }
  const hg = ctx.createLinearGradient(0, -14, 0, -8);
  hg.addColorStop(0, dead ? '#4a4744' : shade(body, 0.25)); hg.addColorStop(1, dead ? '#2f2d2b' : shade(body, -0.2));
  ctx.fillStyle = hg;
  ctx.beginPath(); ctx.moveTo(-16, -8); ctx.lineTo(16, -8); ctx.lineTo(12, -14); ctx.lineTo(-12, -14); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(-16, -9.6, 32, 1.6);
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.moveTo(-16, -8); ctx.lineTo(16, -8); ctx.lineTo(12, -14); ctx.lineTo(-12, -14); ctx.closePath(); ctx.stroke();
  ctx.restore();
  // turret stays upright on its pivot (0, -13) = the launch point, so the barrel shows the true angle θ
  ctx.strokeStyle = dead ? '#2a2826' : '#3a3a3a'; ctx.lineWidth = 0.9;
  ctx.beginPath(); ctx.moveTo(-4, -18); ctx.quadraticCurveTo(-4 + sway * 2, -24, -4 + sway * 5, -29); ctx.stroke();
  ctx.fillStyle = dead ? '#555' : '#e74c3c'; ctx.beginPath(); ctx.arc(-4 + sway * 5, -29, 1.1, 0, Math.PI * 2); ctx.fill();
  const a = (theta * Math.PI) / 180, len = 18 - recoil * 6;
  ctx.strokeStyle = dead ? '#2a2826' : '#2b2b2b'; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(Math.cos(a) * len, -13 - Math.sin(a) * len); ctx.stroke();
  ctx.lineWidth = 6.2; ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(Math.cos(a) * (len - 3), -13 - Math.sin(a) * (len - 3)); ctx.lineTo(Math.cos(a) * len, -13 - Math.sin(a) * len); ctx.stroke();
  const tg = ctx.createRadialGradient(-2.5, -16.5, 1, 0, -13, 8);
  tg.addColorStop(0, dead ? '#55524e' : shade(body, 0.35)); tg.addColorStop(1, body);
  ctx.fillStyle = tg; ctx.beginPath(); ctx.arc(0, -12, 7, Math.PI, 0); ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(1.5, -18, 3.5, 1.4); // hatch
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.1;
  ctx.beginPath(); ctx.arc(0, -12, 7, Math.PI, 0); ctx.stroke();
  if (dead) {
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-6, -14); ctx.lineTo(-3, -10); ctx.lineTo(-5, -8); ctx.moveTo(5, -13); ctx.lineTo(8, -10); ctx.stroke();
  }
  if (flash > 0) {
    ctx.globalAlpha = flash; ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(0, -9, 18, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// lighten (+) / darken (−) a #rrggbb colour
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
