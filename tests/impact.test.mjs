import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compile.mjs';
import { explainImpact } from '../src/impact.mjs';
import { build, mem, src } from './util.mjs';

test('impact follows checked calls and queued events to key and view handlers', () => {
  const { prog, diags } = compile(mem, src(`state gain:f32=1.0
event Raise(v:f32)
fn fire(){ if true { emit Raise(0.5) } }
on Raise(v){ gain+=v }
on key "ArrowUp" up { fire() }
on key "Digit0" down { gain=1.0 }
fn eye(n:i32)->f32{ if n<1 { return gain }; return eye(n-1) }
on view(_a){ camera { eye:vec3(eye(1),1.0,5.0), look:vec3(0.0) } }`));
  const r = explainImpact(prog, diags, 'gain');
  assert.equal(r.state, 'main.gain');
  assert.equal(r.line, 1);
  assert.equal(r.type, 'f32');
  assert.deepEqual(r.direct.find(s => s.fn === 'main.on main.Raise'), { fn: 'main.on main.Raise', read: [4], write: [4] });
  assert.deepEqual(r.direct.find(s => s.fn === 'main.on key Digit0 down'), { fn: 'main.on key Digit0 down', write: [6] });
  assert.equal(r.via.length, 4);
  assert.ok(r.via.some(e => e.from === 'main.on key ArrowUp up' && e.to === 'main.fire' && e.line === 5));
  assert.ok(r.via.some(e => e.from === 'main.fire' && e.event === 'main.Raise' && e.to === 'main.on main.Raise' && e.line === 3));
  assert.ok(r.via.some(e => e.from === 'main.on view' && e.to === 'main.eye' && e.line === 8));
  assert.ok(r.via.some(e => e.from === 'main.eye' && e.to === 'main.eye' && e.line === 7));
  assert.match(r.scope, /static/i);
});

test('impact resolves canonical module names, rejects ambiguous or missing selectors and ignores unrelated names', () => {
  const { prog, diags } = build(`use alias from "./units.wl"
state gain:f32=0.0
on tick(_dt){ gain=alias.get() }
on start { print("gain") }`, {}, { 'units.wl': 'state gain:f32=1.0\npub fn get()->f32 { return gain }' });
  const impact = s => explainImpact(prog, diags, s);
  assert.throws(() => impact('gain'), /ambiguous.*units.gain.*main.gain|ambiguous.*main.gain.*units.gain/);
  assert.throws(() => impact('units.missing'), /unknown state/);
  assert.throws(() => impact(null), /state name/);
  const r = impact('units.gain');
  assert.deepEqual(r.files, { main: 'mem/main.wl', units: 'mem/units.wl' });
  assert.deepEqual(r.direct, [{ fn: 'units.get', read: [2] }]);
  assert.deepEqual(r.via, [{ from: 'main.on tick', to: 'units.get', line: 3 }]);
  assert.deepEqual(impact('main.gain').direct, [{ fn: 'main.on tick', write: [3] }]);
});

test('impact distinguishes generated key writes, static hints and live labels', () => {
  const { prog, diags } = build(`@choices("off","on") @keys("KeyP") @reset("Digit0") state flag:bool=false
on start {print("{flag.keys} {flag.reset}")}
on tick(_dt){print("{flag.label}")}`);
  const r = JSON.parse(JSON.stringify(explainImpact(prog, diags, 'flag')));
  assert.deepEqual(r.domain, { choices: ['off', 'on'], keys: ['KeyP'], reset: 'Digit0', initial: false });
  assert.deepEqual(r.direct, [
    { fn: 'main.on start', hint: [2] },
    { fn: 'main.on tick', read: [3], hint: [3] },
    { fn: 'main.on key KeyP down', read: [1], write: [1] },
    { fn: 'main.on key Digit0 down', write: [1] }
  ]);
});

test('impact accepts nested canonical paths when two modules share a file name', () => {
  const source = 'state level:f32=1.0\npub fn get()->f32 { return level }';
  const { prog, diags } = build(`use a from "./left/units.wl"
use b from "./right/units.wl"
state result:f32=0.0
on tick(_dt){result=a.get()+b.get()}`, {}, { 'left/units.wl': source, 'right/units.wl': source });
  const r = explainImpact(prog, diags, 'main.a.level');
  assert.deepEqual(r.files, { 'main.a': 'mem/left/units.wl', main: 'mem/main.wl' });
  assert.deepEqual(r.direct, [{ fn: 'main.a.get', read: [2] }]);
  assert.deepEqual(r.via, [{ from: 'main.on tick', to: 'main.a.get', line: 4 }]);
});

test('impact keeps reads on the RHS and in indexes, but excludes plain assignment targets', () => {
  const { prog, diags } = build(`state values:[i32;2]=[0;2]
on tick(_dt){
  values[0]=0
  values[values[0]]=1
  values[0]=values[1]
  values[1]+=1
}`);
  assert.deepEqual(explainImpact(prog, diags, 'values').direct,
    [{ fn: 'main.on tick', read: [4, 5, 6], write: [3, 4, 5, 6] }]);
});
