import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {ROOT} from './util.mjs';

function cli(...args){
  const r=spawnSync(process.execPath,['wl.mjs',...args],{cwd:ROOT,encoding:'utf8'});
  assert.ifError(r.error);
  return r;
}

const heat=['inspect','examples/heat-contact/main.wl','--equations','--focus','seam'];

test('observation includes initialization, skips idle actions and applies only supplied deltas',()=>{
  const r=cli(...heat,'--observe','[{},{"isolate":true},{"lift":2},{"lift":0,"isolate":false}]');
  assert.equal(r.status,0,r.stderr);
  const {metadata:m,steps,ok,complete,captured,execution}=JSON.parse(r.stdout);
  assert.ok(ok&&complete);
  assert.equal(execution,'CPU -O0');
  assert.equal(captured,4);
  assert.match(m.formula,/resolve\(between\(core, sink/);
  const [start,idle,blocked,moved,back]=steps.map(s=>s.events[0]);
  assert.ok(start.automatic.gain>0);
  assert.equal(idle,undefined);
  assert.equal(blocked.automatic.gain,start.automatic.gain);
  assert.equal(blocked.effective.gain,0);
  assert.equal(moved.effective.source,3);
  assert.equal(moved.automatic.area,0);
  assert.deepEqual(back.effective,start.effective);
});

test('a failed solve is visible even after recovery and a completely idle trace is not a success',()=>{
  const r=cli('inspect','tests/spatial-author/bare.wl','--equations','--focus','cap,die',
    '--observe','[{},{"travel":[0,-1,0]},{"travel":[0,0,0]}]');
  assert.equal(r.status,1);
  const trace=JSON.parse(r.stdout);
  assert.ok(!trace.ok&&trace.complete);
  assert.deepEqual(trace.steps.slice(1).map(s=>s.events[0].status),[0,8,0]);
  assert.match(trace.steps[2].events[0].diagnostic,/overlap/);
  const idle=cli('inspect','examples/afterheat-active/main.wl','--equations','--focus','seam',
    '--observe','[{"paused":true}]');
  assert.equal(idle.status,1);
  assert.equal(JSON.parse(idle.stdout).captured,0);
});

test('invalid syntax, unsupported commands and bad later inputs yield no partial JSON',()=>{
  for(const [args,pattern] of [
    [[...heat,'--observe','[{}]','--meta'],/Invalid observation option/],
    [[...heat,'--observe','[{},{"isolate":0}]'],/tick 2: isolate expects bool/],
    [['check',heat[1],'--observe','[{}]'],/requires inspect/],
    [['inspect',heat[1],'--observe','[{}]'],/--focus/]
  ]){
    const r=cli(...args);
    assert.equal(r.status,1);
    assert.match(r.stderr,pattern);
    assert.equal(r.stdout,'');
  }
});
