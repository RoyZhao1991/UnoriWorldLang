import test from 'node:test';
import {writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {harness} from './compute-harness.mjs';

// Each lane changes both its network and its imposed boundary/source data.
// Two vec4 records per lane exercise a partial final dispatch group.
const lanes=131;
const scene=`
network bridge(volts:f32,r:f32,k:f32,scale:f32,e:f32,q:f32,load:f32){
  fixed high=volts
  fixed low=0.0
  node a,b
  resistance top(high,a)=0.5
  link leak(a,low)=1.0
  resistance feed(high,b)=r
  link drain(b,low)=1.5
  link span(a,b)=k/scale offset e
  flow pump(a,b)=q
  inject a=load
  solve a,b,span,pump,top,drain
}
storage samples:[vec4;${2*lanes}]
compute measure(i,step,_dt) tick -> samples {
  let lane=i/2+13*step
  let volts=f32(lane%127-54)/16.0
  let r=f32(6+lane%27)/16.0
  let k=f32(3+lane%19)/16.0
  let bias=f32(lane%9-4)/16.0
  let flowRate=f32(lane%15-7)/16.0
  let load=f32(lane%11-5)/16.0
  let mode=lane%17
  let b=bridge(volts,if mode==0 {0.0} else {r},if mode==1 {-k} else {k},
    if mode==2 {0.0} else {1.0},bias,flowRate,load)
  if i%2==0{return vec4(b.a,b.b,b.span,b.pump)}
  return vec4(f32(b.status),b.residual,b.top,b.drain)
}

// A large common offset with a midpoint as little as one binary32 ULP
// away. All exact currents are representable, including zero load.
network divider(origin:f32,gap:f32){
  fixed left=origin
  fixed right=origin+gap
  node mid
  link inputArm(left,mid)=3.0
  link outputArm(mid,right)=3.0
  solve mid,inputArm
}
// Independent source terms can span several orders of magnitude.
network cancelling(magnitude:f32,small:f32){
  fixed ref=0.0
  node load
  link path(load,ref)=1.0
  inject load=magnitude
  inject load=small
  inject load=-magnitude
  solve load,path
}
storage balance:[vec4;7]
compute cancel(i,step,_dt) tick -> balance {
  let r=cancelling(16777216.0+f32(i)*4.0,f32(i+step-3)/4.0)
  return vec4(r.load,r.path,r.residual,f32(r.status))
}
storage fine:[vec4;67]
compute midpoint(i,step,_dt) tick -> fine {
  let lane=i+step
  let common=1048576.0+f32(lane)/8.0
  let r=divider(if lane%2==0 {common} else {-common},f32(lane%17-8)/4.0)
  return vec4(r.mid,r.inputArm,r.residual,f32(r.status))
}
`;

// Exact independent reference. All inputs are integer multiples of 1/16.
// Clear denominators in the two original nodal balance equations and
// solve the full 2x2 system by determinants. Round only at the readout.
function exact(lane){
  if(lane%17<3)return [0,0,0,0,2,0,0,0];
  const S=16n,v=BigInt(lane%127-54),r=BigInt(6+lane%27),k=BigInt(3+lane%19);
  const e=BigInt(lane%9-4),q=BigInt(lane%15-7),load=BigInt(lane%11-5);
  const A=3n*S+k,D=(24n+k)*r+S*S;
  const u=(2n*v+load-q)*S+k*e,w=v*S*S+(q*S-k*e)*r;
  const det=A*D-k*k*r;
  const x=u*D+k*w,y=A*w+k*r*u;
  const unit=det*S;
  const ratio=(a,b=unit)=>Number(a)/Number(b);
  return [ratio(x),ratio(y),ratio(k*(x-y-e*det),unit*S),ratio(q,S),0,0,
    ratio(2n*(v*det-x)),ratio(3n*y,2n*unit)];
}

test('network on WebGPU: moving boundaries, signed flux, invalid lanes and rational reference',async t=>{
  const run=await harness(t);
  await run(scene,async(page,read)=>{
    const info=await page.ev('wl.renderer.info');
    assert.equal(info.fallback,false,'a hardware WebGPU adapter is required');
    let maxError=0,maxResidual=0,valid=0,invalid=0,exactMidpoints=0;
    for(let step=0;step<3;step++){
      await page.ev('wl.world.compute.tick(1/60);0');
      const cancel=await read('balance');
      for(let i=0;i<7;i++){
        const load=(i+step-3)/4;
        assert.deepEqual(cancel.slice(4*i,4*i+4),[load,load,0,0]);
      }
      const fine=await read('fine');
      assert.equal(fine.length,67*4);
      for(let i=0;i<67;i++){
        const lane=i+step,origin=(lane%2?-1:1)*(2**20+lane/8),half=(lane%17-8)/8;
        const [mid,current,residual,status]=fine.slice(i*4,i*4+4);
        assert.equal(status,0);assert.equal(residual,0);
        assert.equal(mid,origin+half);
        assert.ok(current===-3*half);
        exactMidpoints++;
      }
      const values=await read('samples');
      assert.equal(values.length,lanes*8);
      for(let i=0;i<lanes;i++){
        const actual=values.slice(8*i,8*i+8),want=exact(i+13*step);
        const where='step '+step+' lane '+i;
        if(want[4]){
          invalid++;
          assert.deepEqual(actual,want,where);
          continue;
        }
        valid++;
        assert.equal(actual[4],0,where);
        assert.ok(actual.every(Number.isFinite),where);
        assert.ok(actual[5]>=0&&actual[5]<2e-5,where+' residual '+actual[5]);
        maxResidual=Math.max(maxResidual,actual[5]);
        for(const k of [0,1,2,3,6,7]){
          const error=Math.abs(actual[k]-want[k]);
          assert.ok(error<5e-6*(1+Math.abs(want[k])),where+' field '+k+' error '+error);
          maxError=Math.max(maxError,error);
        }
      }
    }
    assert.deepEqual(await page.ev('wl.renderer.errors'),[]);
    const record={source:createHash('sha256').update(scene).digest('hex'),
      info,valid,invalid,exactMidpoints,cancellation:21,maxError,maxResidual};
    t.diagnostic(JSON.stringify(record));
    if(process.env.WL_NETWORK_GPU_REPORT)
      writeFileSync(process.env.WL_NETWORK_GPU_REPORT,JSON.stringify(record,null,2)+'\n');
  });
});
