// Measure browser animation callbacks under load. Never block the next frame
// on GPU timestamps or a queue fence. This cannot measure panel scanout.
import {launch} from './browser.mjs';
import {at} from './nightport-view.mjs';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const [base,current,route,size='1920x1080',count='480']=process.argv.slice(2);
const [width,height]=size.split('x').map(Number);
const n=Number(count);
assert.ok(['route','orbit','zoom','cuts'].includes(route)&&Number.isInteger(n)&&n>=120&&n<=1800);
const report={route,size,n,gpuScope:'Renderer timestamps. Use profile-passes.mjs for a common start/end across versions.',when:new Date().toISOString(),sha:{},runs:[],
  columns:['interval_ms','cpu_ms','queue_ms','texture_bytes','draw','new_textures','callback_interval_ms','geometry_uploaded','geometry_capacity','geometry_rebuilds','geometry_live']};

async function run(route,n){
  const r=wl.renderer,q=r.device.queue;
  const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  window.routeFrames=n;
  const cuts=['city','canopy','gate','bridge','stall','orbit','route'];
  const zoom=route==='zoom';
  const push=(kind,dx,dy)=>wl.push('pointer',kind,0,0,dx,dy,0);
  if(zoom)push(1,0,0);
  const rows=[],warm=36;
  let prior=await next(),last=performance.now(),creates=0;
  const create=GPUDevice.prototype.createTexture;
  GPUDevice.prototype.createTexture=function(...args){creates++;return create.apply(this,args)};
  try{
    for(let i=-warm;i<n;i++){
      const {uploaded,rebuilds}=r.geometry;
      const t=await next();
      if(i===0)r.gpuTimes.length=0;
      creates=0;
      const start=performance.now();
      if(zoom){
        // A smooth 4s dolly through the sampling thresholds, plus a slower turn.
        const d=i=>Math.max(0,i)*2*Math.PI/240;
        push(3,0,5.1*(Math.cos(d(i))-Math.cos(d(i-1))));
        push(0,0.33*(Math.sin(d(i)*0.5)-Math.sin(d(i-1)*0.5)),0);
        wl.step(1);
      }else at(i,route==='cuts'?cuts[Math.floor(Math.max(i,0)/12)%cuts.length]:route);
      const drawn=wl.frame(.42);
      const cpu=performance.now()-start;
      if(i>=0){
        const row=[t-prior,cpu,null,0,+drawn,creates,start-last,r.geometry.uploaded-uploaded,r.geometry.capacity,r.geometry.rebuilds-rebuilds,r.geometry.active];
        rows.push(row);
        q.onSubmittedWorkDone().then(()=>row[2]=performance.now()-start);
        for(const m of Object.values(wl.textures?.stats??{}))row[3]+=(m.bytes??0)+(m.auxBytes??0);
      }
      prior=t;last=start;
    }
    await q.onSubmittedWorkDone();
    await next();
    return {rows,gpu:r.gpuTimes,errors:r.errors,trap:wl.trap,hash:wl.hash(),adapter:r.info};
  }finally{GPUDevice.prototype.createTexture=create;}
}

const b=await launch({width,height,flags:['--disable-dawn-features=timestamp_quantization']});
try{
  let hash;
  for(const version of ['base','current','current','base']){
    const path=version==='base'?base:current;
    report.sha[version]=createHash('sha256').update(readFileSync(path)).digest('hex');
    const page=await b.page(pathToFileURL(path).href+'?manual=1&size='+size);
    await page.ready(45000);
    await page.settle();
    const result=await page.ev(`window.at=${at};(${run})('${route}',${n})`,180000);
    assert.equal(result.adapter.fallback,false);
    assert.deepEqual([...result.errors,...page.errors()],[]);
    assert.equal(result.trap,null);
    hash??=result.hash;
    assert.equal(result.hash,hash);
    assert.ok(result.rows.every(row=>row[2]!==null && row[7]>=0 && row[8]>=row[10] && row[9]>=0));
    report.runs.push({version,...result});
    console.error(route,version,result.rows.filter(row=>row[0]>25).length,'intervals >25ms',result.gpu.length,'timestamps');
    await page.ev('wl.renderer.destroy()');
    await page.close();
  }
  console.log(JSON.stringify(report));
}finally{await b.close()}
