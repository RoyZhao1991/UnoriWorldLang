import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const source=readFileSync(new URL('../acceptance/07/mirror-branches.wl',import.meta.url),'utf8')
  .replace('material Pane medium','input depth:f32=0.0\nuniform film:f32=0.0\nmaterial Pane medium')
  .replace('ior:f.tint.x','ior:f.tint.x,thickness:film')
  .replace('  matched=white||calibration','  film=depth\n  matched=white||calibration')
  .replace(/let p=\(f.uv[^]*?glow:rgb/, `let width=8.0*(length(f.worldDx)+length(f.worldDy))+3.0*f.pixelSpan
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:f.tint.xyz*width`);
const region=[125,69,195,111];
const dot=(u,v)=>u.reduce((s,x,k)=>s+x*v[k],0);
const add=(a,b,scale)=>a.map((x,k)=>x+b[k]*scale);
const unit=v=>v.map(x=>x/Math.hypot(...v));
const Z=[0,0,1],X=[1,0,0];
function hit(p,d,n,offset){
  const t=(offset-dot(p,n))/dot(d,n);
  assert.ok(t>0);
  return add(p,d,t);
}
// Independent ray-plane intersections in world space. Recompute from
// scratch for both neighbouring pixels. No differentiation of Snell's law.
function fork(p,d,n,index,depth,axis,end){
  const ci=-dot(d,n),ct=Math.sqrt(1-(1-ci*ci)/index**2);
  const inside=add(d.map(x=>x/index),n,ci/index-ct);
  const reflected=add(d,n,2*ci);
  const rs=(ci-index*ct)/(ci+index*ct),rp=(index*ci-ct)/(index*ci+ct);
  const F=.5*(rs*rs+rp*rp);
  const target=depth?hit(add(p,inside,depth/ct),d,axis,end):hit(p,inside,axis,end);
  return {reflected,F,target};
}
function reference(x,y,{ior,depth}){
  const eye=[0,0,-1.996],d=unit([(x-159.5)/900,(89.5-y)/900,1]);
  const a=hit(eye,d,[-1,0,1],8);
  const first=fork(a,d,unit([1,0,-1]),ior[0],depth,Z,15);
  const b=hit(a,first.reflected,[1,0,1],14);
  const second=fork(b,first.reflected,unit([-1,0,-1]),ior[1],depth,X,12);
  const c=hit(b,second.reflected,Z,3);
  return {targets:[first.target,second.target,c],weights:[1-first.F,4*first.F*(1-second.F),16*first.F*second.F]};
}
function expected(x,y,settings){
  const {targets,weights}=reference(x,y,settings);
  const next=reference(x+1,y,settings),down=reference(x,y+1,settings);
  return targets.map((position,k)=>{
    const span=other=>Math.hypot(...add(position,other.targets[k],-1));
    const dx=span(next),dy=span(down);
    return weights[k]*(8*(dx+dy)+3*Math.max(dx,dy));
  });
}
test('07.03 resuming both suspended paths restores the local angular footprint, displaced origin and exit depth',async t=>{
  const run=await harness(t);
  for(const branches of [2,128]){
    const code=source.replace('reflectionBranches:2','reflectionBranches:'+branches).replace('reflectionBounces:3','reflectionBounces:8');
    await run({source:code},async p=>{
      assert.ok(await p.ev('wl.prog.meta.rayGradients'));
      for(const [ior,depth] of [[[2.42,2.42],0],[[1.62,2.38],.47],[[2.35,1.7],1.28],[[1,2.2],.92]]){
        const settings={ior,depth};
        await p.ev('wl.io.write('+JSON.stringify(settings)+');wl.step(1)');
        const frame=await linearFrame(p,region);
        checkLinear(t,frame,(x,y)=>expected(x,y,settings),{branches,ior,depth},70*42*3);
      }
    });
  }
});
