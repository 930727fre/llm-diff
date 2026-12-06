// diff core: Myers diff -> typed edits (MODIFY / DELETE / INSERT) with just enough context.
// Every candidate edit is rendered, parsed back and applied before it is accepted,
// so the text you paste can always be applied mechanically to get your version back.

// ---------- Myers diff ----------
function myers(a, b) {
  const n = a.length, m = b.length, max = n + m, off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) return backtrack(trace, a, b, n, m, off);
    }
  }
  return [];
}
function backtrack(trace, a, b, n, m, off) {
  let x = n, y = m; const ops = [];
  for (let d = trace.length - 1; d >= 0; d--) {
    const v = trace[d], k = x - y;
    const pk = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? k + 1 : k - 1;
    const px = v[off + pk], py = px - pk;
    while (x > px && y > py) { ops.push(['=', a[x - 1]]); x--; y--; }
    if (d > 0) { if (x === px) ops.push(['+', b[y - 1]]); else ops.push(['-', a[x - 1]]); }
    x = px; y = py;
  }
  return ops.reverse();
}
const splitLines = s => s.match(/[^\n]*\n|[^\n]+/g) || [];
const cps = s => Array.from(s);

// ---------- change regions (code-point offsets) ----------
function regionsOf(A, B, mode) {
  const regs = [];
  if (mode === 'line') {
    let ia = 0, ib = 0, cur = null;
    for (const [t, l] of myers(splitLines(A), splitLines(B))) {
      const n = cps(l).length;
      if (t === '=') { if (cur) { regs.push(cur); cur = null; } ia += n; ib += n; continue; }
      if (!cur) cur = { aS: ia, aE: ia, bS: ib, bE: ib };
      if (t === '-') { ia += n; cur.aE = ia; } else { ib += n; cur.bE = ib; }
    }
    if (cur) regs.push(cur);
    return regs;
  }
  // text: lines first, then characters inside changed line blocks
  const ops = [];
  let del = [], ins = [];
  const flush = () => {
    if (!del.length && !ins.length) return;
    const a = cps(del.join('')), b = cps(ins.join(''));
    if (a.length + b.length < 12000) ops.push(...myers(a, b));
    else { a.forEach(c => ops.push(['-', c])); b.forEach(c => ops.push(['+', c])); }
    del = []; ins = [];
  };
  for (const [t, l] of myers(splitLines(A), splitLines(B))) {
    if (t === '=') { flush(); cps(l).forEach(c => ops.push(['=', c])); }
    else if (t === '-') del.push(l); else ins.push(l);
  }
  flush();
  // merge changes separated by <= 3 equal characters on the same line
  let ia = 0, ib = 0, cur = null, gap = 0;
  for (const [t, c] of ops) {
    if (t === '=') {
      ia++; ib++;
      if (cur) { gap++; if (gap > 3 || c === '\n') { regs.push(cur); cur = null; } }
      continue;
    }
    if (!cur) cur = { aS: ia, aE: ia, bS: ib, bE: ib };
    gap = 0;
    if (t === '-') ia++; else ib++;
    cur.aE = ia; cur.bE = ib;
  }
  if (cur) regs.push(cur);
  return regs;
}

// ---------- render / parse / apply ----------
const HEAD = { modify: 'SEARCH', delete: 'DELETE', after: 'INSERT AFTER', before: 'INSERT BEFORE' };
const body = s => s.replace(/\n$/, '') + (s ? '\n' : '');

function renderOne(e) {
  const tag = (e.kind === 'insert' ? HEAD[e.pos] : HEAD[e.kind]).replace(/^(INSERT|DELETE)/, e.lines ? '$1 LINES' : '$1');
  if (e.kind === 'modify') return `<<<<<<< SEARCH\n${body(e.key)}=======\n${body(e.text)}>>>>>>> REPLACE`;
  if (e.kind === 'delete') return `<<<<<<< ${tag}\n${body(e.key)}>>>>>>> END`;
  return `<<<<<<< ${tag}\n${body(e.key)}=======\n${body(e.text)}>>>>>>> END`;
}
function render(edits, header) {
  return (header ? header + '\n\n' : '') + edits.map(renderOne).join('\n\n');
}
function parse(out) {
  const re = /<<<<<<< (SEARCH|DELETE(?: LINES)?|INSERT(?: LINES)? (?:AFTER|BEFORE))\n([\s\S]*?)(?:=======\n([\s\S]*?))?>>>>>>> (?:REPLACE|END)/g;
  const res = []; let m;
  const strip = s => (s || '').replace(/\n$/, '');
  while ((m = re.exec(out))) {
    const tag = m[1], lines = / LINES/.test(tag);
    if (tag === 'SEARCH') res.push({ kind: 'modify', key: strip(m[2]), text: strip(m[3]) });
    else if (tag.startsWith('DELETE')) res.push({ kind: 'delete', lines, key: strip(m[2]) });
    else res.push({ kind: 'insert', lines, pos: /AFTER/.test(tag) ? 'after' : 'before', key: strip(m[2]), text: strip(m[3]) });
  }
  return res;
}
// Apply edits to A. Each key must occur exactly once in A. Returns null if anything doesn't fit.
function apply(A, edits) {
  if (A === '' && edits.length === 1 && edits[0].key === '') return edits[0].text;
  const sp = [];
  for (const e of edits) {
    const p = A.indexOf(e.key);
    if (!e.key || p < 0 || A.indexOf(e.key, p + 1) >= 0) return null;
    const q = p + e.key.length;
    if (e.kind === 'modify') sp.push([p, q, e.text]);
    else if (e.kind === 'delete') {
      if (!e.lines) sp.push([p, q, '']);
      else if (A[q] === '\n') sp.push([p, q + 1, '']);
      else if (p > 0 && A[p - 1] === '\n') sp.push([p - 1, q, '']);   // last line of the file
      else sp.push([p, q, '']);
    } else if (e.pos === 'after') sp.push([q, q, e.lines ? '\n' + e.text : e.text]);
    else sp.push([p, p, e.lines ? e.text + '\n' : e.text]);
  }
  sp.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let out = '', pos = 0;
  for (const [s, t, r] of sp) { if (s < pos) return null; out += A.slice(pos, s) + r; pos = t; }
  return out + A.slice(pos);
}

// ---------- building edits ----------
const norm = s => s.replace(/\s+/g, ' ').trim();
const CJK = /[⺀-鿿豈-﫿＀-￯　-〿]/;
const weight = s => { let w = 0; for (const c of s) if (!/\s/.test(c)) w += CJK.test(c) ? 2 : 1; return w; };
const isWord = c => !!c && /[A-Za-z0-9_]/.test(c);
// rough token estimate: CJK ~1 token/char, everything else ~4 chars/token
function tokens(s) { let c = 0, o = 0; for (const ch of s) CJK.test(ch) ? c++ : o++; return Math.round(c + o / 4); }

function makeEdits(A0, B0, mode) {
  if (A0 === B0) return [];
  if (!A0) return [{ kind: 'modify', key: '', text: B0 }];   // empty original: the new text is everything
  const A = cps(A0), B = cps(B0), NA = norm(A0);
  const MIN = mode === 'line' ? 6 : 10;     // min weight of a key: ~5 CJK chars or ~10 other chars
  const strA = (s, e) => A.slice(s, e).join('');
  const strB = (s, e) => B.slice(s, e).join('');
  const unique = k => { const n = norm(k); if (!n) return false; const i = NA.indexOf(n); return i >= 0 && NA.indexOf(n, i + 1) < 0; };
  const goodKey = k => unique(k) && weight(k) >= Math.min(MIN, weight(NA));
  const n = A.length;

  // one step of context growth; null when there is nothing left
  const lineStart = p => { while (p > 0 && A[p - 1] !== '\n') p--; return p; };
  const lineEnd = p => { while (p < n && A[p] !== '\n') p++; return p; };
  const stepL = (s, cross) => {
    if (s <= 0) return null;
    if (mode === 'line') return A[s - 1] === '\n' ? lineStart(s - 1) : lineStart(s);
    if (A[s - 1] === '\n') return cross ? lineStart(s - 1) : null;
    let t = s - 1;
    while (t > 0 && isWord(A[t]) && isWord(A[t - 1])) t--;
    return t;
  };
  const stepR = (e, cross) => {
    if (e >= n) return null;
    if (mode === 'line') return A[e] === '\n' ? lineEnd(e + 1) : lineEnd(e);
    if (A[e] === '\n') return cross ? lineEnd(e + 1) : null;
    let t = e + 1;
    while (t < n && isWord(A[t - 1]) && isWord(A[t])) t++;
    return t;
  };

  function candidates(r) {
    const want = strA(0, r.aS) + strB(r.bS, r.bE) + strA(r.aE, n);
    const ok = e => { const got = apply(A0, parse(renderOne(e))); return got === want; };
    const out = [];
    const coreOld = strA(r.aS, r.aE), coreNew = strB(r.bS, r.bE);
    const lines = mode === 'line';
    // whole-line changes can also use the LINES forms in text mode
    const atLineStart = r.aS === 0 || A[r.aS - 1] === '\n';
    const lineOpts = lines ? [true] : (atLineStart && (coreOld || coreNew).endsWith('\n') ? [false, true] : [false]);

    for (const L of lineOpts) {
      // DELETE: the deleted text itself is the key
      if (!coreNew && coreOld) {
        const key = L ? coreOld.replace(/\n$/, '') : coreOld;
        const e = { kind: 'delete', lines: L, key, s: r.aS, t: r.aE };
        if (goodKey(key) && ok(e)) out.push(e);
      }
      // INSERT AFTER / BEFORE: grow an anchor on one side only
      if (!coreOld && coreNew && (!L || atLineStart)) {
        const text = L ? coreNew.replace(/\n$/, '') : coreNew;
        // after: anchor ends at the insertion point (LINES: excludes the newline before it)
        const end = L ? r.aS - 1 : r.aS;
        for (let s = end, cross = false, k = 0; end > 0 && s !== null && k < 100000; k++) {
          const ns = stepL(s, cross);
          if (ns === null) { if (cross) break; cross = true; continue; }
          s = ns;
          const e = { kind: 'insert', lines: L, pos: 'after', key: strA(s, end), text, s, t: r.aS };
          if (goodKey(e.key)) { if (ok(e)) out.push(e); break; }
        }
        // before: anchor starts at the insertion point
        for (let t = r.aS, cross = false, k = 0; r.aS < n && t !== null && k < 100000; k++) {
          const nt = stepR(t, cross);
          if (nt === null) { if (cross) break; cross = true; continue; }
          t = nt;
          const e = { kind: 'insert', lines: L, pos: 'before', key: strA(r.aS, t), text, s: r.aS, t };
          if (goodKey(e.key)) { if (ok(e)) out.push(e); break; }
        }
      }
    }
    // MODIFY: grow context on both sides until the key is unique, long enough and round-trips
    {
      let s = r.aS, t = r.aE, turn = 0, cross = false;
      if (lines) { s = lineStart(s); if (t > s && A[t - 1] === '\n') t--; else t = lineEnd(t); }
      for (let k = 0; k < 200000; k++) {
        const e = { kind: 'modify', key: strA(s, t), text: strB(r.bS - (r.aS - s), r.bE + (t - r.aE)), s, t };
        if (e.key && goodKey(e.key) && ok(e)) { out.push(e); break; }
        const tryL = () => { const v = stepL(s, cross); if (v === null) return false; s = v; return true; };
        const tryR = () => { const v = stepR(t, cross); if (v === null) return false; t = v; return true; };
        const moved = turn++ % 2 ? (tryL() || tryR()) : (tryR() || tryL());
        if (!moved) { if (cross) { if (s === 0 && t === n) break; } cross = true; }
        if (s === 0 && t === n) {
          const whole = { kind: 'modify', key: A0, text: B0, s: 0, t: n };
          if (A0) out.push(whole);
          break;
        }
      }
    }
    return out;
  }

  let regs = regionsOf(A0, B0, mode);
  let chosen;
  for (let pass = 0; pass < 1000; pass++) {
    chosen = regs.map(r => {
      const c = candidates(r);
      c.sort((x, y) => tokens(renderOne(x)) - tokens(renderOne(y)));
      return c[0] || { kind: 'modify', key: A0, text: B0, s: 0, t: n };
    });
    let merged = false;
    const next = [{ ...regs[0] }];
    for (let i = 1; i < regs.length; i++) {
      const p = chosen[i - 1], q = chosen[i];
      if (q.s < p.t || (q.s === p.t && (p.kind === 'insert' || q.kind === 'insert'))) {
        const last = next[next.length - 1]; last.aE = regs[i].aE; last.bE = regs[i].bE; merged = true;
      } else next.push({ ...regs[i] });
    }
    regs = next;
    if (!merged) break;
  }
  return chosen.map(({ kind, lines, pos, key, text }) => ({ kind, lines, pos, key, text }));
}

function looksLikeCode(s) {
  const lines = s.split('\n').filter(l => l.trim());
  if (lines.length < 3) return false;
  const hits = lines.filter(l => /[{};]\s*$|^\s{2,}\S|^\s*(def|class|import|from|return|if|for|while|const|let|var|function|#include)\b|=>|\)\s*:\s*$/.test(l)).length;
  return hits / lines.length > 0.3;
}

if (typeof module !== 'undefined') module.exports = { makeEdits, render, parse, apply, looksLikeCode, tokens };
