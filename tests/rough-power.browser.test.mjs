import test from 'node:test';
import assert from 'node:assert/strict';
import {validate} from '../verify/index.mjs';
import {compile} from '../src/compile.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame} from './ray-linear.mjs';

// A broad blue return plane and a red backing isolate the two branches.
// At normal incidence the projected GGX density is radial, regardless
// of azimuth. Integrate in slope space without using the shader sampler.
function quadrature(width,ior,N){
  if(ior===1)return [1,0,0];
  const a=width**2;
  let r=0,t=0;
  const shadow=c=>c<=0?0:2/(1+Math.hypot(1,a*Math.sqrt(1-c*c)/c));
  for(let k=0;k<N;k++){
    const tilt=Math.atan(a*Math.sqrt((k+.5)/(N-k-.5)));
    const ci=Math.cos(tilt),bend=Math.asin(Math.sin(tilt)/ior),ct=Math.cos(bend);
    const F=.5*(((ci-ior*ct)/(ci+ior*ct))**2+((ior*ci-ct)/(ior*ci+ct))**2);
    r+=F*shadow(Math.cos(2*tilt));
    t+=(1-F)*shadow(Math.cos(tilt-bend));
  }
  return [t/N,0,r/N];
}
function scene(count){
  return `use s from "std/stock"
universe {adaptive:false}
cinema {reflection:1.0,reflectionBounces:2,reflectionBranches:1,reflectionLayers:1,
        rayRoughSamples:${count},rayMaterials:true,rayMedia:true,rayTriangles:6,curve:"linear"}
input width:f32=0.3
input index:f32=1.5
uniform glass:vec2=vec2(1.5,0.3)
material Mirror {
  surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),rough:0.0,metal:1.0}}
}
material Prism medium {
  surface(f){return Medium{normal:f.normal,rough:glass.y,ior:glass.x,thickness:0.0}}
}
world{
  place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(8000.0)) radiance vec3(0.0,0.0,1.0)
  place s.Panel with Prism at transform(vec3(0.0,0.0,5.0),yaw(180deg),vec3(20.0))
  place s.Panel with s.Lamp at transform(vec3(0.0,0.0,8.0),yaw(180deg),vec3(20.0)) radiance vec3(1.0,0.0,0.0)
}
sky(_d){return vec3(0.0)}
on view(_a){
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.04}
  sun{dir:vec3(0.0,1.0,0.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  glass=vec2(index,width)
}`;
}
test('07.03 independently measure both lobes and convergence to the continuous GGX integral',async t=>{
  const run=await harness(t);
  const errors=[];
  for(const count of [2,16,64]){
    let max=0,total=0;
    await run({source:scene(count)},async p=>{
      for(const [width,index] of [[0,1.5],[.18,1.91],[.4,1.5],[.68,1.8],[.93,1.5],[1,2.4],[1,1]]){
        await p.ev('wl.io.write('+JSON.stringify({width,index})+');wl.step(1)');
        const {hdr}=await linearFrame(p,[156,86,164,94]);
        const seen=[0,0,0];
        hdr.forEach((v,i)=>{seen[i%3]+=v/64;});
        const exact=quadrature(width,index,131072),stratified=quadrature(width,index,count);
        const err=ref=>Math.max(...ref.map((c,i)=>Math.abs(c-seen[i])));
        const residual=err(stratified),bias=err(exact);
        max=Math.max(max,bias);total+=bias;
        t.diagnostic(JSON.stringify({count,width,index,seen,exact,stratified,residual,bias}));
        assert.ok(residual<.001);
        assert.ok(seen[0]>0&&seen[1]===0&&seen[2]>=0&&seen[0]+seen[2]<=1.001);
        if(index===1)assert.deepEqual(seen,[1,0,0]);
      }
      assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
    });
    errors.push(total);
    if(count===64)assert.ok(max<.003);
  }
  assert.ok(errors[2]<errors[1]&&errors[1]<errors[0]);
});

test('AI trial J: independently authored red transmission and blue reflection, keyboard and inputs',async t=>{
  const file=new URL('../trials/frost/attempt1.wl',import.meta.url);
  const c=compile(file.pathname,{portable:true,verify:validate});
  assert.ok(c.proof.ok&&c.meta.rayMedia);
  assert.equal(c.meta.cinema.rayRoughSamples,16);
  assert.equal(c.meta.cinema.reflectionBounces,2);
  const run=await harness(t);
  await run(file,async p=>{
    async function check(finish,ior,action){
      const {hdr,rgba}=await linearFrame(p,[156,86,164,94]);
      const ref=quadrature(finish,ior,16);
      const seen=[0,0,0];
      let max=0;
      hdr.forEach((v,i)=>{
        seen[i%3]+=v/64;
        max=Math.max(max,Math.abs(v-ref[i%3]));
      });
      t.diagnostic(JSON.stringify({finish,ior,action,ref,seen,max}));
      assert.ok(max<.001);
      return rgba;
    }
    const press=async code=>{
      await p.key(code,true);await p.key(code,false);await p.ev('wl.step(1)');
    };
    const start=await check(.45,1.5,'default');
    await press('Digit1');
    assert.ok(!(await check(0,1.5,'polish')).equals(start));
    await press('KeyR');
    assert.ok((await check(.45,1.5,'reset')).equals(start));
    for(const ior of [1,1.45,1.76,2.4])for(const finish of [.18,.49,.86,1]){
      await p.ev('wl.io.write('+JSON.stringify({ior,finish})+');wl.step(1)');
      await check(finish,ior,'input');
    }
    assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  });
});
