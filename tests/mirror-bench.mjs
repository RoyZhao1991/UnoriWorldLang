// Run alone on a hardware adapter. Measure the actual new optical workload.
// No ratios between paths: unlike the geometry A/B they render different pixels.
import {join} from 'node:path';
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs';
import {cpus,tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
import {launch,stats} from './browser.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const instrument=process.argv.includes('--instrument');
const medium=process.argv.includes('--medium');
const solstice=process.argv.includes('--solstice');
const syzygy=process.argv.includes('--syzygy');
assert.ok([medium,instrument,solstice,syzygy].filter(Boolean).length<=1);
const artwork=instrument?'periscope':solstice?'solstice':syzygy?'syzygy':null;
const faces={periscope:7126,solstice:868,syzygy:12108,medium:6,chain:8,layers:8};
const cfg={warmup:12,frames:100,batch:4};
const report={...cfg,host:cpus()[0].model,node:process.version,
  scope:'ms/frame to CPU submission and GPU queue completion including WL input, tick, view and scene upload. No vsync, readback or presentation. Same hardware, different scenes, no relative speed claim. Each tail statistic for groups is for group time divided by four.',
  runs:[]};
function metrics(list){
  const a=list.slice().sort((a,b)=>a-b),n=a.length;
  assert.ok(a.every(x=>x>=0&&Number.isFinite(x)));
  return {n,mean:a.reduce((a,b)=>a+b,0)/n,median:(a[n>>1]+a[(n-1)>>1])/2,p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
}
async function measure({width,height,mode,triangles,warmup,frames,batch,round}){
  const canvas=document.querySelector('canvas'),q=wl.renderer.device.queue,c=wl.world.cinema.stats;
  const check=(v,e)=>{if(!v)throw Error(e);};
  const verify=()=>{
    check(canvas.width===width&&canvas.height===height&&wl.renderScale===1,'unexpected native size');
    check(!wl.trap&&!wl.lost&&!wl.renderer.errors.length,'device error');
    check(c.rayTriangles===triangles,'unexpected geometry '+c.rayTriangles);
  };
  const {adapter}=wl.world.metrics();
  check(adapter.fallback===false&&!/swiftshader|llvmpipe/i.test(JSON.stringify(adapter)),'hardware adapter required');
  const draw=i=>{
    const phase=.071*i;
    if(mode==='medium')wl.io.write({animate:false,tilt:.29+.16*Math.sin(phase),slide:.8*Math.cos(phase)});
    else if(mode==='chain'||mode==='layers')wl.io.write(mode==='chain'?{animate:false,shift:.33*Math.sin(phase),rail:.19*Math.cos(phase)}:
      {slide:.54*Math.sin(phase),orange:.62+.22*Math.cos(phase)});
    check(!wl.step(1)&&wl.frame(0),'frame skipped');
  };
  const samples={};
  for(const size of round?[batch,1]:[1,batch]){
    for(let i=-warmup;i<0;i++)draw(i);
    await q.onSubmittedWorkDone();
    verify();
    const start=wl.world.metrics().frames,builds=c.rayBuilds,submitted=[],completed=[];
    for(let i=0;i<frames;i+=size){
      const t=performance.now();
      for(let k=0;k<size;k++)draw(i+k);
      const b=performance.now();
      await q.onSubmittedWorkDone();
      const end=performance.now();
      submitted.push((b-t)/size);completed.push((end-t)/size);
    }
    verify();
    check(wl.world.metrics().frames-start===frames&&c.rayBuilds-builds===frames,'unexpected number of frames or geometry uploads');
    samples[size]={submitted,completed};
  }
  const m=wl.world.metrics();
  return {samples,adapter,browser:navigator.userAgent,firstFrameMs:wl.firstFrameMs,gpuKnownBytes:m.gpuKnownBytes,
    geometryHostBytes:m.geometryHostBytes,wasmMemory:m.wasmBytes,jsHeapBytes:m.jsHeapBytes,rayCacheBytes:c.rayCacheBytes};
}
const dir=mkdtempSync(join(tmpdir(),'wl-optical-'));
try{
  for(const [width,height] of artwork?[[1280,720],[1920,1080]]:[[640,360],[1920,1080]]){
    const browser=await launch({width,height,developer:false});
    try{
      for(const round of [0,1])for(const mode of artwork?[artwork]:medium?['medium']:round?['layers','chain']:['chain','layers']){
        const file=join(dir,mode+'.html'),source=artwork?'examples/'+mode+'/main.wl':'acceptance/07/mirror-'+mode+'.wl',path=join(ROOT,source);
        const start=performance.now(),c=compile(path,{portable:true,verify:validate}),compileAndVerifyMs=performance.now()-start;
        assert.ok(c.proof.ok);assert.equal(c.meta.universe.adaptive,false);
        const html=webPage(c);
        writeFileSync(file,html);
        const options={...cfg,width,height,mode,round,triangles:faces[mode]};
        const p=await browser.page(pathToFileURL(file).href+'?manual=1&quality=native&size='+width+'x'+height);
        try{
          await p.ready(45000);await p.settle();
          const row=await p.ev('('+measure.toString()+')('+JSON.stringify(options)+')',120000);
          assert.deepEqual(p.errors(),[]);
          if(report.runs.length)assert.deepEqual(row.adapter,report.runs[0].adapter);
          const image=await p.pixels(0),proof=stats(image);
          assert.equal(image.length,width*height*4);assert.ok(proof.std>8&&proof.colours>15);
          const hash=digest(image),other=report.runs.find(r=>r.mode===mode&&r.width===width);
          if(round)assert.equal(hash,other.imageSHA256);
          report.runs.push({...options,source,sourceSHA256:digest(readFileSync(path)),wasmSHA256:digest(c.wasm),wasmBytes:c.wasm.byteLength,
            compileAndVerifyMs,htmlBytes:Buffer.byteLength(html),htmlSHA256:digest(html),imageSHA256:hash,proof,...row});
          console.error(width,round,mode,metrics(row.samples[1].completed));
        }finally{await p.close();}
      }
    }finally{await browser.close();}
  }
}finally{rmSync(dir,{recursive:true,force:true});}
report.time=new Date().toISOString();
report.summary=[];
for(const {width,height,mode} of report.runs.filter(r=>!r.round))for(const batch of [1,cfg.batch]){
  const rows=report.runs.filter(r=>r.width===width&&r.mode===mode);
  const stat=k=>metrics(rows.flatMap(r=>r.samples[batch][k]));
  report.summary.push({width,height,mode,batch,completed:stat('completed'),submitted:stat('submitted')});
}
console.log(JSON.stringify(report,null,2));
