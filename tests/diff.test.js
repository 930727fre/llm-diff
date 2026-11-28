// Run from the repo root: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeHunks, render, looksLikeCode } = require('../diff.js');

// ---------- helpers ----------
const norm = s => s.replace(/\s+/g, ' ').trim();
function countExact(hay, needle) {
  if (needle === '') return hay === '' ? 1 : Infinity; // empty SEARCH only valid for an empty original
  let c = 0, i = hay.indexOf(needle);
  while (i !== -1) { c++; i = hay.indexOf(needle, i + 1); }
  return c;
}
// Parse the rendered text back into hunks, the way an LLM would read it.
function parse(out) {
  const re = /<<<<<<< SEARCH\n([\s\S]*?)=======\n([\s\S]*?)>>>>>>> REPLACE/g;
  const res = []; let m;
  while ((m = re.exec(out))) res.push({ old: m[1].replace(/\n$/, ''), neu: m[2].replace(/\n$/, '') });
  return res;
}
// Apply hunks to A by locating each SEARCH once in the ORIGINAL text.
function apply(A, hunks) {
  const spans = hunks.map(h => {
    assert.equal(countExact(A, h.old), 1, `SEARCH not unique/absent: ${JSON.stringify(h.old)}`);
    const s = A.indexOf(h.old);
    return { s, e: s + h.old.length, neu: h.neu };
  }).sort((x, y) => x.s - y.s);
  for (let i = 1; i < spans.length; i++) assert.ok(spans[i].s >= spans[i - 1].e, 'hunks overlap');
  let out = '', pos = 0;
  for (const sp of spans) { out += A.slice(pos, sp.s) + sp.neu; pos = sp.e; }
  return out + A.slice(pos);
}
// Full check: raw hunks apply exactly; rendered text parses and applies too.
function check(A, B, mode) {
  const hunks = makeHunks(A, B, mode);
  if (A === B) { assert.equal(hunks.length, 0); return hunks; }
  assert.ok(hunks.length > 0, 'no hunks for different texts');
  for (const h of hunks) {
    if (A.length) assert.equal(countExact(norm(A), norm(h.old)), 1, `not unique ignoring whitespace: ${JSON.stringify(h.old)}`);
  }
  assert.equal(apply(A, hunks), B, 'raw hunks do not reproduce B');
  const parsed = parse(render(hunks, 'header'));
  assert.equal(parsed.length, hunks.length, 'rendered block count mismatch');
  // Known limitation: the text format can't express a trailing-newline change at end of file.
  const eof = x => x.replace(/\n$/, '');
  assert.equal(eof(apply(A, parsed)), eof(B), 'rendered output does not reproduce B');
  return hunks;
}

// seeded RNG
function rng(seed) { let s = seed % 2147483647 || 1; return () => (s = s * 16807 % 2147483647) / 2147483647; }

// ---------- fixtures ----------
const LETTER = fs.readFileSync(path.join(__dirname, 'fixtures', 'letter_original.txt'), 'utf8');
const LETTER_B = LETTER.replace('王老師您好，\n\n我想', '王老師您好，我是小明\n\n想')
  .replace('（目前都在不同系所）', '（資工、電機）').replace('學生 ○○○ 敬上', 'Best regards, 小明');
const UART_A = fs.readFileSync(path.join(__dirname, 'fixtures', 'uart_tx_original.v'), 'utf8');
const UART_B = fs.readFileSync(path.join(__dirname, 'fixtures', 'uart_tx_modified.v'), 'utf8');

// ---------- examples ----------
test('letter example: 4 sentence-level hunks', () => {
  const h = check(LETTER, LETTER_B, 'text');
  assert.equal(h.length, 4);
  assert.deepEqual(h[3], { old: '學生 ○○○ 敬上', neu: 'Best regards, 小明' });
});

test('verilog example: 3 line-level hunks, whole lines only', () => {
  const h = check(UART_A, UART_B, 'line');
  assert.equal(h.length, 3);
  for (const x of h) {
    const s = UART_A.indexOf(x.old);
    assert.ok(s === 0 || UART_A[s - 1] === '\n', 'hunk does not start at a line start');
  }
});

test('verilog: deleted line that differs from another only by indentation gets context', () => {
  const h = check(UART_A, UART_B, 'line');
  const del = h.find(x => x.old.includes("o_tx_done   <= 1'b1;"));
  assert.ok(del.old.split('\n').length >= 2, 'deleted line should carry a context line');
});

test('auto detection', () => {
  assert.equal(looksLikeCode(UART_A), true);
  assert.equal(looksLikeCode(LETTER), false);
  assert.equal(looksLikeCode('def f(x):\n    return x\n\nprint(f(1))\n'), true);
});

// ---------- edge cases ----------
for (const mode of ['text', 'line']) {
  test(`[${mode}] identical texts -> no hunks`, () => check(LETTER, LETTER, mode));
  test(`[${mode}] empty original`, () => check('', '全新內容\n第二行', mode));
  test(`[${mode}] delete everything`, () => check('abc\ndef\n', '', mode));
  test(`[${mode}] change at very start / very end`, () => {
    check('一二三四五六七八九十', '零二三四五六七八九十', mode);
    check('一二三四五六七八九十', '一二三四五六七八九拾', mode);
  });
  test(`[${mode}] repeated identical lines`, () => {
    const A = '謝謝老師！\n謝謝老師！\n謝謝老師！\n謝謝老師！';
    check(A, A.replace(/謝謝老師！\n謝謝老師！\n謝謝老師！$/, '謝謝老師！\n謝謝老師們！\n謝謝老師！'), mode);
  });
  test(`[${mode}] insert / delete whole lines`, () => {
    check('a = 1\nb = 2\nc = 3\n', 'a = 1\nb = 2\nx = 9\nc = 3\n', mode);
    check('a = 1\nb = 2\nc = 3\n', 'a = 1\nc = 3\n', mode);
  });
  test(`[${mode}] trailing newline added / removed`, () => {
    check('line one\nline two', 'line one\nline two\n', mode);
    check('line one\nline two\n', 'line one\nline two', mode);
  });
  test(`[${mode}] emoji and astral characters`, () => check('我今天很開心😀，天氣很好。', '我今天很開心🎉，天氣普通。', mode));
  test(`[${mode}] CRLF line endings`, () => check('a = 1\r\nb = 2\r\nc = 3\r\n', 'a = 1\r\nb = 5\r\nc = 3\r\n', mode));
  test(`[${mode}] whitespace-only change`, () => check('if (x) {\n  y();\n}\n', 'if (x) {\n    y();\n}\n', mode));
}

// ---------- randomized ----------
const SENT = ['今天天氣很好', '我們去公園散步', '老師說明天要考試', '這個演算法的時間複雜度是 O(n log n)', '比賽在三月截止', '請記得提交報告', '謝謝大家'];
const CODE = ['    x <= x + 1;', '    y <= 0;', 'end', 'begin', '  if (en) begin', '  end else begin', 'assign z = a & b;', '}', '{', '    return x;', ''];
function randText(r, n, pool, sep) { return Array.from({ length: n }, () => pool[Math.floor(r() * pool.length)]).join(sep); }
function mutate(r, s, pool) {
  const a = Array.from(s), k = 1 + Math.floor(r() * 5);
  for (let i = 0; i < k; i++) {
    const p = Math.floor(r() * (a.length + 1)), op = r();
    if (op < 0.33) a.splice(p, 0, ...Array.from(pool[Math.floor(r() * pool.length)]));
    else if (op < 0.66) a.splice(p, 1 + Math.floor(r() * 6));
    else a.splice(p, 1 + Math.floor(r() * 4), ...Array.from(pool[Math.floor(r() * pool.length)].slice(0, 3)));
  }
  return a.join('');
}

test('randomized prose (500 cases, both modes)', () => {
  const r = rng(42);
  for (let i = 0; i < 500; i++) {
    const A = randText(r, 5 + Math.floor(r() * 30), SENT, r() < 0.5 ? '，' : '。\n');
    const B = mutate(r, A, SENT);
    for (const mode of ['text', 'line']) {
      try { check(A, B, mode); } catch (e) { e.message += `\nmode=${mode}\nA=${JSON.stringify(A)}\nB=${JSON.stringify(B)}`; throw e; }
    }
  }
});

test('randomized code with many repeated lines (500 cases, both modes)', () => {
  const r = rng(7);
  for (let i = 0; i < 500; i++) {
    const A = randText(r, 10 + Math.floor(r() * 60), CODE, '\n') + '\n';
    const lines = A.split('\n');
    for (let k = 0; k < 1 + Math.floor(r() * 3); k++) {
      const p = Math.floor(r() * lines.length), op = r();
      if (op < 0.33) lines.splice(p, 0, CODE[Math.floor(r() * CODE.length)]);
      else if (op < 0.66) lines.splice(p, 1);
      else lines[p] = (lines[p] || '') + ' // changed';
    }
    const B = lines.join('\n');
    for (const mode of ['text', 'line']) {
      try { check(A, B, mode); } catch (e) { e.message += `\nmode=${mode}\nA=${JSON.stringify(A)}\nB=${JSON.stringify(B)}`; throw e; }
    }
  }
});

// ---------- size / speed ----------
test('large file: 5000 lines, 3 edits, under 1s and compact', () => {
  const lines = Array.from({ length: 5000 }, (_, i) => `    assign w${i} = a${i} ^ b${i};`);
  const A = lines.join('\n') + '\n';
  const L = [...lines]; L[10] += ' // fix'; L[2500] = '    assign w2500 = 0;'; L.splice(4000, 1);
  const B = L.join('\n') + '\n';
  const t0 = Date.now();
  const h = check(A, B, 'line');
  assert.ok(Date.now() - t0 < 1000, 'too slow');
  assert.ok(render(h, '').length < 600, 'output not compact');
});
