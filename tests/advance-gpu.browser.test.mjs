import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {ports} from '../runtime/ports.js';
import {instantiate} from '../wl.mjs';
import {digest} from './scatter-beam.mjs';

const file=new URL('./advance-gpu.wl',import.meta.url);
const count=67,frames=45;
const zero=()=>Array.from({length:count},()=>[0,0,0,0]);
const row=(buffer,j)=>buffer.slice(4*j,4*j+4);

// A unit square and its 45-degree turn form a regular octagon. Work in
// temperature rises, independently solve the simultaneous two-by-two
// balance by determinants, and cross-check the net physical energy.
function solve([a,b],j,t){
  const stage=(j+t)%7;
  const area=[2,3].includes(stage)?0:[1,4].includes(stage)?2*(Math.SQRT2-1):1;
  const g=stage===4?0:2*area,film=(6-area)/8,q=t%11<7?1+j%5:0;
  const x=64+film+g,y=128+film+g,l=64*a+q,r=128*b,det=x*y-g*g;
  const p=(y*l+g*r)/det,s=(x*r+g*l)/det;
  return [p,s,g*(p-s),area,q,film];
}
function assess(record,v,d,exact,prior,frame,j,side){
  const [x,y,lo,hi]=v,[current,patch,residual,code]=d;
  const base=j===0?1048576:j%8*4;
  const a=x-base+lo,b=y-base+hi;
  const [p,s,w,area,q,film]=exact;
  const err={temp:Math.max(Math.abs(a-p),Math.abs(b-s)),flow:Math.abs(w-current),area:Math.abs(patch-area),
    energy:Math.abs(64*((a-prior[0])+2*(b-prior[1]))+film*(a+b)-q),residual};
  const detail=()=>JSON.stringify({frame,j,side,v,d,exact,prior,err});
  assert.equal(code,0,detail());
  assert.ok(err.temp<1e-5&&err.flow<1e-5&&err.area<1e-6&&err.energy<2e-5&&residual>=0&&residual<2e-5,detail());
  for(const [k,n] of Object.entries(err))record[k]=Math.max(record[k]??0,n);
  return [a,b];
}

test('implicit advance on hardware GPU retains high and low words during repeated contact changes',async t=>{
  const c=compile(file.pathname,{portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
  const w=instantiate(c);w.init();
  const {api}=ports(w),run=await harness(t);
  await run(file,async(page,read)=>{
    const info=await page.ev('wl.renderer.info');
    assert.equal(info.fallback,false);
    const result={source:digest(readFileSync(file)),frames,lanes:count,info,wasm:{},gpu:{},first:null,last:null};
    const reference=zero(),state=zero(),priorWasm=zero(),priorGPU=zero();
    for(let t=0;t<frames;t++){
      await page.ev('wl.world.compute.tick(1/60);0');
      const data=await read('memory');
      for(let j=0;j<count;j++){
        const expected=solve(reference[j],j,t);reference[j]=expected;
        api.write({lane:j,sample:t,prior:state[j]});w.tick();
        const {values,diagnostic}=api.read();
        priorWasm[j]=assess(result.wasm,values,diagnostic,expected,priorWasm[j],t,j,'Wasm');
        state[j]=values;
        const v=row(data,j),d=row(data,count+j);
        priorGPU[j]=assess(result.gpu,v,d,expected,priorGPU[j],t,j,'GPU');
        if(j===0){
          const trace={reference:expected.slice(0,2),wasm:values,gpu:v};
          if(!t)result.first=trace;
          result.last=trace;
        }
      }
    }
    assert.equal(result.first.gpu[0],1048576);
    assert.ok(result.first.gpu[2]>0&&result.last.gpu[0]>1048576);
    assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
    t.diagnostic(JSON.stringify(result));
    if(process.env.WL_ADVANCE_REPORT)writeFileSync(process.env.WL_ADVANCE_REPORT,JSON.stringify(result,null,2)+'\n');
  });
});

test('a driven capacitor discharges its sub-ULP component through the selected law on hardware',async t=>{
  const run=await harness(t);
  await run(new URL('./transient-charge/decay.wl',import.meta.url),async(page,read)=>{
    assert.equal(await page.ev('wl.renderer.info.fallback'),false);
    for(let t=0;t<=20;t++){
      await page.ev('wl.world.compute.tick(1/60);0');
      const q=await read('charge');
      for(let i=0;i<68;i++){
        const [hi,lo,residual,status]=row(q,i);
        const base=(i%4<2?1:-1)*2**24,tail=i%8<4?.5:-.5;
        assert.equal(status,0);
        assert.equal(residual,0);
        assert.equal(hi,i%2===0?base:base/2**t);
        assert.equal(lo,tail/2**t);
      }
    }
    assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
    t.diagnostic(JSON.stringify({decay:true,frames:21,lanes:68,absoluteFinalCarry:.5/2**20}));
  });
});
