// Compare the same moved view both within and across device lifetimes.
// The page is byte-identical to the ordinary patch regression.
import {join} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ROOT} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './pick-engines-model.mjs';
import {openPages} from './scatter-beam.mjs';
import {target} from './patch-target.mjs';
const {explicitCoverage,compileOpts,folder,still,args}=target(process.argv.slice(2));
const [mode,file=join(folder,'restore.json')]=args;
assert.ok(['--audit','--run'].includes(mode));
const frames=64;
const scene=webPage(compile(join(ROOT,'examples/courtyard/main.wl'),compileOpts),undefined,{explicitCoverage});
const parent=JSON.parse(readFileSync(still));
assert.equal(digest(scene),parent.original);
async function measure(n,epoch){
  const variants=[],frames=[];
  for(let j=0;j<n;j++){
    const a=await wl.pixels(0);
    if(wl.trap||wl.recovered!==epoch||wl.lost!==epoch||a.length!==1280*720*4||!wl.state('main.slide'))throw Error('invalid state');
    const key=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),v=>v.toString(16).padStart(2,'0')).join('');
    let index=variants.findIndex(v=>v.key===key);
    if(index<0){
      const ref=globalThis.moved??=a.slice();
      let count=0,max=0,at=[];
      for(let i=0;i<a.length;i++)if(a[i]!==ref[i]){
        count++;
        const delta=Math.abs(a[i]-ref[i]);
        if(delta>max){max=delta;at=[(i>>2)%1280,Math.floor(i/5120),i%4,ref[i],a[i]];}
      }
      index=variants.push({key,count,max,at})-1;
    }
    frames.push([index,wl.hash()]);
  }
  return {epoch,variants,frames};
}
async function run(p){
  const key=async k=>{await p.key(k,true);await p.key(k,false);await p.ev('wl.step(1);wl.frame(0)')};
  await p.ev('wl.step(60)');await key('Space');
  await p.settle();await key('KeyM');await p.settle();await key('KeyM');
  await p.ev('wl.renderer.device.queue.onSubmittedWorkDone()');
  await p.ev('new Promise(done=>setTimeout(()=>done(true),220))');
  await p.settle();
  for(const k of ['KeyG','KeyM','KeyM','KeyL','KeyL']){await key(k);await p.settle();}
  await p.mouse('mousePressed',500,300,{button:'left',buttons:1});
  await p.mouse('mouseMoved',800,490,{button:'left',buttons:1});
  await p.mouse('mouseReleased',800,490,{button:'left'});
  await p.ev('wl.step(2)');
  const rows=[];
  for(let epoch=0;epoch<3;epoch++){
    if(epoch){
      await p.ev('wl.renderer.device.destroy()');
      await p.ev(`(async()=>{for(let i=0;i<180&&wl.recovered<${epoch};i++)await new Promise(r=>setTimeout(r,100));})()`,25000);
    }
    await p.settle();
    rows.push(await p.ev('('+measure+')('+frames+','+epoch+')',60000));
  }
  return rows;
}
const header={page:digest(scene),probe:digest(run.toString()+measure.toString()),frames};
if(mode==='--run'){
  const trials=[];
  await openPages(1280,{scene},async visit=>{
    for(let n=0;n<3;n++)trials.push(await visit('scene',run));
  });
  writeFileSync(file,JSON.stringify({header,trials})+'\n',{flag:'wx'});
}
const data=JSON.parse(readFileSync(file));
assert.deepEqual(data.header,header);
assert.equal(data.trials.length,3);
for(const trial of data.trials){
  assert.equal(trial.length,3);
  const state=trial[0].frames[0][1],base=trial[0].variants[0].key;
  for(const [k,{epoch,frames:rows,variants}] of trial.entries()){
    assert.equal(epoch,k);assert.equal(rows.length,frames);
    const diff=rows.map(([i,h])=>{
      assert.equal(h,state);
      const v=variants[i];assert.match(v.key,/^[a-f0-9]{64}$/);
      assert.equal(v.key===base,v.count===0);
      assert.equal(v.key===base,v.max===0);
      if(v.max)assert.equal(Math.abs(v.at[3]-v.at[4]),v.max);
      return v.max;
    });
    console.log(JSON.stringify({state,epoch,variants:variants.length,changed:diff.filter(Boolean).length,max:Math.max(...diff)}));
    if(diff.some(Boolean))process.exitCode=1;
  }
}
