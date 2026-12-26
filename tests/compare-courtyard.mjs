// Independent offline pages. Compare the original artwork and two fixed
// tessellation policies to the shipping adaptive build on identical inputs.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir,cpus} from 'node:os';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {launch,diff} from './browser.mjs';
import {ROOT,overlay} from './util.mjs';

const file=resolve(ROOT,'examples/courtyard/main.wl');
const old=resolve(ROOT,'tests/fixtures/courtyard/main.wl');
const width=1920, height=1080, short=process.argv.includes('quick');
const groups=short?1:6, ticks=8;
const poses=[[0,0],[0.48,-0.52],[-0.62,0.18],[-0.23,-0.76]];
const dir=mkdtempSync(join(tmpdir(),'wl-courtyard-'));
const report={measured:new Date().toISOString(),cpu:cpus()[0].model,width,height,poses,groups,ticks,builds:{},samples:[],quality:[]};
const options={portable:true,verify:validate};
const adaptive=compile(file,options);
// The controls pin only patch grids. Raise the triangle ceiling in those
// builds so the global budget cannot reduce detail on unrelated objects.
const control=compile(file,{...options,readFile:overlay({[file]:s=>s.replace('triangles: 1500000','triangles: 50000000')})});
const oldArt=compile(old,options);
const names=['oldArt','finest','peak','adaptive'];
function aim(push,dx,dy) {
  push('pointer',1,0,0,0,0,0);
  push('pointer',0,0,0,dx,dy,0);
  push('pointer',2,0,0,0,0,0);
}
const peak=adaptive.meta.meshes.map(m=>m.lods.length-1);
for(const pose of poses){
  const w=instantiate(adaptive), m=w.meta;
  w.init();
  aim((_,...e)=>w.pointer(...e),...pose);
  w.tick(); w.view(0,width,height);
  for(const [i,b] of m.batches.entries()) if(m.meshes[b.mesh].grids) {
    for(let v=0;v<5;v++) for(let l=0;l<m.lodLevels;l++){
      if(w.i32[(m.layout.count.addr>>2)+(v*m.batches.length+i)*m.lodLevels+l]) peak[b.mesh]=Math.min(peak[b.mesh],l);
    }
  }
}
report.peakGrids=Object.fromEntries(adaptive.prog.meshes.filter(m=>m.patch).map(m=>[m.name,Array.from({length:m.count},(_,k)=>peak[m.id+k])]));
// Test-only pinned levels in each reference instance. Grids, IDs, materials,
// command path, visibility and shadow caching all use the production renderer.
function pin(levels) {
  const {meta,i32}=wl.prog;
  meta.meshes.forEach((m,i)=>{
    if(!m.grids)return;
    const l=levels[i];
    i32[(meta.layout.mesh_lods.addr>>2)+i]=l+1;
    for(let a=1;a<=l;a++)wl.prog.f32[(meta.layout.lod_err.addr>>2)+i*meta.lodLevels+a]=0;
  });
}
async function draw(n,record){
  const r=wl.renderer, gpu=[], cpu=[];
  for(let j=0;j<n;j++){
    const start=performance.now(), len=r.gpuTimes.length;
    wl.step(1);
    if(!wl.frame(.25)) throw Error('Frame skipped');
    cpu.push(performance.now()-start);
    await r.device.queue.onSubmittedWorkDone();
    while(r.gpuTimes.length===len) {
      if(performance.now()-start>5000)throw Error('GPU timing unavailable');
      await new Promise(ok=>setTimeout(ok,0));
    }
    gpu.push(r.gpuTimes.at(-1));
  }
  if(!record)return;
  const s=wl.stats(),m=wl.prog.meta;
  const tris=s.views[0].triangles+s.views[4].triangles;
  const lods=[];
  for(const [i,b] of m.batches.entries()) if(!m.meshes[b.mesh].grids){
    for(let v=0;v<5;v++)for(let l=0;l<m.lodLevels;l++)lods.push(wl.prog.i32[(m.layout.count.addr>>2)+(v*m.batches.length+i)*m.lodLevels+l]);
  }
  return {gpu,cpu,lods,hash:wl.hash(),lodPx:s.lodPx,tris,patch:r.patches?.triangles??0,generated:r.patches?.generated,trap:wl.trap};
}
const summary=a=>{const b=a.slice().sort((x,y)=>x-y);return {n:b.length,p50:b[Math.floor(b.length/2)],p95:b[Math.ceil(b.length*.95)-1]}};
const browser=await launch({width,height,flags:['--disable-dawn-features=timestamp_quantization']});
try{
  const pages={};
  for(const name of names){
    const c=({adaptive,oldArt})[name]??control;
    assert.ok(c.proof.ok);
    const path=join(dir,name+'.html'), page=webPage(c);
    writeFileSync(path,page);
    const p=pages[name]=await browser.page(pathToFileURL(path).href+'?manual=1&size='+width+'x'+height);
    await p.ready(45000);
    report.browser??=await p.ev('navigator.userAgent');
    const info=await p.ev('wl.renderer.info');
    assert.equal(info.fallback,false);
    report.adapter??=info;
    assert.deepEqual(info,report.adapter);
    report.builds[name]={htmlBytes:Buffer.byteLength(page),sha256:createHash('sha256').update(page).digest('hex'),bakedVertices:c.report.vertices};
  }
  for(const [pose,[x,y]] of poses.entries()){
    for(const name of names){
      const p=pages[name];
      await p.ev('wl.restart()');
      if(name==='peak'||name==='finest')await p.ev(`(${pin})(${JSON.stringify(name==='peak'?peak:peak.map(()=>0))})`);
      await p.ev(`(${aim})(wl.push,${x},${y});wl.step(60)`);
      await p.ev(`(${draw})(4,false)`);
    }
    for(let g=0;g<groups;g++){
      const row={pose,g};
      let baseline;
      const cycle=(pose*groups+g)%4;
      for(const name of names.slice(cycle).concat(names.slice(0,cycle))){
        const {hash,lods,trap,...s}=await pages[name].ev(`(${draw})(${ticks},true)`);
        assert.equal(trap,null);
        if(name!=='oldArt'){
          baseline??={hash,lods,px:s.lodPx};
          assert.deepEqual({hash,lods,px:s.lodPx},baseline);
        }
        row[name]=s;
      }
      report.samples.push(row);
    }
    const ref=await pages.finest.pixels(.25);
    const quality={pose};
    for(const k of ['peak','adaptive'])quality[k]=diff(ref,await pages[k].pixels(.25));
    report.quality.push(quality);
    console.error('pose',pose,quality.adaptive);
  }
  for(const name of names){
    const p=pages[name];
    assert.deepEqual([...p.errors(),...await p.ev('wl.renderer.errors')],[]);
    const data=report.samples.map(r=>r[name]);
    report.builds[name].gpuMs=summary(data.flatMap(x=>x.gpu));
    report.builds[name].cpuSubmitMs=summary(data.flatMap(x=>x.cpu));
    for(const k of ['tris','patch'])report.builds[name][k]=Math.round(data.reduce((v,r)=>v+r[k],0)/data.length);
    console.error(name,report.builds[name].gpuMs,report.builds[name].tris);
  }
  console.log(JSON.stringify(report,null,2));
}finally{await browser.close();rmSync(dir,{recursive:true,force:true})}
