// Safe math-expression compiler for y = f(x). No eval.
// Supports + - * / ^, parentheses, implicit multiplication (2x, 3sin(x), (x+1)(x-1)),
// functions sin cos tan sqrt abs exp ln log, constants pi e. Angles in radians.

const FUNCS = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
  abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10,
};
const NAMES = ['sqrt', 'sin', 'cos', 'tan', 'abs', 'exp', 'log', 'ln', 'pi'];

export function normalize(src) {
  return String(src)
    .replace(/\s+/g, '')
    .replace(/×/g, '*').replace(/·/g, '*').replace(/÷/g, '/')
    .replace(/[−–]/g, '-').replace(/π/g, 'pi').replace(/²/g, '^2').replace(/³/g, '^3')
    .toLowerCase();
}

function tokenize(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
      if (!m) throw new Error('数字写法有误');
      out.push({ t: 'num', v: parseFloat(m[1]) });
      i += m[1].length;
    } else if (/[a-z]/.test(ch)) {
      const rest = s.slice(i);
      const name = NAMES.find(n => rest.startsWith(n));
      if (name === 'pi') { out.push({ t: 'num', v: Math.PI }); i += 2; }
      else if (name) { out.push({ t: 'fn', v: name }); i += name.length; }
      else if (ch === 'x') { out.push({ t: 'x' }); i += 1; }
      else if (ch === 'e') { out.push({ t: 'num', v: Math.E }); i += 1; }
      else throw new Error(`不认识的符号「${ch}」`);
    } else if ('+-*/^()'.includes(ch)) {
      out.push({ t: ch }); i += 1;
    } else throw new Error(`不认识的符号「${ch}」`);
  }
  // implicit multiplication
  const res = [];
  for (let k = 0; k < out.length; k++) {
    const a = res[res.length - 1], b = out[k];
    const endsValue = a && (a.t === 'num' || a.t === 'x' || a.t === ')');
    const startsValue = b.t === 'num' || b.t === 'x' || b.t === 'fn' || b.t === '(';
    if (endsValue && startsValue) res.push({ t: '*' });
    res.push(b);
  }
  return res;
}

function parse(tokens) {
  let p = 0;
  const peek = () => tokens[p];
  const eat = (t) => {
    if (!tokens[p] || tokens[p].t !== t) throw new Error(t === ')' ? '括号没有配对' : '式子不完整');
    return tokens[p++];
  };
  function expr() {
    let node = term();
    while (peek() && (peek().t === '+' || peek().t === '-')) {
      const op = tokens[p++].t, r = term(), l = node;
      node = op === '+' ? (x) => l(x) + r(x) : (x) => l(x) - r(x);
    }
    return node;
  }
  function term() {
    let node = unary();
    while (peek() && (peek().t === '*' || peek().t === '/')) {
      const op = tokens[p++].t, r = unary(), l = node;
      node = op === '*' ? (x) => l(x) * r(x) : (x) => l(x) / r(x);
    }
    return node;
  }
  function unary() {
    if (peek() && peek().t === '-') { p++; const u = unary(); return (x) => -u(x); }
    if (peek() && peek().t === '+') { p++; return unary(); }
    return power();
  }
  function power() {
    const base = atom();
    if (peek() && peek().t === '^') {
      p++;
      const ex = unary();
      return (x) => Math.pow(base(x), ex(x));
    }
    return base;
  }
  function atom() {
    const tk = peek();
    if (!tk) throw new Error('式子不完整');
    if (tk.t === 'num') { p++; const v = tk.v; return () => v; }
    if (tk.t === 'x') { p++; return (x) => x; }
    if (tk.t === 'fn') {
      p++;
      const f = FUNCS[tk.v];
      if (!peek() || peek().t !== '(') throw new Error(`${tk.v} 后面要加括号，例如 ${tk.v}(x)`);
      p++;
      const inner = expr();
      eat(')');
      return (x) => f(inner(x));
    }
    if (tk.t === '(') { p++; const inner = expr(); eat(')'); return inner; }
    throw new Error('式子不完整');
  }
  const fn = expr();
  if (p < tokens.length) throw new Error(tokens[p].t === ')' ? '括号没有配对' : '式子有多余的部分');
  return fn;
}

// Returns { ok: true, fn } or { ok: false, error }.
export function compile(src) {
  const s = normalize(src);
  if (!s) return { ok: false, error: '请输入函数' };
  if (s.length > 80) return { ok: false, error: '函数太长了' };
  try {
    const fn = parse(tokenize(s));
    return { ok: true, fn };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// Pretty display: x^2 -> x², * -> ·
export function pretty(src) {
  return String(src).replace(/\^2(?![0-9.])/g, '²').replace(/\^3(?![0-9.])/g, '³').replace(/\*/g, '·').replace(/pi/g, 'π');
}
