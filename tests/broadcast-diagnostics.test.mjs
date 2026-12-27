import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT, VIEW, diagnose, run } from './util.mjs';

// Simulate an editor which accepts a suggested broadcast only after checking
// both the selected text and the user's intent. WL ranges are 1-based, end exclusive.
function accept(text, d) {
  assert.equal(d.code, 'E0217');
  const at = (line, col) => text.split('\n').slice(0, line - 1).reduce((n, s) => n + s.length + 1, col - 1);
  const begin = at(d.line, d.col), end = at(d.endLine, d.endCol);
  assert.equal(text.slice(begin, end), d.suggestion.original);
  return text.slice(0, begin) + d.suggestion.replacement + text.slice(end);
}

test('wl check --json rejects the Tideglass expression, then one explicit edit compiles and executes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'wl-broadcast-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'main.wl');
  const source = `fn shade(c:vec3,belt:f32,mist:f32)->vec3 {
  return c+belt*mist*0.16
}
state result:vec3=vec3(0.0)
on tick(_dt){result=shade(vec3(1.0,2.0,3.0),5.0,5.0)}
`;
  const check = code => {
    writeFileSync(file, code + VIEW);
    const r = spawnSync(process.execPath, [join(ROOT, 'wl.mjs'), 'check', 'main.wl', '--json'], { cwd: dir, encoding: 'utf8' });
    assert.equal(readFileSync(file, 'utf8'), code + VIEW);
    return [r.status, JSON.parse(r.stdout)];
  };
  const [status, reports] = check(source);
  assert.equal(status, 1);
  assert.equal(reports.length, 1);
  const [d] = reports;
  assert.equal(d.file, 'main.wl');
  assert.deepEqual([d.line, d.col, d.endLine, d.endCol], [2, 12, 2, 26]);
  assert.match(d.help, /vec3\(belt\*mist\*0\.16\)/);
  const repaired = accept(source, d);
  assert.equal(repaired, source.replace('belt*mist*0.16', 'vec3(belt*mist*0.16)'));
  assert.deepEqual(check(repaired), [0, []]);
  assert.deepEqual(run(repaired).state('main.result'), [5, 6, 7]);
});

test('broadcast preserves subtraction order, grouping, line breaks and comments', () => {
  const cases = [
    ['vec2', '((s + 1.0))*s', '-', 'v'],
    ['vec3', 'v', '-', '-(s + 1.0)'],
    ['vec4', '(v + v).x', '+', 'v'],
    ['vec3', 'v', '+', '(s * // keep ) here\r\n    (s + 1.0))'],
    ['vec2', 's * (s + 1.0)', '+', 'v'],
    ['vec4', 'v', '-', '((s))']
  ];
  for (const [type, left, op, right] of cases) {
    const body = left + ' ' + op + ' ' + right;
    const source = `fn f(v:${type},s:f32)->${type}{return ${body}}` + VIEW;
    const [d] = diagnose(source);
    const scalar = left === 'v' ? right : left;
    assert.deepEqual(d.suggestion, { original: scalar, replacement: type + '(' + scalar + ')' });
    const repaired = accept(source, d);
    assert.equal(repaired, source.replace(body, body.replace(scalar, d.suggestion.replacement)));
    assert.deepEqual(diagnose(repaired), []);
  }
  const source = 'state v:vec2=vec2(1.0,4.0)\non tick(_dt){v=3.0-v}';
  const fixed = accept(source, diagnose(source + VIEW)[0]);
  assert.deepEqual(run(fixed).state('main.v'), [2, -1]);
  const tight = 'fn f(v:vec2,s:f32)->vec2{return(s)-v}' + VIEW;
  const spaced = accept(tight, diagnose(tight)[0]);
  assert.equal(spaced, tight.replace('return(s)', 'return vec2((s))'));
  assert.deepEqual(diagnose(spaced), []);
});

test('only wrap an expression, never a compound assignment target', () => {
  const source = 'state v:vec2=vec2(5.0,3.0)\non tick(_dt){v-=(1.0+2.0)}';
  const fixed = accept(source, diagnose(source + VIEW)[0]);
  assert.equal(fixed, source.replace('(1.0+2.0)', 'vec2((1.0+2.0))'));
  assert.deepEqual(run(fixed).state('main.v'), [2, 0]);
  const [error] = diagnose('state s:f32=1.0\non tick(_dt){s+=vec2(1.0)}' + VIEW);
  assert.equal(error.code, 'E0217');
  assert.equal(error.suggestion, undefined);
});

test('unrelated errors receive no broadcast edit and valid scaling is unchanged', () => {
  for (const expr of ['v + 1', 'v + vec2(1.0)', 'v == 1.0', 'v % 2.0', '2.0 / v', '1 + 1.0', 'v + true']) {
    const [error] = diagnose(`fn f(v:vec3){let _x=${expr}}` + VIEW);
    assert.equal(error.code, 'E0217', expr);
    assert.equal(error.suggestion, undefined, expr);
    assert.doesNotMatch(error.help ?? '', /vec3\(/, expr);
  }
  assert.deepEqual(diagnose('fn f(v:vec3)->vec3{return 2.0*v+v/2.0-vec3(1.0)}' + VIEW), []);
});
