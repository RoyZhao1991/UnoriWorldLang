import assert from 'node:assert/strict';
import test from 'node:test';
import {build,rng} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';

test('conservative ball rejection covers both endpoints, tangency, scaled directions and interior rays',()=>{
  const c=build(`use bounds from "std/bounds"
  input orig:vec3=vec3(0.0)
  input dir:vec3=vec3(0.0)
  input sphere:vec4=vec4(0.0)
  input limit:f32=1.0
  output reject:bool=false
  on tick(_dt){reject=bounds.missesBall(orig,dir,limit,sphere.xyz,sphere.w)}`,
    {verify:validate,portable:true});
  assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  function rejects(orig,dir,limit,sphere=[0,0,0,1]){
    api.write({orig,dir,sphere,limit});p.tick();
    return !!api.read().reject;
  }
  assert.equal(rejects([-2,1,0],[4,0,0],1),false);
  assert.equal(rejects([2,0,0],[-2,0,0],.5),false);
  assert.equal(rejects([2,0,0],[-2,0,0],.25),true);
  assert.equal(rejects([2,0,0],[0,0,0],2),false);
  assert.equal(rejects([0,0,0],[4,3,2],1),false);
  assert.equal(rejects([2,0,0],[1,0,0],1),true);
  const f=rng(7119);
  let misses=0,hits=0;
  for(let k=0;k<4096;k++){
    const vec=()=>Array.from({length:3},()=>Math.fround((f()-.5)*16));
    const a=vec(),d=vec(),b=vec(),r=Math.fround(12*f()),t=Math.fround(f()*3);
    const x=a.map((u,i)=>u-b[i]);
    const dot=(u,v)=>u.reduce((s,n,i)=>s+n*v[i],0);
    const h=Math.min(t,Math.max(0,-dot(d,x)/dot(d,d)));
    const touch=Math.hypot(...x.map((u,i)=>u+h*d[i]))<=r;
    const miss=rejects(a,d,t,[...b,r]);
    if(touch){assert.ok(!miss);hits++;}
    if(miss)misses++;
  }
  assert.ok(misses>2000&&hits>500);
});
