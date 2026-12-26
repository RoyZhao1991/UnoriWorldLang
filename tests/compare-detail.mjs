// Hold the simulation, camera, lighting and raster dimensions fixed. Vary
// only the screen-error budget, so camera motion cannot hide an LOD jump.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {at} from './nightport-view.mjs';

const [base,current,steps='80',size='960x540']=process.argv.slice(2);
assert.ok(base && current && +steps>0 && +steps<=500);
const [width,height]=size.split('x').map(Number);
const b=await launch({width,height,developer:false});
const journey=process.argv[6]==='journey';
const views=journey?['route','orbit']:['city','stall','canopy','bridge','gate','route','close','orbit'];
async function sweep(view,n){
  const {meta,i32}=wl.prog;
  window.routeFrames=61;
  at(30,view);
  function measure(a,b) {
    let sum=0,changed=0;
    for(let j=0;j<a.length;j+=4){
      const r=Math.abs(a[j]-b[j]),g=Math.abs(a[j+1]-b[j+1]),b0=Math.abs(a[j+2]-b[j+2]);
      sum+=r+g+b0;
      if(Math.max(r,g,b0)>16)changed++;
    }
    return {changed,mae:sum*4/(3*a.length)};
  }
  wl.opts({lod:0});
  const ref=await wl.pixels(.42);
  wl.opts({lod:1,px:.8});
  const normal=await wl.pixels(.42);
  const reference=measure(ref,normal), samples=[];
  const levels=[];
  for(const {regions} of meta.clusters??[]) {
    const lods=[];
    for(const [i,batch] of meta.batches.entries()) if(regions.includes(batch.mesh)){
      for(let l=0;l<meta.lodLevels;l++)if(i32[(meta.layout.count.addr>>2)+i*meta.lodLevels+l])lods.push(l);
    }
    levels.push([...new Set(lods)]);
  }
  let prior;
  for(let i=0;i<=n;i++){
    wl.opts({px:.55+.5*i/n});
    const data=await wl.pixels(.42);
    if(prior)samples.push(measure(prior,data));
    prior=data;
  }
  wl.opts({px:.8});
  const returned=measure(normal,await wl.pixels(.42));
  return {reference,samples,returned,levels,errors:wl.renderer.errors,trap:wl.trap};
}
// Move through a short dolly at each pose. Subtract the full-detail frame
// at that exact pose before measuring change. This includes shading and
// sampling error as well as geometry changes, unlike the fixed-pose sweep.
async function travel(view,n,walk=false) {
  window.routeFrames=61;
  at(30,view);
  const {meta,f32,i32}=wl.prog, addr=k=>meta.state['main.'+k].addr>>2;
  const eye=addr('here'), x=f32[eye],z=f32[eye+2],yaw=f32[addr('heading')];
  const samples=[],control=[];
  const {stats,opts}=meta.layout;
  // Count the camera, all shadow cascades and the mirrored view. These
  // are selected triangles, independent of the renderer's pass cache.
  function selected(){
    const triangles=[];
    for(let j=0;j<stats.words;j+=4)triangles.push(i32[(stats.addr>>2)+j+1]);
    return {triangles,px:f32[(opts.addr>>2)+3]};
  }
  if(walk)window.routeFrames=n+1;
  let last;
  for(let i=0;i<=n;i++){
    if(walk)at(i,view);
    else{
      const d=i/n-0.5;
      f32[eye]=x+d*Math.sin(yaw);
      f32[eye+2]=z-d*Math.cos(yaw);
      wl.step(1);
    }
    wl.opts({lod:0});
    const ref=await wl.pixels(.42);
    if(walk&&i%24===0){
      // For periodic cuts, also audit full-detail culling against the
      // unculled image of that very frame. Both comparisons keep the sky
      // and simulation clock constant.
      wl.opts({cull:0});
      const all=await wl.pixels(.42);
      wl.opts({cull:1});
      let changed=0,max=0;
      for(let j=0;j<ref.length;j+=4){
        const d=Math.max(Math.abs(ref[j]-all[j]),Math.abs(ref[j+1]-all[j+1]),Math.abs(ref[j+2]-all[j+2]));
        max=Math.max(max,d);if(d>16)changed++;
      }
      control.push({i,changed,max});
    }
    wl.opts({lod:1,px:.8});
    const data=await wl.pixels(.42);
    // Overwrite each old residual after measuring it. A full journey
    // should allocate a single signed framebuffer for these deltas.
    const delta=last??new Int16Array(data.length);
    let changed=0,sum=0,motion=0;
    for(let j=0;j<data.length;j+=4) {
      let peak=0;
      for(let k=j;k<j+3;k++){
        const v=data[k]-ref[k];
        if(last){
          const error=Math.abs(v-last[k]);
          peak=Math.max(peak,error);
          motion+=error;
        }
        delta[k]=v;
        sum+=Math.abs(v);
      }
      if(peak>16)changed++;
    }
    if(last)samples.push({changed,mae:sum*4/(3*data.length),motion:motion*4/(3*data.length),...selected()});
    last=delta;
  }
  return {samples,control,errors:wl.renderer.errors,trap:wl.trap};
}
const moving=journey||process.argv[6]==='travel';
const result={date:new Date().toISOString(),hashes:{},size,steps:+steps,mode:journey?'journey':moving?'travel':'sweep'};
try {
  for(const [name,file] of Object.entries({base,current})) {
    result.hashes[name]=createHash('sha256').update(readFileSync(file)).digest('hex');
    const page=await b.page(pathToFileURL(file).href+'?manual=1&size='+size);
    await page.ready(45000);
    const adapter=await page.ev('wl.renderer.info');
    assert.equal(adapter.fallback,false);
    result.adapter??=adapter;
    assert.deepEqual(adapter,result.adapter);
    await page.ev(`window.at=${at};window.sweep=${moving?travel:sweep};true`);
    result[name]={};
    for(const view of views){
      const d=await page.ev(`sweep('${view}',${+steps},${journey})`,journey?240000:90000);
      assert.equal(d.trap,null);assert.deepEqual(d.errors,[]);if(!moving)assert.equal(d.returned.mae,0);
      result[name][view]=d;
      console.error(name,view,Math.max(...d.samples.map(x=>x.changed)),d.reference?.mae.toFixed(3)??'');
    }
    assert.equal(await page.ev('wl.prog.sections.detail?.stats.failed??0'),0);
    assert.deepEqual(page.errors(),[]);
  }
  console.log(JSON.stringify(result));
} finally {await b.close();}
