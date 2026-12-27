import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const area=[112,62,208,118],channels=96*56*3;
const defaults={n1:1.5,n2:2,mute:false};
// The two parallel panes have opposite normals. Reflecting in the first
// swaps X and Z, so the two incidence angles are equal in magnitude.
// Use Snell's law in double precision, independent of shader code.
function reference(x,y,{n1,n2,mute},single){
  const pixel=Math.tan(.05)/90;
  const u=(x-159.5)*pixel,v=(89.5-y)*pixel;
  const ci=(1-u)/(Math.SQRT2*Math.hypot(1,u,v));
  const sin2=1-ci*ci;
  function reflectance(n){
    const nz=Math.sqrt(n*n-sin2);
    return .5*(((ci-nz)/(ci+nz))**2+((n*n*ci-nz)/(n*n*ci+nz))**2);
  }
  const a=reflectance(n1),b=reflectance(n2);
  return [1-a,a*(1-b),mute||single?0:a*b];
}
async function verifyDraft(t,draft){
  const entry=new URL('../trials/split/attempt'+draft+'.wl',import.meta.url);
  const c=compile(entry.pathname,{portable:true,verify:validate});
  assert.equal(c.proof.ok,true);
  assert.equal(c.meta.universe.adaptive,false);
  const m=c.meta.cinema;
  assert.deepEqual([m.reflectionBranches,m.reflectionBounces,m.reflectionLayers,m.curve],[2,3,1,'linear']);
  assert.ok(m.rayMaterials&&m.rayMedia&&m.rayTriangles<=16);
  const run=await harness(t);
  await run(entry,async p=>{
    await p.settle();
    const start=await linearFrame(p,area);
    const check=(frame,opts)=>checkLinear(t,frame,(x,y)=>reference(x,y,opts,false),opts,channels);
    check(start,defaults);
    for(const n1 of [1,1.25,1.5,2.5])for(const n2 of [1,1.35,2,2.5])for(const mute of [false,true]){
      const opts={n1,n2,mute};
      await p.ev('wl.io.write('+JSON.stringify(opts)+');wl.step(1)');
      check(await linearFrame(p,area),opts);
      assert.equal(await p.ev('wl.world.cinema.stats.rayTriangles'),mute?10:12);
    }
    await p.ev('wl.io.write('+JSON.stringify(defaults)+');wl.step(1)');
    assert.deepEqual(await linearFrame(p,area),start);
    assert.deepEqual(await p.ev('[wl.renderScale,wl.renderer.errors]'),[1,[]]);
  });
  const original=readFileSync(entry,'utf8');
  const source=original.replace(/reflectionBranches\s*:\s*2\b/,'reflectionBranches:1');
  assert.notEqual(source,original);
  await run({source},async p=>{
    await p.settle();
    checkLinear(t,await linearFrame(p,area),(x,y)=>reference(x,y,defaults,true),{single:true},channels);
  });
}
test('AI split trial independently controls two Fresnel interfaces and the third target',t=>verifyDraft(t,1));
