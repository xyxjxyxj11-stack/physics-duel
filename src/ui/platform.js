// One code path for WeChat mini-game (landscape) and browser preview.
/* global wx */

export function setupPlatform() {
  const isWx = typeof wx !== 'undefined' && typeof wx.createCanvas === 'function';
  const handlers = { down: null, move: null, up: null, hide: null, show: null, key: null };
  let canvas, W, H, dpr;
  // safe insets: notch side in landscape, home indicator, and the WeChat capsule (top-right)
  const safe = { l: 0, r: 0, t: 0, b: 0 };
  let capsule = null;

  if (isWx) {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    canvas = wx.createCanvas();
    W = info.windowWidth; H = info.windowHeight; dpr = info.pixelRatio || 2;
    canvas.width = W * dpr; canvas.height = H * dpr;
    if (info.safeArea) {
      safe.l = info.safeArea.left || 0;
      safe.r = Math.max(0, W - info.safeArea.right);
      safe.t = info.safeArea.top || 0;
      safe.b = Math.max(0, H - info.safeArea.bottom);
    }
    try {
      const m = wx.getMenuButtonBoundingClientRect();
      if (m && m.width) capsule = { x: m.left, y: m.top, w: m.width, h: m.height };
    } catch (e) { /* optional */ }
    const pt = (e) => { const t = e.changedTouches[0]; return [t.clientX, t.clientY]; };
    wx.onTouchStart(e => handlers.down && handlers.down(...pt(e)));
    wx.onTouchMove(e => handlers.move && handlers.move(...pt(e)));
    wx.onTouchEnd(e => handlers.up && handlers.up(...pt(e)));
    if (wx.onTouchCancel) wx.onTouchCancel(e => handlers.up && handlers.up(...pt(e))); // e.g. a system gesture took over
    try { wx.onHide(() => handlers.hide && handlers.hide()); wx.onShow(() => handlers.show && handlers.show()); } catch (e) { /* optional */ }
    try {
      wx.showShareMenu({ withShareTicket: true });
      wx.onShareAppMessage(() => ({ title: '来一局物理对决：抛体决斗 / 函数炮台！' }));
    } catch (e) { /* optional */ }
  } else {
    canvas = document.getElementById('game');
    const vw = window.innerWidth, vh = window.innerHeight;
    // The game is landscape-only. A phone held upright gets the canvas rotated 90° clockwise,
    // so players just turn the phone sideways (works even with orientation lock on).
    const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const rotated = touch && vh > vw;
    W = rotated ? vh : vw; H = rotated ? vw : vh; dpr = window.devicePixelRatio || 1;
    if (!rotated && H > W * 0.62) H = Math.max(320, Math.round(W * 0.5)); // tall desktop window: letterbox a landscape strip
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    if (!rotated && H < vh) canvas.style.marginTop = Math.round((vh - H) / 2) + 'px';
    if (rotated) {
      canvas.style.position = 'absolute'; canvas.style.left = vw + 'px'; canvas.style.top = '0px';
      canvas.style.transformOrigin = '0 0'; canvas.style.transform = 'rotate(90deg)';
    }
    canvas.width = W * dpr; canvas.height = H * dpr;
    capsule = { x: W - 95, y: 8, w: 87, h: 32 }; // simulate the WeChat capsule so layouts avoid it
    // map viewport coordinates back into game (landscape) coordinates
    const pt = (e) => (rotated ? [e.clientY, vw - e.clientX] : (() => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; })());
    canvas.addEventListener('pointerdown', e => {
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ } // keep getting move/up outside the canvas
      if (handlers.down) handlers.down(...pt(e));
    });
    canvas.addEventListener('pointermove', e => handlers.move && handlers.move(...pt(e)));
    canvas.addEventListener('pointerup', e => handlers.up && handlers.up(...pt(e)));
    canvas.addEventListener('pointercancel', e => handlers.up && handlers.up(...pt(e))); // never leave a held button stuck
    // desktop keyboard (arrows / WASD / space …); the app decides what each key does
    const keyEv = (down) => (e) => {
      if (!handlers.key) return;
      if (handlers.key(e.key, down, e.repeat)) e.preventDefault();
    };
    window.addEventListener('keydown', keyEv(true));
    window.addEventListener('keyup', keyEv(false));
    window.addEventListener('blur', () => handlers.key && handlers.key('*blur*', false, false));
    document.addEventListener('visibilitychange', () => {
      const h = document.hidden ? handlers.hide : handlers.show;
      if (h) h();
    });
    // preview only: re-layout when the window is resized
    let rt = null;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => window.location.reload(), 300); });
  }

  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);

  const storage = {
    get(key) {
      try {
        const v = isWx ? wx.getStorageSync(key) : window.localStorage.getItem(key);
        return v ? JSON.parse(v) : null;
      } catch (e) { return null; }
    },
    set(key, val) {
      const s = JSON.stringify(val);
      try { if (isWx) wx.setStorageSync(key, s); else window.localStorage.setItem(key, s); } catch (e) { /* ignore */ }
    },
  };

  const touch = isWx || (typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  return {
    isWx, touch, ctx, W, H, safe, capsule, storage, handlers,
    raf: (fn) => (typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame(fn) : setTimeout(fn, 16)),
    share(title) { if (isWx) wx.shareAppMessage({ title }); },
    vibrate(heavy) {
      try {
        if (isWx) wx.vibrateShort({ type: heavy ? 'heavy' : 'light' });
        else if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(heavy ? 30 : 12);
      } catch (e) { /* optional */ }
    },
  };
}
