// Warm CPU only. This does not time shaders, final images, or a GPU.
import assert from 'node:assert/strict';
import {cpus} from 'node:os';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT} from './util.mjs';

const samples=Number(process.env.SAMPLES??101),frames=120;
assert.ok(Number.isInteger(samples)&&samples>=5&&samples<=1000);
const report={
  cpu:cpus()[0].model,node:process.version,samples,frames,
  units:'microseconds per input + tick + view averaged over one 120-frame cycle',
  width:3840,height:2160,warmup:6,
  scope:'CPU only. No renderer, GPU, readback or presentation. 07.06 compares two exact culling paths. 07.07 and 07.08 compare optimizer modes on CPU probes and draw submission.',
  results:{}
};
const poses=Array.from({length:frames},(_,i)=>i*2*Math.PI/frames);
const controls={
  '07.06':a=>({center:[25.6*Math.cos(a),7.2*Math.sin(a*3)],offset:.5*Math.sin(a)}),
  '07.07':a=>({metres:25000+24995*Math.cos(a),pitch:.07+.25*Math.sin(a),probe:[.3*Math.sin(a),.2*Math.cos(a)]}),
  '07.08':a=>({metres:8*2**(3*Math.cos(a)),shift:[.3*Math.sin(a),.5*Math.cos(a)],pixels:2160,probe:[Math.sin(a),Math.cos(a)]})
};
function summary(values){
  const sorted=values.slice().sort((x,y)=>x-y);
  const q=f=>sorted[Math.ceil(values.length*f)-1];
  return {median:q(.5),p95:q(.95),p99:q(.99),values};
}
for(const [id,config] of Object.entries(controls)){
  const lattice=id==='07.06';
  const inputs=poses.map(config);
  const file=join(ROOT,'acceptance','07',id+'.wl');
  function instance(control){
    const c=compile(file,{release:true,opt:lattice||!control});
    const p=instantiate(c);
    p.init();
    const {api}=ports(p);
    if(lattice)api.write({fullScan:control});
    const offset=name=>c.meta.layout[name].addr>>2;
    const run=input=>{api.write(input);p.tick();p.view(0,report.width,report.height);};
    function capture(){
      const frame=offset('frame'),start=offset('lights'),count=p.f32[frame+39];
      return {outputs:api.read(),camera:p.f32.slice(frame,frame+40),lights:p.f32.slice(start,start+count*8)};
    }
    const measure=()=>{
      const t=performance.now();
      for(let k=0;k<frames;k++)run(inputs[k]);
      return (performance.now()-t)*1000/frames;
    };
    return {run,capture,measure,values:[],wasmBytes:c.wasm.length,memoryBytes:p.i32.byteLength};
  }
  const a=instance(true),b=instance(false);
  for(const input of inputs){
    a.run(input);b.run(input);
    assert.deepEqual(a.capture(),b.capture());
  }
  for(let i=-report.warmup;i<samples;i++)for(const v of i%2?[a,b]:[b,a]){
    const elapsed=v.measure();
    if(i>=0)v.values.push(elapsed);
  }
  const result=v=>({wasmBytes:v.wasmBytes,memoryBytes:v.memoryBytes,...summary(v.values)});
  const before=result(a),after=result(b);
  report.results[id]={control:lattice?'fullScan':'-O0',candidate:lattice?'bounded':'optimized',
    identicalFrames:frames,before,after,medianRatio:before.median/after.median};
}
console.log(JSON.stringify(report,null,2));
