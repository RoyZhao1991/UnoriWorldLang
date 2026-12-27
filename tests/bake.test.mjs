import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {png} from '../src/image.mjs';
import {build} from './util.mjs';
import {bake,reduce} from '../toolkits/materials/bake.mjs';

test('offline material filtering preserves linear energy, flips Y once, and retains variance', t=>{
  const d=mkdtempSync(join(tmpdir(),'wl-filter-'));
  t.after(()=>rmSync(d,{recursive:true,force:true}));
  const a=join(d,'tile'),b=join(d,'tiny');
  const read=(base,map)=>readFileSync(base+'-'+map+'.png');
  const channels=map=>[...png(read(b,map)).rgba];
  bake(a,2,2,u=>[+(u<.5),0,1,0,.6,.8,1,.4,0]);
  const source=['base','normal','orm'].map(m=>read(a,m));
  reduce(b,source,2,'gl');
  assert.deepEqual(channels('base'),[188,0,255,255]);
  assert.deepEqual(channels('normal'),[128,52,230,255]);
  assert.deepEqual(channels('orm'),[255,102,0,255]);
  reduce(b,source,2,'dx');
  assert.equal(channels('normal')[1],204);
  bake(b,1,1,u=>[0,0,0,u<.5?-.6:.6,0,.8,1,.4,0],2);
  assert.deepEqual(channels('normal'),[128,128,255,255]);
  assert.ok(channels('orm')[1]>150);
  assert.throws(()=>reduce(b,source,3,'dx'),/divisible/);
  assert.throws(()=>bake(b,1,1,()=>[1,1,1,0,0,0,1,0,0]),/invalid material/);
});

test('a flared socket meets a saddle with matching tangency and texture coordinates',()=>{
  const c=build(`use f from "std/form"
    mesh Joint {
      let x=vec3(1.0,0.0,0.0)
      f.flare(vec3(0.0,-0.3,0.0),vec3(0.0),x,0.1,0.05,16,4)
      f.saddle(vec3(0.0),vec3(0.0,1.0,0.0),x,0.1,0.2,0.05,16,6)
    }
    material Plain{surface(f){return Surface{normal:f.normal,albedo:#446699}}}
    world {place Joint with Plain at translate(vec3(0.0))}`);
  const v=new Float32Array(WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.vertices')[0]);
  let contacts=0,seam=0;
  for(let i=0;i<v.length;i+=8){
    const [x,y,z,nx,ny,nz,u]=v.subarray(i,i+7);
    assert.ok(Math.abs(Math.hypot(nx,ny,nz)-1)<1e-5);
    if(Math.abs(y)<1e-6){
      assert.ok(Math.hypot(x-0.1*nx,ny,z-0.1*nz,u)<1e-5);
      seam++;
    }
    if(Math.abs(Math.hypot(y-1,z)-.2)<1e-5){
      assert.ok(Math.hypot(nx,y-1-.2*ny,z-.2*nz)<1e-5);
      contacts++;
    }
  }
  assert.ok(contacts>=16 && seam>=16);
  assert.throws(()=>build(`use f from "std/form"
    mesh Joint{f.saddle(vec3(0.0),vec3(1.0),vec3(1.0),0.1,0.2,0.1,12,4)}`),/transverse/);
});
