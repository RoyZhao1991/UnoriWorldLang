// Compare independent file:// builds of the street. Same device, resolution,
// simulation ticks and ray for each paired frame, alternating submission order.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {cpus} from 'node:os';
import {pathToFileURL} from 'node:url';
import {launch,diff} from './browser.mjs';
import {PROBE} from './probe.mjs';

const [base,current,pairs='10',size='1920x1080']=process.argv.slice(2);
const [width,height]=size.split('x').map(Number);
const groups=+pairs, batch=12;
assert.ok(base && current && groups>0 && groups<=120,'node tests/compare-atelier.mjs old.html new.html [groups] [size]');
const report={date:new Date().toISOString(),cpu:cpus()[0].model,size,groups,batch,builds:{},tests:{}};
const b=await launch({width,height,flags:['--disable-dawn-features=timestamp_quantization']});
const pages={};
function quant(a) {
  const x=a.slice().sort((a,b)=>a-b);
  return {n:x.length,median:+((x[(x.length-1)>>1]+x[x.length>>1])/2).toFixed(4),p95:+x[Math.ceil(0.95*x.length)-1].toFixed(4)};
}
function at(i,view) {
  const a=view==='city' ? 0 : -1.128, d=view==='orbit' ? Math.sin(i*0.023) : 0;
  const s=wl.prog.meta.state, set=(k,v)=>wl.prog.f32.set(v,s['main.'+k].addr>>2);
  set('here',view==='city'?[0.19,0,9.88]:[1.61,0,4.09+d*0.32]);
  set('heading',[a+0.18*d]);
  set('pitch',[view==='city'?-0.041:-0.224+0.062*d]);
  wl.prog.i32[s['main.hud'].addr>>2]=0;
  wl.step(1);
}
async function run(start,n,view) {
  const gpu=[],cpu=[],r=wl.renderer;
  for(let i=0;i<n;i++){
    r.gpuTimes.length=0;
    const t=performance.now();
    at(start+i,view);
    if(!wl.frame(.42))throw Error('frame skipped');
    cpu.push(+(performance.now()-t).toFixed(4));
    await r.device.queue.onSubmittedWorkDone();
    while(!r.gpuTimes.length){
      if(performance.now()-t>3000)throw Error('missing timestamps');
      await new Promise(r=>setTimeout(r,0));
    }
    gpu.push(+r.gpuTimes.at(-1).toFixed(5));
  }
  return {gpu,cpu,trap:wl.trap,errors:r.errors,hash:wl.hash()};
}
try {
  for(const [name,path] of Object.entries({base,current})) {
    const raw=readFileSync(path), t=performance.now();
    const p=pages[name]=await b.page(pathToFileURL(path).href+'?manual=1&size='+size);
    await p.ready(45000);await p.settle();
    const ready=performance.now()-t;
    const info=await p.ev('wl.renderer.info');
    report.gpu??=info;
    assert.deepEqual(info,report.gpu);assert.equal(info.fallback,false);
    report.builds[name]={sha:createHash('sha256').update(raw).digest('hex'),bytes:raw.length,readyWithSettleMs:+ready.toFixed(1)};
    await p.ev('window.at='+at+';window.run='+run+';true');
    await p.ev("run(0,12,'city')");
  }
  for(const view of ['city','close','orbit']){
    const result=report.tests[view]={base:{runs:[]},current:{runs:[]}};
    for(const p of Object.values(pages))await p.ev(`run(-12,12,'${view}')`);
    for(let i=0;i<groups;i++){
      let hash;
      for(const name of i%2?['current','base']:['base','current']){
        const s=await pages[name].ev(`run(${i*batch},${batch},'${view}')`);
        assert.ok(!s.trap);assert.deepEqual(s.errors,[]);
        hash??=s.hash;assert.equal(s.hash,hash);
        result[name].runs.push({cpu:s.cpu,gpu:s.gpu});
      }
    }
    for(const name of ['base','current']){
      const d=result[name];
      d.cpu=quant(d.runs.flatMap(r=>r.cpu));d.gpu=quant(d.runs.flatMap(r=>r.gpu));
      d.work=await pages[name].ev('wl.stats()');
    }
    result.diff=diff(...await Promise.all(Object.values(pages).map(p=>p.pixels(.42))));
    console.error(view,...['base','current'].map(n=>[result[n].gpu,result[n].work.views[0].triangles]));
  }
  for(const [name,p] of Object.entries(pages)){
    await p.ev(PROBE);
    const frames=await p.ev(`(async()=>{const a=[];for(let i=0;i<31;i++){at(i,'orbit');const f=await probe.frame({alpha:.42});if(i>=7)a.push({passes:f.passes.map(s=>s.ms),work:f.work})}return a})()`);
    const counts=frames.map(x=>x.passes.length);
    report.builds[name].passes={count:counts[0],work:frames.at(-1).work};
    if(counts.every(n=>n===23)){
      let start=0;
      for(const [group,count] of Object.entries({shadow:3,mirror:4,main:1,depthAndAO:3,bloom:11,grade:1})){
        report.builds[name].passes[group]=quant(frames.map(x=>x.passes.slice(start,start+count).reduce((a,b)=>a+b,0)));
        start+=count;
      }
    }
    assert.deepEqual(p.errors(),[]);
  }
  console.log(JSON.stringify(report,null,2));
}finally{await b.close()}
