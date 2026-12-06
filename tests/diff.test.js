// Run from the repo root: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeEdits, render, parse, apply, looksLikeCode, tokens } = require('../diff.js');

// ---------- helpers ----------
const norm = s => s.replace(/\s+/g, ' ').trim();
const countNorm = (hay, needle) => { const h = norm(hay), n = norm(needle); let c = 0, i = h.indexOf(n); while (n && i !== -1) { c++; i = h.indexOf(n, i + 1); } return c; };
const eof = x => x.replace(/\n$/, '');   // a trailing-newline change at end of file isn't expressible; ignore it

// Full check: every key is unique (ignoring whitespace), and the rendered text,
// parsed back the way an LLM would read it, applies to A and gives B.
function check(A, B, mode) {
  const edits = makeEdits(A, B, mode);
  if (A === B) { assert.equal(edits.length, 0); return edits; }
  assert.ok(edits.length > 0, 'no edits for different texts');
  if (A) for (const e of edits) assert.equal(countNorm(A, e.key), 1, `key not unique ignoring whitespace: ${JSON.stringify(e.key)}`);
  const out = render(edits, 'header');
  const parsed = parse(out);
  assert.equal(parsed.length, edits.length, 'rendered block count mismatch');
  const got = apply(A, parsed);
  assert.notEqual(got, null, 'rendered edits do not apply');
  assert.equal(eof(got), eof(B), 'rendered output does not reproduce B');
  return edits;
}
const kinds = es => es.map(e => e.kind === 'insert' ? `insert-${e.pos}` : e.kind);

// seeded RNG
function rng(seed) { let s = seed % 2147483647 || 1; return () => (s = s * 16807 % 2147483647) / 2147483647; }

// ---------- fixtures ----------
const LETTER = fs.readFileSync(path.join(__dirname, 'fixtures', 'letter_original.txt'), 'utf8');
const LETTER_B = LETTER.replace('王老師您好，\n\n我想', '王老師您好，我是小明\n\n想')
  .replace('（目前都在不同系所）', '（資工、電機）').replace('學生 ○○○ 敬上', 'Best regards, 小明');
const UART_A = fs.readFileSync(path.join(__dirname, 'fixtures', 'uart_tx_original.v'), 'utf8');
const UART_B = fs.readFileSync(path.join(__dirname, 'fixtures', 'uart_tx_modified.v'), 'utf8');

// ---------- examples ----------
test('letter example: insert + 3 modifies, keys without needless context', () => {
  const e = check(LETTER, LETTER_B, 'text');
  assert.deepEqual(kinds(e), ['insert-after', 'modify', 'modify', 'modify']);
  assert.ok(e[0].key.endsWith('老師您好，') && e[0].text === '我是小明');
  assert.equal(e[2].key, '目前都在不同系所');
  assert.equal(e[3].key, '學生 ○○○ 敬上');
});

test('verilog example: whole-line edits, one line insert', () => {
  const e = check(UART_A, UART_B, 'line');
  assert.equal(e.length, 3);
  assert.equal(e.filter(x => x.kind === 'insert' && x.lines).length, 1);
  for (const x of e) {
    const s = UART_A.indexOf(x.key);
    assert.ok(s === 0 || UART_A[s - 1] === '\n', 'key does not start at a line start');
  }
});

test('verilog: deleted line that differs from another only by indentation gets context', () => {
  const e = check(UART_A, UART_B, 'line');
  const del = e.find(x => x.key.includes("o_tx_done   <= 1'b1;"));
  assert.equal(del.kind, 'modify');
  assert.ok(del.key.split('\n').length >= 2, 'deleted line should carry a context line');
});

test('savings: both examples well under the full text', () => {
  assert.ok(tokens(render(makeEdits(LETTER, LETTER_B, 'text'), '')) < tokens(LETTER_B) * 0.5);
  assert.ok(tokens(render(makeEdits(UART_A, UART_B, 'line'), '')) < tokens(UART_B) * 0.2);
});

// ---------- each edit type ----------
const PROSE = '第一段說明這個工具的用途。\n第二段講怎麼使用它，步驟很簡單。\n第三段是一些補充的注意事項。\n';
test('text: DELETE when the deleted text is itself unique', () => {
  const e = check(PROSE, PROSE.replace('，步驟很簡單', ''), 'text');
  assert.deepEqual(kinds(e), ['delete']);
});
test('text: INSERT BEFORE when there is nothing on the left', () => {
  const e = check(PROSE, '前言：' + PROSE, 'text');
  assert.deepEqual(kinds(e), ['insert-before']);
});
const PAGE = 'Organizers\nAlice Chen and Bob Lin, Example University.\nSponsors\nSome Foundation: compute resources for teams.\nACME Corp\n';
test('text: whole-line delete uses DELETE LINES (regression)', () => {
  const e = check(PAGE, PAGE.replace('Alice Chen and Bob Lin, Example University.\n', '').replace('Some Foundation: compute resources for teams.\n', ''), 'text');
  assert.deepEqual(kinds(e), ['delete', 'delete']);
  assert.ok(e.every(x => x.lines));
});
test('text: whole-line insert uses INSERT LINES', () => {
  const e = check(PAGE, PAGE.replace('Sponsors\n', 'Sponsors\nNew Sponsor Inc.: travel grants.\n'), 'text');
  assert.equal(e.length, 1);
  assert.equal(e[0].kind, 'insert');
  assert.equal(e[0].lines, true);
});
const CODE_A = 'function add(a, b) {\n  return a + b;\n}\n\nfunction mul(a, b) {\n  return a * b;\n}\n';
test('line: INSERT LINES', () => {
  const e = check(CODE_A, CODE_A.replace('  return a * b;', '  console.log("mul");\n  return a * b;'), 'line');
  assert.equal(e.length, 1);
  assert.equal(e[0].kind, 'insert');
  assert.equal(e[0].lines, true);
});
test('line: DELETE LINES when the line is unique', () => {
  const A = CODE_A.replace('  return a * b;', '  console.log("debug mul");\n  return a * b;');
  const e = check(A, CODE_A, 'line');
  assert.deepEqual(kinds(e), ['delete']);
  assert.equal(e[0].lines, true);
});
test('modify falls back to context when the changed text repeats', () => {
  const A = 'x = 1\ny = 1\nz = 1\n';
  const e = check(A, 'x = 1\ny = 2\nz = 1\n', 'line');
  assert.ok(e[0].key.includes('\n'), 'should carry a neighbouring line');
});

test('auto detection', () => {
  assert.equal(looksLikeCode(UART_A), true);
  assert.equal(looksLikeCode(LETTER), false);
  assert.equal(looksLikeCode('def f(x):\n    return x\n\nprint(f(1))\n'), true);
});

// ---------- edge cases ----------
for (const mode of ['text', 'line']) {
  test(`[${mode}] identical texts -> no edits`, () => check(LETTER, LETTER, mode));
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
  const e = check(A, B, 'line');
  assert.ok(Date.now() - t0 < 1000, 'too slow');
  assert.ok(render(e, '').length < 600, 'output not compact');
});
