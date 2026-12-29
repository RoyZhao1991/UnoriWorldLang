// Capture numerical endpoints, never a presentation screenshot or movie.
// Diagnostic build only, no timings. The reference assigns every transition.
import assert from 'node:assert/strict';
import {build,launch,page,environment,save,hash} from '../glyph/tools.mjs';
import {read} from '../glyph/pack.mjs';

const file=process.argv[2];
const {meta,pages}=await build((code,id)=>{
  if(id!=='base')return code;
  const anchor='const map=matchInk(points,ink.points,{beforeText:text,afterText,aspect});';
  assert.equal(code.split(anchor).length,2);
  return code.replace(anchor,anchor+`
    (globalThis.__series??=[]).push({step:globalThis.__at,beforeText:text,afterText,aspect,
      active:!!to,before:points.slice(),after:ink.points.slice(),result:map.slice()});
  `);
});
const proof=read(new URL('../../../evidence/optimization-24h/contour/combined/result/cost.json.gz',import.meta.url));
for(const k of ['source','wasm','fonts'])assert.deepEqual(meta[k],proof.meta[k]);
const width=1920,b=await launch({width,height:1080,developer:false});
try{
  const p=await page(b,pages.base),info=await environment(p,width);
  const summary=await p.ev(`(async()=>{
    const changes=[];
    for(let i=1,last='';i<=1300;i++){
      globalThis.__at=i;
      if(wl.step(1)||!wl.frame(0))throw Error('view '+i);
      const ink=wl.io.imprint('figure'),o=wl.io.state().outputs;
      if(o.beat!==i||o.status||o.fault||ink.text!==String(o.degree)||ink.status!==1)throw Error('state '+i);
      if(last!==ink.text){changes.push([i,ink.text,wl.hash()]);last=ink.text;}
      if(i%5===0)await wl.renderer.device.queue.onSubmittedWorkDone();
    }
    await wl.renderer.device.queue.onSubmittedWorkDone();
    return {changes,calls:__series.length,lost:wl.lost,issues:wl.io.diagnose(),errors:wl.renderer.errors};
  })()`,90000);
  assert.deepEqual(summary.changes,proof.runs[0].changes);
  assert.equal(summary.calls,29);
  assert.deepEqual(p.errors(),[]);assert.equal(summary.lost,0);
  assert.deepEqual(summary.errors,[]);assert.deepEqual(summary.issues,[]);
  const calls=[];
  for(let i=0;i<summary.calls;i++){
    const call=await p.ev(`(()=>{
      const {step,beforeText,afterText,aspect,active,before,after,result}=__series[${i}];
      const data=x=>{
        const bytes=new Uint8Array(x.buffer);
        let text='';
        for(let j=0;j<bytes.length;j+=8192)text+=String.fromCharCode(...bytes.subarray(j,j+8192));
        return btoa(text);
      };
      return {step,beforeText,afterText,aspect,active,before:data(before),after:data(after),result:data(result)};
    })()`);
    assert.equal(call.step,summary.changes[i+1][0]);
    assert.equal(call.afterText,summary.changes[i+1][1]);
    assert.equal(call.beforeText,summary.changes[i][1]);
    calls.push(call);
  }
  console.log(calls.length,'retargets,',calls.filter(c=>c.active).length,'interruptions',hash(JSON.stringify(calls)));
  save(file,{meta,summary,calls,info});
}finally{await b.close();}
