import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {ROOT,VIEW} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';

// Exercise exactly the executable and stdout seen by a WL author.
// No host calls implement checkpoint, stepping or transfer semantics.
function fixture(t,source){
  const dir=mkdtempSync(join(tmpdir(),'wl-exec-gpu-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const path=join(dir,'main.wl');
  writeFileSync(path,source+(source.includes('on view')?'':VIEW));
  function cli(command,...args){
    const r=spawnSync(process.execPath,[join(ROOT,'wl.mjs'),command,path,...args],{encoding:'utf8',timeout:90000});
    if(r.error)throw r.error;
    return r;
  }
  function exec(...args){
    const r=cli('exec',...args);
    assert.equal(r.status,0,r.stderr);
    return r.stdout;
  }
  return {cli,exec,path,html:join(dir,'test.html')};
}

test('exec readback-only initializes before zero ticks and waits across batches before printing the state',t=>{
  const {exec,path}=fixture(t,`
    storage cells:[i32;65536]
    state table:[i32;65536]=[0;65536]
    output count:i32=0
    compute seed(i) start -> cells {return i+1}
    compute advance(i) tick -> cells {return cells[i]+1}
    readback start -> table = cells[0]
    readback tick -> table = cells[0]
    on tick(_dt){count+=1;print("prior {table[0]}")}`);
  function expected(n){
    const c=compile(path);
    const p=instantiate(c);p.init();
    for(let k=0;k<n;k++){p.tick();p.drain()}
    const off=c.meta.state['main.table'].addr/4;
    for(let j=0;j<65536;j++)p.i32[off+j]=j+n+1;
    return [...Array.from({length:n},(_,j)=>'prior '+(j+1)),
      'main.table = '+Array.from({length:8},(_,j)=>j+n+1).join(', ')+', ... (65536 words)',
      'main.count = '+n,'state hash '+p.hash()+' after '+n+' ticks',''].join('\n');
  }
  for(const n of [0,129])assert.equal(exec('--ticks',String(n)),expected(n));
});

test('exec checkpoint and readback restore CPU state, GPU storage and the previous tick together',t=>{
  const {exec}=fixture(t,`
    state save:bool=false
    state load:bool=false
    checkpoint when save restore when load
    state t:i32=0
    output previous:i32=0
    output value:i32=0
    storage cell:[i32;1]
    compute advance(i) tick -> cell{return cell[i]+1}
    readback tick -> value = cell[0]
    on tick(_dt){
      t+=1
      previous=value
      if t==1{save=true}
      if t==3{load=true}
    }`);
  const result=exec('--ticks','4','-O0');
  assert.match(result,/main\.t = 2\nmain\.previous = 1\nmain\.value = 2\nstate hash [0-9a-f]+ after 4 ticks/);
});

test('exec checkpoint-only does not silently continue after an invalid restore',t=>{
  const {cli}=fixture(t,`
    state save:bool=false
    state load:bool=false
    checkpoint when save restore when load
    on tick(_dt){load=true}`);
  const r=cli('exec','--ticks','1');
  assert.equal(r.status,1);
  assert.match(r.stderr,/No checkpoint has been saved/);
  assert.doesNotMatch(r.stdout,/state hash/);
});

test('exec --gpu and CPU agree on simulation prints, bounded state previews and hash',t=>{
  const {exec}=fixture(t,`
    use s from "std/stock"
    state n:i32=2
    state flags:[i32;12]=[7;12]
    on start{print("ready")}
    on tick(_dt){n+=3;print("value {n}")}
    world {place s.Block with s.Lamp at Transform{}}`);
  const normal=exec('--ticks','3');
  assert.match(normal,/^ready\nvalue 5\nvalue 8\nvalue 11\n/);
  assert.equal(exec('--gpu','--ticks','3'),normal);
});

test('web --gpu-check draws the post-readback view and refuses to publish a trapped page',t=>{
  const {cli,html}=fixture(t,`
    state idx:i32=0
    const labels:[i32;2]=[7,9]
    storage next:[i32;1]
    compute send(i) tick -> next {return 2}
    readback tick -> idx = next[0]
    on view(_a){
      camera{eye:vec3(0.0,1.0,5.0),look:vec3(0.0)}
      print("{labels[idx]}")
    }`);
  const r=cli('web','-o',html,'--gpu-check');
  assert.equal(r.status,1);
  assert.match(r.stderr,/index out of range/i);
  assert.ok(!existsSync(html));
});
