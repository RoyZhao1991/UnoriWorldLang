import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {harness} from './compute-harness.mjs';
import {checkLinear,linearFrame} from './ray-linear.mjs';

const rect=[120,70,200,110];
const samples=80*40*3;
const scene=name=>readFileSync(new URL('../acceptance/07/mirror-'+name+'.wl',import.meta.url),'utf8');
const nested=scene('volumes')
  .replace('yaw(0.17)','NO_ROTATION').replace('yaw(-0.15)','NO_ROTATION')
  .replace('reflectionBounces:1','reflectionBounces:2,reflectionBranches:4')
  .replace('vec3(2.0,1.2,1.0))','vec3(2.0,1.2,1.0)) radiance vec3(0.0)');
const prism=scene('prism').replace('reflectionBounces:2','reflectionBounces:2,reflectionBranches:2');

// A 1-texel comb has constant alpha 128/255 at every mip above zero.
// Expose the two world-space derivatives separately, and combine the
// maximum span with a real filtered sample in the third channel.
function probe(side,filter){
  const chart=side?'Ring':'Chart';
  return (side?prism:nested).replace(new RegExp('material '+chart+' [^]*?\n}'),`texture Comb[64,64] ${filter} repeat {
  for i in 0..32 {rect(vec2(f32(i)*2.0,0.0),vec2(1.0,64.0),vec4(1.0),0.0)}
}
material ${chart} {
  surface(f){
    let alpha=sample2d(Comb,f.uv*24.0+vec2(0.0078125)).w
    let size=vec3(length(f.worldDx),length(f.worldDy),f.pixelSpan)
    let rgb=${side?'20.0':'9.0'}*size+vec3(0.0,0.0,0.4*alpha)
    return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:rgb}
  }
}`);
}

function reflectance(n,ci,ct){
  return .5*(((n*ci-ct)/(n*ci+ct))**2+((ci-n*ct)/(ci+n*ct))**2);
}
// Unfold the primary mirror and the prism diagonal. The latter maps the
// side chart to Z=21, behind eight units of glass. For the aligned boxes,
// the air, shell and core paths have total Z lengths 12.996, 4 and 2.
// Conserve tangential optical momentum, without using any shader state.
function trace(x,y,{ior,indices}){
  const focal=indices?360:900;
  const u=(x-159.5)/focal,v=(89.5-y)/focal,w=1/Math.hypot(u,v,1);
  const cos=n=>Math.sqrt(1-(1-w*w)/(n*n));
  const [a,b]=indices??[ior,1],ca=cos(a);
  let weight=(1-reflectance(1/a,w,ca))**2;
  let distance;
  if(indices){
    const cb=cos(b);
    distance=12.996+4*w/(a*ca)+2*w/(b*cb);
    weight*=(1-reflectance(a/b,ca,cb))**2;
  }else{
    const ci=(ca-u*w/a)/Math.SQRT2,k=1-a*a*(1-ci*ci);
    weight*=k<=0?1:reflectance(a,ci,Math.sqrt(k));
    distance=14.996+8*w/(a*ca);
  }
  return {X:u*distance,Y:v*distance,weight};
}
function expected(x,y,settings,filter){
  const p=trace(x,y,settings);
  const span=q=>Math.hypot(q.X-p.X,q.Y-p.Y);
  const dx=span(trace(x+1,y,settings)),dy=span(trace(x,y+1,settings));
  const scale=settings.indices?9:20;
  let alpha=128/255;
  if(filter==='nearest'){
    // Matched boxes give an unambiguous level-zero control.
    const texel=(.5-p.X/18)*24*64+.5;
    assert.ok(Math.abs(texel-Math.round(texel))>.14);
    alpha=1-Math.floor(texel)%2;
  }else assert.ok(dx*24*64/(settings.indices?18:9)>2);
  return [scale*dx,scale*dy,scale*Math.max(dx,dy)+.4*alpha].map(v=>v*p.weight);
}

test('07.03 nested exits and total internal reflections preserve receiver footprints and mip selection',async t=>{
  const run=await harness(t);
  const clear=[0,0,0];
  for(const [side,filter,values] of [
    [false,'nearest',[[1,1]]],
    [false,'mipmap',[[1,1],[1.25,2.38],[2.32,1.09]]],
    [true,'mipmap',[1.27,1.57,2.22]]
  ]){
    await run({source:probe(side,filter)},async p=>{
      assert.ok(await p.ev('wl.prog.meta.rayGradients'));
      for(const value of values){
        const opts=side?{ior:value,absorption:clear,rear:false}:{indices:value,outerDye:clear,innerDye:clear};
        await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
        const frame=await linearFrame(p,rect);
        checkLinear(t,frame,(x,y)=>expected(x,y,opts,filter),{side,filter,value},samples);
        assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
      }
    });
  }
});
