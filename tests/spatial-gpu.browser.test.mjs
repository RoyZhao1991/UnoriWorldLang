import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {build} from './util.mjs';
import {harness} from './compute-harness.mjs';

const source=readFileSync(new URL('spatial-gpu.wl',import.meta.url),'utf8');
const lanes=67,frames=6;

// Independent binary64 reference. Rotating both solids by a cyclic
// permutation leaves area, normal widths and transfer invariant. The
// solid B has surface 3.25, half-width 1/4 and a 1 by 3/4 contact face.
// Use series/parallel current division instead of eliminating node values.
function thermal(lane,frame){
  const pose=lane<7||lane===55?lane%2:(lane+frame*3)%10;
  const kind=[3,3,0,1,2,4,5,3,3,3][pose];
  const area=kind===3?(1-(lane+frame)%4/8)*(pose===1 ? .5 : .75):0;
  const source=[1,2,3,3,2,1][frame];
  const code=[0,0,0,0,0,8,8,source===3?0:9,11,10][pose];
  const k=(1+(lane+5*frame)%8)/2;
  const law=area&&pose!==7&&pose!==9?1+lane%2:0;
  const auto=law?area/(.25+.25/k+lane%2/8):0;
  const gain=code&&code!==11?0:[auto,.75*auto,0,1.25,.75*auto,auto][frame];
  const meta=[kind,law,source,area,auto,gain];
  if(code)return [0,0,0,code,...meta,0,0];
  const film=2+lane%3,ha=film*(6-area),hb=film*(3.25-area),watts=6+lane%11;
  const branch=gain===0?0:1/(1/gain+1/hb);
  const flow=watts*branch/(ha+branch),direct=watts-flow;
  const ambient=lane===55&&[2,3].includes(frame)?2**24:16;
  const a=ambient+direct/ha,b=ambient+flow/hb;
  // Reject total loss of a nonzero load after rounding the physical
  // quantities. Algebraically cancelling the reference hides this case.
  if(Math.fround(a)===ambient&&Math.fround(b)===ambient)
    return [0,0,0,4,...meta,0,watts];
  return [a,b,flow,code,...meta,direct,0];
}

function checkBalance(row,lane,where){
  const [a,b,flow,status,,,,area,,gain,direct,residual]=row;
  if(status)return 0;
  const q=6+lane%11,film=2+lane%3;
  const seam=gain*(a-b);
  const error=Math.max(Math.abs(seam+film*(6-area)*(a-16)-q),
    Math.abs(film*(3.25-area)*(b-16)-seam));
  assert.ok(Math.abs(error-residual)<=2e-6,where+' reported '+residual+' vs rounded balance '+error);
  assert.ok(Math.abs(flow+direct-q)<=4e-5,where+' power mismatch');
  return error;
}

// Only a scalar unknown in the incidence plane. Apply Snell's law at
// both interfaces and bisect incidence angle for the prescribed span.
// The middle segment's reverse orientation gives positive momentum.
function optical(lane,frame){
  const j=lane+frame*19;
  if(j%17<2)return [0,0,0,0,0,0,0,2];
  const x=(j%5-2)/8,y=(j%7-3)/8,dx=(j%13-6)*.375,dy=(j%11-5)*.375;
  const span=Math.hypot(dx,dy),ux=span?dx/span:0,uy=span?dy/span:0;
  const n=(9+j%7)/8,h=(3+j%6)/8;
  const travel=(a,index,depth)=>depth*Math.tan(Math.asin(Math.sin(a)/index));
  let lo=0,hi=Math.PI/2;
  for(let it=0;it<64;it++){
    const a=(lo+hi)/2,d=.75*Math.tan(a)+travel(a,n,h)+travel(a,1.375,.875);
    if(d<span)lo=a;else hi=a;
  }
  const a=(lo+hi)/2,entry=.75*Math.tan(a),exit=span-travel(a,1.375,.875);
  return [x+ux*entry,y+uy*entry,x+ux*exit,y+uy*exit,ux*Math.sin(a),uy*Math.sin(a),0,0];
}

function wasm(){
  const c=build(source,{portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.proof.ok,true);
  const world=instantiate(c);
  world.init();
  const {api}=ports(world);
  return (lane,frame)=>{
    const heat=[],rays=[];
    for(let k=0;k<3;k++){
      api.write({sampleIndex:lane+k*lanes,sampleFrame:frame});
      world.tick();
      const r=api.read();
      heat.push(...r.heatCPU);
      if(k<2)rays.push(...r.rayCPU);
    }
    return {heat,rays};
  };
}

function sample(buffer,lane,rows){
  assert.equal(buffer.length,lanes*4*rows);
  const result=[];
  for(let row=0;row<rows;row++){
    const start=4*(lane+row*lanes);
    result.push(...buffer.slice(start,start+4));
  }
  return result;
}

// Zero tolerance for all statuses, provenance, geometry and fail-closed
// physical outputs. A rejected loss of precision must report the lost load.
function compare(record,actualCPU,actualGPU,reference,labels,bounds,where){
  for(const [i,label] of labels.entries()){
    const cpu=actualCPU[i],gpu=actualGPU[i],ref=reference[i];
    if(label==='residual')assert.ok(cpu>=0&&gpu>=0,where);
    const error=[Math.abs(cpu-ref),Math.abs(gpu-ref),Math.abs(cpu-gpu)];
    assert.ok(error.every(e=>e<=bounds[i]),JSON.stringify({where,label,cpu,gpu,ref,error}));
    const max=record[label]??=[0,0,0];
    error.forEach((v,k)=>max[k]=Math.max(max[k],v));
  }
}
const heatLabels=['temperature','temperature','flux','status','kind','law','source','area','gain','gain','flux','residual'];
const rayLabels=['position','position','position','position','momentum','momentum','residual','status'];
const count=(hist,key)=>hist[key]=(hist[key]??0)+1;

test('Wasm and WebGPU: inferred moving contacts, rule restoration and coupled multilayer rays against independent physics',async t=>{
  const cpu=wasm(),run=await harness(t);
  await run(source,async(page,read)=>{
    const info=await page.ev('wl.renderer.info');
    assert.equal(info.fallback,false);
    const report={
      sha256:createHash('sha256').update(source).digest('hex'),info,frames,lanes,
      workgroupSize:64,dispatchLengths:{heat:lanes*3,rays:lanes*2},
      errors:['Wasm vs reference','WebGPU vs reference','Wasm vs WebGPU'],
      heat:{status:{},kind:{},maxAbs:{},maxRoundedImbalance:0},
      rays:{status:{},maxAbs:{}},restoration:[],precision:[]
    };
    for(let frame=0;frame<frames;frame++){
      await page.ev('wl.world.compute.tick(1/60);0');
      const heat=await read('heat'),rays=await read('rays');
      for(let lane=0;lane<lanes;lane++){
        const where='frame '+frame+' lane '+lane;
        const c=cpu(lane,frame),h=thermal(lane,frame),r=optical(lane,frame);
        const gh=sample(heat,lane,3),gr=sample(rays,lane,2);
        const eps=h[3]?0:8e-6;
        compare(report.heat.maxAbs,c.heat,gh,h,heatLabels,
          [eps,eps,eps,0,0,0,0,0,2e-6,2e-6,eps,h[3]?0:4e-5],where+' thermal');
        report.heat.maxRoundedImbalance=Math.max(report.heat.maxRoundedImbalance,
          checkBalance(c.heat,lane,where+' CPU'),checkBalance(gh,lane,where+' GPU'));
        compare(report.rays.maxAbs,c.rays,gr,r,rayLabels,
          r[7]?Array(8).fill(0):[2e-5,2e-5,2e-5,2e-5,2e-5,2e-5,2e-5,0],where+' optical');
        count(report.heat.status,gh[3]);count(report.heat.kind,gh[4]);count(report.rays.status,gr[7]);
        if(lane===0)report.restoration.push({frame,source:gh[6],area:gh[7],automatic:gh[8],gain:gh[9],watts:gh[2]});
        if(lane===55)report.precision.push({frame,status:gh[3],residual:gh[11]});
      }
    }
    assert.deepEqual(report.restoration.map(r=>r.source),[1,2,3,3,2,1]);
    assert.deepEqual(report.precision.map(r=>r.status),[0,0,4,4,0,0]);
    assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
    t.diagnostic(JSON.stringify(report));
    if(process.env.WL_SPATIAL_GPU_REPORT)
      writeFileSync(process.env.WL_SPATIAL_GPU_REPORT,JSON.stringify(report,null,2)+'\n');
  });
});
