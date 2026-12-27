import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {ROOT,VIEW} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';

// Keep browser startup out of the headless suite. Disabling Chrome also
// proves that automatic GPU dispatch cannot silently fall back to CPU.
function cli(file,...args){
  const r=spawnSync(process.execPath,[join(ROOT,'wl.mjs'),'exec',file,...args],
    {encoding:'utf8',timeout:20000,env:{...process.env,CHROME:''}});
  if(r.error)throw r.error;
  return r;
}
function fixture(t,code){
  const dir=mkdtempSync(join(tmpdir(),'wl-exec-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'main.wl');
  writeFileSync(path,code+VIEW);
  return path;
}

test('exec preserves CPU prints, non-GPU hash semantics, zero ticks and bounded array previews',t=>{
  const path=fixture(t,`
    state cursor:i32=0
    state turns:[i32;65536]=[0;65536]
    state scale:vec2=vec2(0.5,1.0)
    on tick(_dt){
      turns[cursor]=cursor+1
      cursor+=1
      print("step {cursor}")
    }`);
  for(const n of [0,3]){
    const p=instantiate(compile(path));p.init();
    for(let k=0;k<n;k++){p.tick();p.drain()}
    const got=cli(path,'--ticks',String(n));
    assert.equal(got.status,0,got.stderr);
    const expected=Array.from({length:n},(_,i)=>'step '+(i+1));
    expected.push('main.cursor = '+n,
      'main.turns = '+Array.from({length:8},(_,i)=>i<n?i+1:0).join(', ')+', ... (65536 words)',
      'main.scale = 0.5, 1','state hash '+p.hash()+' after '+n+' ticks','');
    assert.equal(got.stdout,expected.join('\n'));
  }
});

test('exec defaults to 600 CPU ticks even when the program has an independent GPU kernel',t=>{
  const path=fixture(t,`
    output n:i32=0
    storage cells:[i32;1]
    compute advance(i) tick -> cells{return cells[i]+1}
    on tick(_dt){n+=1}`);
  const r=cli(path,'-O0');
  assert.equal(r.status,0,r.stderr);
  assert.match(r.stdout,/^main\.n = 600\nstate hash [a-f0-9]+ after 600 ticks\n$/);
});

test('exec rejects ambiguous or invalid tick counts before opening the source',()=>{
  for(const args of [[],[''],['-1'],['0.5'],['NaN'],['Infinity'],['1e2'],['0x10'],
    ['9007199254740992'],['--gpu'],['1','--ticks','2']]){
    const r=cli('missing.wl','--ticks',...args);
    assert.equal(r.status,1);
    assert.match(r.stderr,/--ticks requires one non-negative safe integer/);
    assert.equal(r.stdout,'');
  }
  assert.match(cli('missing.wl','--tiks','2').stderr,/Invalid exec option/);
});

test('exec rejects unavailable Chrome for readback, checkpoint and explicit GPU paths',t=>{
  const a=join(ROOT,'acceptance','01','01.04.wl');
  const b=fixture(t,'state save:bool=false\nstate load:bool=false\ncheckpoint when save restore when load');
  const d=fixture(t,'state n:i32=0');
  for(const args of [[a],[b],[d,'--gpu']]){
    const r=cli(...args,'--ticks','0');
    assert.equal(r.status,1);
    assert.match(r.stderr,/Chrome not found.*CHROME=/);
    assert.equal(r.stdout,'');
  }
});

test('exec reports compile and runtime diagnostics without a successful state hash',t=>{
  const path=fixture(t,`
    const items:[i32;2]=[2,4]
    state i:i32=2
    on tick(_dt){print("{items[i]}")}`);
  const trap=cli(path,'--ticks','1');
  assert.equal(trap.status,1);
  assert.match(trap.stderr,/trap: .*index out of range.*main\.wl/);
  assert.doesNotMatch(trap.stdout,/state hash/);
  const bad=cli(fixture(t,'state n:i32=true'));
  assert.equal(bad.status,1);
  assert.match(bad.stderr,/error\[E\d+\]/);
  assert.doesNotMatch(bad.stdout,/state hash/);
});
