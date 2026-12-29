import assert from 'node:assert/strict';
import {build,observe,launch,page,environment,save} from './tools.mjs';
const file=process.argv[2];
const {pages,meta}=await build();
const report={meta,runs:[],differences:[]};
async function capture(beat){
  const n=beat-wl.io.state().outputs.beat;
  const {device}=wl.renderer,{width,height}=document.querySelector('canvas');
  wl.renderer.redraw();
  if(n<0||wl.step(n)||!wl.frame(0))throw Error('bad frame at '+beat);
  const image=await readOrbit(device,width,height);
  const {meta,mem}=wl.prog,{outputs}=wl.io.state();
  const ink=wl.io.imprint('figure');
  const run=document.querySelector('[data-id=reading] [data-run=value]');
  if(outputs.beat!==beat||outputs.status||outputs.fault||ink.status!==1||ink.text!==String(outputs.degree)||
    run.textContent!==ink.text||wl.trap||wl.lost||wl.renderer.errors.length||wl.io.diagnose().length)
    throw Error('bad state at '+beat);
  const {addresses,count,field}=meta.imprints.find(b=>b.name==='figure');
  const sha=async (address,length)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new Uint8Array(mem.buffer,address,length))),b=>b.toString(16).padStart(2,'0')).join('');
  const [a,b]=meta.stateRange;
  const [points,profile,grid,state]=await Promise.all([
    sha(addresses.points,count*16),sha(addresses.profile,count*16),sha(addresses.field,field*field*16),sha(a,b-a)]);
  const {fontFamily,fontStyle,fontWeight,fontSize}=getComputedStyle(run);
  const {x,y,width:w,height:h}=run.getBoundingClientRect();
  return {hits:[ink.prefetched,ink.cacheHits],frame:{width,height,beat,outputs,points,profile,grid,state,count,field,
    samples:orbitSamples,draws:wl.stats(),text:ink.text,box:ink.box,clusters:ink.clusters,progress:ink.progress,
    transitions:ink.transitions,font:[fontFamily,fontStyle,fontWeight,fontSize],rect:[x,y,w,h],...image}};
}
// Deliberately leave the Worker time to finish here. Real scheduling is
// exercised in a separate run without readback or sleeps.
const regular=[0,8,14,22,34,72,96,130,156,190,235,295,356,427,503,535,555,569,620,670,735,825,927,1037,1040,1051,1080,1200,1252];
const stress=[8,14,22,34,72,535,555,569,927,1040,1051,1080];
async function replay(b,width,id,mode){
  const p=await page(b,pages[id],(mode==='sync'?'window.Worker=undefined;':'')+'('+observe+')()');
  try{
    await p.ev('document.fonts.ready.then(()=>Promise.all(document.querySelector(".intro").getAnimations().map(a=>a.finished))).then(()=>true)');
    const info=await environment(p,width);
    const frames=[],hits=[];
    for(const beat of mode==='regular'?regular:stress){
      if(mode!=='regular'&&beat===569){
        await p.cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:810,deviceScaleFactor:1,mobile:false});
        assert.ok(await p.until('document.querySelector("canvas").width===1440'));
      }
      if(mode!=='sync'&&beat<=34)await b.wait(100);
      const row=await p.ev('('+capture+')('+beat+')');
      const f=row.frame;
      assert.equal(f.width,mode!=='regular'&&beat>=569?1440:width);
      assert.equal(f.samples,4);
      assert.equal(f.field,768);
      assert.equal(f.count,12288);
      assert.ok(f.coverage>0);
      frames.push(f);hits.push(row.hits);
    }
    assert.deepEqual(p.errors(),[]);
    if(mode==='sync')assert.equal(hits.at(-1)[0],0);
    else assert.ok(hits.at(-1)[0]>0);
    console.log(width,id,mode,frames.length,hits.at(-1));
    return {width,id,mode,info,frames,hits};
  }finally{await p.close();}
}
for(const width of [1920,3840]){
  const b=await launch({width,height:width*9/16,developer:false});
  try{
    for(const [mode,ids] of [['regular',['base','next']],['resize',['base','next','sync']]]){
      let reference;
      for(const label of ids){
        const run=await replay(b,width,label==='sync'?'next':label,label==='sync'?'sync':mode);
        report.runs.push(run);
        if(reference)for(const [i,f] of run.frames.entries()){
          const other=reference.frames[i];
          const diff=Object.keys(f).filter(k=>JSON.stringify(f[k])!==JSON.stringify(other[k]));
          if(diff.length)report.differences.push({width,mode,label,i,beat:f.beat,diff});
        }
        reference??=run;
      }
    }
  }finally{await b.close();}
}
save(file,report);
assert.deepEqual(report.differences,[]);
