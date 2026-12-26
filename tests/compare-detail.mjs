// Hold the simulation, camera, lighting and raster dimensions fixed. Vary
// only the screen-error budget, so camera motion cannot hide an LOD jump.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {at} from './nightport-view.mjs';

const [base,current,steps='80',size='960x540']=process.argv.slice(2);
assert.ok(base && current && +steps>0 && +steps<=500);
const [width,height]=size.split('x').map(Number);
const b=await launch({width,height,developer:false});
const views=['city','stall','canopy','bridge','gate','route','close','orbit'];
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
async function travel(view,n) {
  window.routeFrames=61;
  at(30,view);
  const {meta,f32}=wl.prog, addr=k=>meta.state['main.'+k].addr>>2;
  const eye=addr('here'), x=f32[eye],z=f32[eye+2],yaw=f32[addr('heading')];
  const samples=[];
  let last;
  for(let i=0;i<=n;i++){
    const d=i/n-0.5;
    f32[eye]=x+d*Math.sin(yaw);
    f32[eye+2]=z-d*Math.cos(yaw);
    wl.step(1);
    wl.opts({lod:0});
    const ref=await wl.pixels(.42);
    wl.opts({lod:1,px:.8});
    const data=await wl.pixels(.42);
    const delta=new Int16Array(data.length);
    let changed=0,sum=0;
    for(let j=0;j<data.length;j+=4) {
      let peak=0;
      for(let k=j;k<j+3;k++){
        delta[k]=data[k]-ref[k];
        if(last)peak=Math.max(peak,Math.abs(delta[k]-last[k]));
        sum+=Math.abs(delta[k]);
      }
      if(peak>16)changed++;
    }
    if(last)samples.push({changed,mae:sum*4/(3*data.length)});
    last=delta;
  }
  return {samples,errors:wl.renderer.errors,trap:wl.trap};
}
const moving=process.argv[6]==='travel';
const result={size,steps:+steps,mode:moving?'travel':'sweep'};
try {
  for(const [name,file] of Object.entries({base,current})) {
    const page=await b.page(pathToFileURL(file).href+'?manual=1&size='+size);
    await page.ready(45000);
    await page.ev(`window.at=${at};window.sweep=${moving?travel:sweep};true`);
    result[name]={};
    for(const view of views){
      const d=await page.ev(`sweep('${view}',${+steps})`,90000);
      assert.equal(d.trap,null);assert.deepEqual(d.errors,[]);if(!moving)assert.equal(d.returned.mae,0);
      result[name][view]=d;
      console.error(name,view,Math.max(...d.samples.map(x=>x.changed)),d.reference?.mae.toFixed(3)??'');
    }
    assert.deepEqual(page.errors(),[]);
  }
  console.log(JSON.stringify(result));
} finally {await b.close();}
