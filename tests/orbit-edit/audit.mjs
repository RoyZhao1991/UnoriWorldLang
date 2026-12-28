// Timings are transcribed from the two developer logs, not file mtimes.
// --tokens also repeats the zero-context diff and tokenizer on both revisions.
// --peer verifies the exact embedded Three.js distribution when installed.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {ROOT} from '../util.mjs';
import {here,live,check,cpu,reference,revised,sequence,program,worldRoot} from './common.mjs';
import {webPage} from '../../src/web.mjs';
import {pages} from './package.mjs';

const src=join(ROOT,'evidence/orbit-edit'),name=revised?'revised-cost':'cost';
const saved=p=>JSON.parse(readFileSync(join(src,p+'.json')));
const digest=s=>createHash('sha256').update(s).digest('hex');
const trial=saved('trial'),cost=saved(name);
for(const id of ['world','three']){
  const log=readFileSync(join(here,id+'-log.md'),'utf8');
  const t=trial[id],start=trial.start,stop=trial.passed;
  for(const time of [start,t.draft,t.ready,stop])assert.ok(log.includes(time),id+' '+time);
  const seconds=(a,b)=>(Date.parse(trial.date+'T'+b+'Z')-Date.parse(trial.date+'T'+a+'Z'))/1000;
  assert.equal(seconds(start,stop),t.untilPassed);
  assert.equal(seconds(start,t.draft),t.untilDraft);
  assert.equal(seconds(start,t.ready),t.untilReady);
  assert.equal(seconds(t.ready,stop),t.wait);
  assert.equal(t.repairs,0);
  const roots={base:join(here,'base'),first:join(here,'first'),final:live};
  for(const [v,p] of Object.entries(roots)){
    const dir=join(id==='world'?worldRoot(p):p,id);
    assert.deepEqual(readdirSync(dir).sort(),Object.keys(cost[id].records).sort());
    for(const [file,data] of Object.entries(cost[id].records)){
      const b=readFileSync(join(dir,file));
      assert.equal(b.length,data[v].bytes);
      assert.equal(digest(b),data[v].sha256);
      if(!revised||id==='three')assert.deepEqual(data.first,data.final);
    }
  }
}
if(process.argv.includes('--tokens')){
  const dir=mkdtempSync(join(tmpdir(),'wl-edit-tokens-'));
  try{
    execFileSync(process.execPath,['tests/orbit-edit/cost.mjs',...revised?['--revised']:[]],
      {cwd:ROOT,env:{...process.env,WL_EDIT_EVIDENCE:dir}});
    assert.deepEqual(JSON.parse(readFileSync(join(dir,name+'.json'))),cost);
  }finally{rmSync(dir,{recursive:true,force:true});}
}
const path=revised?'current/revised/':'current/';
const r=await cpu(),data=saved(path+'gate'),first=saved('first/gate');
assert.deepEqual(r,saved(path+'cpu'));
assert.deepEqual(r,saved(revised?'revised/cpu':'first/cpu'));
assert.equal(r.ticks,20672);
if(revised)assert.equal(r.exact,r.ticks);
assert.deepEqual([data.width,data.height,data.keys],[1280,720,sequence]);
assert.deepEqual(data.three,first.three);
if(!revised)assert.deepEqual(data.world.frames,first.world.frames);
assert.equal(data.world.page,digest(webPage(program())));
if(process.argv.includes('--peer')){
  const both=pages();
  for(const id of ['world','three'])assert.equal(data[id].page,digest(both[id]));
}
for(const id of ['world','three']){
  const info=data[id],ref=reference();
  assert.equal(info.frames.length,27);
  for(const [i,f] of info.frames.entries()){
    check(f.state,ref(sequence[i]));
    assert.deepEqual([f.samples,f.coverage,f.hdrFormat,f.canvasFormat,f.errors],[4,1280*720,'rg11b10ufloat','bgra8unorm',[]]);
    assert.ok(f.peak>1&&f.peak===first.world.frames[i].peak);
    for(const field of ['hdr','rgba']){
      assert.match(f[field],/^[a-f0-9]{64}$/);
      assert.equal(f[field],first.world.frames[i][field]);
    }
    const [,,,,running,,k,fifth,theta]=f.state;
    for(const s of [running?'运行':'暂停',fifth?'五次':'三次','k='+k.toFixed(3),'θ='+theta.toFixed(3),'M','↑↓','空格','0'])
      assert.ok(f.text.replaceAll(' ','').includes(s));
    assert.ok(f.boxes.length);
    for(const [x,y,w,h] of f.boxes)assert.ok(w>0&&h>0&&x>=0&&y>=0&&x+w<=1280&&y+h<=720);
  }
  if(!revised){
    const p=saved(path+'offline')[id];
    assert.equal(p.page,info.page);
    assert.deepEqual(p.paused.slice(1),[.625,1,0,1]);
    assert.deepEqual(p.reset,[p.paused[0],.5,0,0,-1]);
    assert.ok(p.liveAfter&&!p.device.isFallbackAdapter);
    assert.match(p.screenshot,/^[a-f0-9]{64}$/);
  }
}
console.log({revision:revised?'follow-up':'timed',frames:sequence.length,exact:r.exact,ticks:r.ticks,
  added:cost.savings.added,full:cost.savings.full});
