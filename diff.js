// diff core: Myers diff + unique-anchor SEARCH/REPLACE hunks
function myers(a, b, eq) {
  const n = a.length, m = b.length, max = n + m, off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace = [];
  for (let d = 0; d <= max; d++) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = (k === -d || (k !== d && v[off + k - 1] < v[off + k + 1])) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && eq(a[x], b[y])) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) return back(trace, a, b, n, m, off);
    }
  }
  return [];
}
function back(trace, a, b, n, m, off) {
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
const same = (p, q) => p === q;

// char-level ops [type, char], two-level: lines first, then chars inside changed blocks
function diffChars(A, B) {
  const la = splitLines(A), lb = splitLines(B);
  const lops = myers(la, lb, same);
  const out = [];
  let del = [], ins = [];
  const flush = () => {
    if (!del.length && !ins.length) return;
    const a = Array.from(del.join('')), b = Array.from(ins.join(''));
    if (a.length + b.length < 12000) out.push(...myers(a, b, same));
    else { a.forEach(c => out.push(['-', c])); b.forEach(c => out.push(['+', c])); }
    del = []; ins = [];
  };
  for (const [t, l] of lops) {
    if (t === '=') { flush(); Array.from(l).forEach(c => out.push(['=', c])); }
    else if (t === '-') del.push(l); else ins.push(l);
  }
  flush();
  return out;
}

const SEP = new Set(Array.from('，。！？、；：,.!?;:（）()「」『』"\'“”‘’ \t'));

function count(hay, needle) {
  if (!needle) return 2;
  let c = 0, i = hay.indexOf(needle);
  while (i !== -1) { c++; if (c > 1) break; i = hay.indexOf(needle, i + 1); }
  return c;
}

function makeHunks(A0, B0, mode) {
  const ops = diffChars(A0, B0);
  const A = Array.from(A0), B = Array.from(B0);
  // raw change regions
  let regs = [], ia = 0, ib = 0, cur = null, gap = '';
  for (const [t, c] of ops) {
    if (t === '=') {
      if (cur) { gap += c; }
      ia++; ib++;
      if (cur && (gap.length > 3 || c === '\n' || mode === 'line' && gap.length > 0 && false)) { regs.push(cur); cur = null; gap = ''; }
    } else {
      if (cur && gap) { /* short same-line gap: absorb */ cur.aE = ia; cur.bE = ib; }
      if (!cur) cur = { aS: ia, aE: ia, bS: ib, bE: ib };
      gap = '';
      if (t === '-') ia++; else ib++;
      cur.aE = ia; cur.bE = ib;
    }
  }
  if (cur) regs.push(cur);
  if (!regs.length) return [];

  // uniqueness ignores whitespace differences (LLMs are bad at counting spaces)
  const norm = x => x.replace(/\s+/g, ' ').trim();
  const Astr = norm(A0);
  const expand = r => {
    let l = 0, rr = 0;
    if (mode === 'line') {
      while (r.aS - l > 0 && A[r.aS - l - 1] !== '\n') l++;
      // a region that already ends on a newline is complete; otherwise run to end of line
      if (!(r.aE > r.aS && A[r.aE - 1] === '\n')) while (r.aE + rr < A.length && A[r.aE + rr] !== '\n') rr++;
    } else {
      const MIN = 3, MAX = 14;
      while (r.aS - l > 0) {
        const ch = A[r.aS - l - 1];
        if (ch === '\n') break;
        if (l >= MIN && SEP.has(ch)) break;
        l++; if (l >= MAX) break;
      }
      while (r.aE + rr < A.length) {
        const ch = A[r.aE + rr];
        if (ch === '\n') break;
        if (rr >= MIN && (ch === ' ' || ch === '\t')) break;
        rr++;
        if ((rr >= MIN && SEP.has(ch)) || rr >= MAX) break;
      }
    }
    const snip = () => A.slice(r.aS - l, r.aE + rr).join('');
    // SEARCH and REPLACE must both end with a newline or both not: the text format can't show the difference.
    const lastA = () => r.aE + rr > r.aS - l ? A[r.aE + rr - 1] : '';
    const lastB = () => r.bE + rr > r.bS - l ? B[r.bE + rr - 1] : '';
    const fixEnd = () => {
      if ((lastA() === '\n') === (lastB() === '\n') || r.aE + rr >= A.length) return;
      while ((lastA() === '\n') !== (lastB() === '\n') && r.aE + rr < A.length) rr++;
      while (r.aE + rr < A.length && A[r.aE + rr] !== '\n') rr++;
    };
    fixEnd();
    const core = () => snip().replace(/\s/g, '').length;
    let guard = 0;
    while ((count(Astr, norm(snip())) !== 1 || (mode === 'line' && core() < 6)) && (r.aS - l > 0 || r.aE + rr < A.length) && guard++ < 100000) {
      if (mode === 'line') {
        // grow by one whole line, alternating sides
        if (guard % 2 && r.aS - l > 0) { l++; while (r.aS - l > 0 && A[r.aS - l - 1] !== '\n') l++; }
        else if (r.aE + rr < A.length) { rr++; while (r.aE + rr < A.length && A[r.aE + rr] !== '\n') rr++; }
        else { l++; while (r.aS - l > 0 && A[r.aS - l - 1] !== '\n') l++; }
      } else {
        const growL = () => { l++; if (A[r.aS - l] === '\n') while (r.aS - l > 0 && A[r.aS - l - 1] !== '\n') l++; };
        const growR = () => { rr++; if (A[r.aE + rr - 1] === '\n') while (r.aE + rr < A.length && A[r.aE + rr] !== '\n') rr++; };
        if (guard % 2 && r.aS - l > 0) growL(); else if (r.aE + rr < A.length) growR(); else growL();
      }
    }
    fixEnd();
    return { ...r, xS: r.aS - l, xE: r.aE + rr, yS: r.bS - l, yE: r.bE + rr };
  };

  let ex;
  for (let pass = 0; pass < 1000; pass++) {
    ex = regs.map(expand);
    let merged = false;
    const next = [regs[0]];
    for (let i = 1; i < regs.length; i++) {
      const p = ex[i - 1], q = ex[i];
      if (q.xS < p.xE) { const last = next[next.length - 1]; last.aE = regs[i].aE; last.bE = regs[i].bE; merged = true; }
      else next.push(regs[i]);
    }
    regs = next.map(r => ({ ...r }));
    if (!merged) break;
  }
  return ex.map(e => ({ old: A.slice(e.xS, e.xE).join(''), neu: B.slice(e.yS, e.yE).join('') }));
}

function looksLikeCode(s) {
  const lines = s.split('\n').filter(l => l.trim());
  if (lines.length < 3) return false;
  const hits = lines.filter(l => /[{};]\s*$|^\s{2,}\S|^\s*(def|class|import|from|return|if|for|while|const|let|var|function|#include)\b|=>|\)\s*:\s*$/.test(l)).length;
  return hits / lines.length > 0.3;
}

// SEARCH/REPLACE blocks (git conflict-marker style)
function render(hunks, header) {
  const strip = s => s.replace(/\n$/, '');
  const parts = hunks.map(h =>
    `<<<<<<< SEARCH\n${strip(h.old)}${h.old ? '\n' : ''}=======\n${strip(h.neu)}${h.neu ? '\n' : ''}>>>>>>> REPLACE`);
  return (header ? header + '\n\n' : '') + parts.join('\n\n');
}
if (typeof module !== 'undefined') module.exports = { makeHunks, render, looksLikeCode };
