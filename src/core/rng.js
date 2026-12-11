// Seeded RNG (mulberry32). State is a single uint32 so runs can be saved and replayed.

export function makeRng(seed) {
  let s = seed >>> 0;
  const r = {
    state() { return s; },
    next() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    int(a, b) { return a + Math.floor(r.next() * (b - a + 1)); },
    pick(arr) { return arr[Math.floor(r.next() * arr.length)]; },
    chance(p) { return r.next() < p; },
    shuffle(arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(r.next() * (i + 1));
        const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
      }
      return arr;
    },
    weighted(entries) {
      // entries: [[value, weight], ...]
      let total = 0;
      for (const e of entries) total += e[1];
      let x = r.next() * total;
      for (const e of entries) { x -= e[1]; if (x < 0) return e[0]; }
      return entries[entries.length - 1][0];
    },
  };
  return r;
}

export function hashSeed(seed, salt) {
  let h = (seed >>> 0) ^ 0x9e3779b9;
  const str = String(salt);
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 0x85ebca6b);
    h ^= h >>> 13;
  }
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
