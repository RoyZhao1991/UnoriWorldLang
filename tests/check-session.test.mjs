import test from 'node:test';
import assert from 'node:assert/strict';
import { checkOnly, createCheckSession } from '../src/compile.mjs';
import { mem, overlay, VIEW } from './util.mjs';
import { pngFixture } from './png-fixture.mjs';

// Each edit is checked independently too, including file order, spans and
// diagnostic notes. The same readFile serves both views of the current text.
function session(files, options = {}) {
  const opts = { readFile: overlay(files), ...options };
  const run = createCheckSession(mem, opts);
  return () => {
    const d = run(), fresh = checkOnly(mem, opts);
    assert.deepEqual(d.json(), fresh.json());
    assert.deepEqual(d.files, fresh.files);
    assert.deepEqual(d.list, fresh.list);
    return d;
  };
}

test('a changed export invalidates semantics in an unchanged caller', () => {
  const files = {
    'main.wl': 'use a from "./value.wl"\nstate gain:f32=0.0\non tick(_dt){gain=a.get()}' + VIEW,
    'value.wl': 'pub fn get()->f32{return 1.0}'
  };
  const run = session(files), first = run();
  assert.deepEqual(first.json(), []);
  assert.deepEqual(first.incremental.reused, []);
  const same = run();
  assert.deepEqual(same.incremental.lexed, []);
  assert.deepEqual(same.incremental.reused, first.incremental.lexed);
  files['value.wl'] = 'pub fn get()->bool{return true}';
  const bad = run();
  assert.deepEqual(bad.incremental.lexed, ['mem/value.wl']);
  assert.ok(bad.incremental.reused.includes('mem/main.wl'));
  assert.ok(bad.json().some(d => d.code === 'E0203' && d.file === 'mem/main.wl' && d.line === 3));
  files['value.wl'] = 'pub fn get()->f32{return 2.0}';
  assert.deepEqual(run().json(), []);
});

test('dependency edits rebase cached file indices and discard detached modules', () => {
  const base = 'use a from "./value.wl"' + VIEW;
  const files = { 'main.wl': base, 'value.wl': 'pub fn get()->f32{return missing}' };
  const run = session(files), first = run(), saved = first.json();
  assert.ok(saved.some(d => d.file === 'mem/value.wl' && d.code === 'E0206'));
  files['main.wl'] = 'use extra from "./extra.wl"\n' + base;
  assert.ok(run().errors.some(d => d.code === 'E0200'));
  files['extra.wl'] = 'pub const N:i32=1';
  const added = run();
  assert.deepEqual(added.incremental.lexed, ['mem/extra.wl']);
  assert.ok(added.incremental.reused.includes('mem/value.wl'));
  assert.deepEqual(first.json(), saved);
  files['main.wl'] = base;
  assert.equal(run().incremental.cachedFiles, first.incremental.cachedFiles);
  files['main.wl'] = 'use extra from "./extra.wl"\n' + base;
  assert.ok(run().incremental.lexed.includes('mem/extra.wl'));
  delete files['extra.wl'];
  assert.ok(run().errors.some(d => d.code === 'E0200'));
});

test('lexical errors recur, syntax and interpolation errors are recomputed and caller mutations stay local', () => {
  const files = { 'main.wl': 'state x:i32=$' + VIEW }, run = session(files);
  for (let i = 0; i < 2; i++) {
    const d = run();
    assert.ok(d.errors.some(e => e.code === 'E0100'));
    assert.ok(d.incremental.lexed.includes('mem/main.wl'));
  }
  for (const code of ['state x:i32=', 'on start {print("{1+$}")}', 'state x:i32=1\nstate x:i32=2']) {
    files['main.wl'] = code + VIEW;
    const bad = run();
    assert.ok(bad.errors.length > 0);
    bad.errors[0].sp[0] = 10000;
    assert.deepEqual(run().incremental.lexed, []);
  }
  files['main.wl'] = 'state x:i32=1\non start {print("{x}")}' + VIEW;
  assert.deepEqual(run().json(), []);
});

test('configured imports can share text while option checks and diagnostic file slots stay independent', () => {
  const files = {
    'main.wl': 'use a from "cell.wl" with {WIDTH:2}\nuse b from "cell.wl" with {WIDTH:0}' + VIEW,
    'cell.wl': '@option(1) pub const WIDTH:i32=3'
  };
  const run = session(files);
  assert.ok(run().json().some(d => d.code === 'E0211' && d.line === 2));
  files['main.wl'] = files['main.wl'].replace('WIDTH:0', 'WIDTH:3');
  const fixed = run();
  assert.equal(fixed.errors.length, 0);
  assert.equal(fixed.incremental.reused.filter(path => path === 'mem/cell.wl').length, 2);
});

test('a warm session still reloads external assets', () => {
  let image = pngFixture(1, 1, 3, 8, [0, 122, 143, 255]);
  const run = session({ 'main.wl': 'texture Chart from "chart.png" nearest' + VIEW }, { readImage: () => image });
  assert.equal(run().errors.length, 0);
  image = new Uint8Array();
  const d = run();
  assert.deepEqual(d.incremental.lexed, []);
  assert.ok(d.errors.some(e => e.code === 'E0251'));
});

test('cache retention obeys module and source character limits, including zero', () => {
  const files = { 'main.wl': VIEW };
  const single = session(files, { maxCachedFiles: 1 });
  assert.equal(single().incremental.cachedFiles, 1);
  assert.equal(single().incremental.reused.length, 1);
  const small = session(files, { maxCachedChars: VIEW.length });
  assert.equal(small().incremental.cachedChars, VIEW.length);
  assert.deepEqual(small().incremental.reused, ['mem/main.wl']);
  const off = session(files, { maxCachedFiles: 0 });
  assert.equal(off().incremental.cachedFiles, 0);
  assert.deepEqual(off().incremental.reused, []);
  assert.throws(() => createCheckSession(mem, { maxCachedFiles: -1 }), /maxCachedFiles/);
  assert.throws(() => createCheckSession(mem, { maxCachedChars: 0.5 }), /maxCachedChars/);
});
