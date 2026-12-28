// Unchanged full-quality draws. Tag each pipeline by its WGSL entry point,
// and use beginning/end timestamps on each recorded pass. The query resolve
// and validation readbacks are separate from the measured submission.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {mkdirSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {frame} from '../grazing-replay.mjs';
import {digest,openPages} from '../scatter-beam.mjs';
import {build} from '../fold-flux/build.mjs';
import {archive} from './editions.mjs';

function annotate(){
  const names=globalThis.pipelineNames=new WeakMap();
  for(const kind of ['Render','Compute'])for(const suffix of ['','Async']){
    const key='create'+kind+'Pipeline'+suffix,proto=GPUDevice.prototype;
    const create=proto[key];
    proto[key]=function(desc){
      const p=create.call(this,desc);
      const tag=x=>names.set(x,(desc.fragment??desc.compute??desc.vertex).entryPoint??'main');
      if(suffix)p.then(tag,()=>{});else tag(p);
      return p;
    };
  }
}
async function profile(n){
  const render=wl.renderer,dev=render.device,queue=dev.queue;
  if(!dev.features.has('timestamp-query'))throw Error('timestamp-query unavailable');
  if(wl.step(1)||!wl.frame(0))throw Error('warmup');
  await queue.onSubmittedWorkDone();
  const G=GPUBufferUsage,size=1024;
  const querySet=dev.createQuerySet({type:'timestamp',count:size/8});
  const resolved=dev.createBuffer({size,usage:G.QUERY_RESOLVE|G.COPY_SRC});
  const staging=dev.createBuffer({size,usage:G.MAP_READ|G.COPY_DST});
  const restore=[],samples=[];
  let order=[];
  const names=new WeakMap();
  function hook(p,k,wrap){const orig=p[k];restore.push(()=>p[k]=orig);p[k]=wrap(orig);}
  try{
    for(const kind of ['Render','Compute']){
      hook(GPUCommandEncoder.prototype,'begin'+kind+'Pass',begin=>function(desc={}){
        const i=order.length*2;
        const timestampWrites={querySet,beginningOfPassWriteIndex:i,endOfPassWriteIndex:i+1};
        const pass=begin.call(this,{...desc,timestampWrites});
        const tags=new Set();
        order.push(tags);names.set(pass,tags);
        return pass;
      });
      hook(globalThis['GPU'+kind+'PassEncoder'].prototype,'setPipeline',set=>function(pipe){
        names.get(this)?.add(pipelineNames.get(pipe)??'unknown');
        return set.call(this,pipe);
      });
    }
    for(let i=0;i<n;i++){
      order=[];
      const start=performance.now();
      if(wl.step(1)||!wl.frame(0))throw Error('failed frame');
      const cpu=performance.now()-start;
      await queue.onSubmittedWorkDone();
      const wall=performance.now()-start;
      const enc=dev.createCommandEncoder(),count=order.length*2;
      enc.resolveQuerySet(querySet,0,count,resolved,0);
      enc.copyBufferToBuffer(resolved,0,staging,0,count*8);
      queue.submit([enc.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      const t=new BigUint64Array(staging.getMappedRange());
      const passes=order.map((tags,j)=>({tags:[...tags],
        start:Number(t[2*j]-t[0])/1e6,end:t[2*j+1]===0n?null:Number(t[2*j+1]-t[0])/1e6}));
      staging.unmap();
      samples.push({passes,cpu,wall,state:wl.hash()});
    }
  }finally{
    for(const f of restore)f();
    staging.destroy();resolved.destroy();querySet.destroy();
  }
  return {samples,ua:navigator.userAgent};
}
const [mode='--audit',dir=archive,...widths]=process.argv.slice(2);
assert.ok(mode==='--run'||mode==='--audit');
const {page,info}=build('triptych',9);
const traced=page.replace('<head>','<head><script>('+annotate+')()</script>');
assert.notEqual(page,traced);
for(const w of widths.length?widths.map(Number):[1920,3840]){
  const file=join(dir,'passes-'+w+'.json');
  const header={w,info,page:digest(traced),probe:digest(profile.toString()+frame.toString())};
  if(mode==='--run'){
    mkdirSync(dir,{recursive:true});
    assert.ok(!existsSync(file));
    await openPages(w,{traced},async open=>open('traced',async p=>{
      const values=await p.ev('('+profile+')(4)',150000);
      const capture=await p.ev('('+frame+')(0,'+w+')',90000);
      writeFileSync(file,JSON.stringify({header,capture,...values})+'\n',{flag:'wx'});
    }));
  }
  const {header:h,capture,samples}=JSON.parse(readFileSync(file));
  assert.deepEqual(h,header);assert.equal(samples.length,4);
  assert.equal(capture.ticks,5);assert.equal(capture.faces,40);
  assert.ok(!capture.adapter.fallback);
  const native=join(dir,'native-'+w+'.json');
  if(existsSync(native)){
    const run=JSON.parse(readFileSync(native)).runs.find(x=>x.id==='guided');
    assert.deepEqual(capture,run.capture);
    assert.equal(samples.at(-1).state,capture.state);
  }
  for(const {passes,cpu,wall} of samples){
    assert.ok(wall>0&&cpu>=0&&wall>=cpu);
    // Metal can leave the end timestamp unwritten on empty passes.
    // Tiled passes overlap. Report the transport window inside the
    // whole frame span, never add overlapping intervals.
    assert.ok(passes.every(p=>p.start>=0&&(p.end===null?!p.tags.length:p.end>=p.start)));
    const light=passes.filter(p=>p.tags.includes('transport'));
    assert.equal(light.length,1);
    const [transport]=light;
    const ms=transport.end-transport.start,gpu=passes.at(-1).end;
    assert.ok(ms>0&&gpu>=ms);
    console.log(JSON.stringify({w,wall,cpu,gpu,transportMs:ms,spanFraction:ms/gpu}));
  }
}
