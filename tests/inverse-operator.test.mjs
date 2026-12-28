import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,src,mem,VIEW} from './util.mjs';
import {equationModel} from '../src/equation-model.mjs';
import {packTargets,patchMap} from '../src/equation-patches.mjs';

const law='@equation fn field(p:vec2,k:f32)->vec2{return vec2(p.x*p.x,p.y*k)}';
const query=`
storage goals:[vec2;65]
storage result:[vec4;260]
compute inputPoints(i) tick -> goals{return vec2(f32(i)/100.0,0.0)}
compute roots tick -> result = inverse(field,goals,[-1,1,-1,1],[12,9],2.0)`;
const source=law+query;
test('two workgroups, shared immutable map, static parameters and isolated checkpoint keys',()=>{
  const pair=source+`
storage another:[vec4;130]
compute again frame -> another = inverse(field,goals,[-1,1,-1,1],[12,9],2.0)`;
  for(const release of [false,true]){
    const c=build(pair,{release,portable:true});
    assert.deepEqual(c.diags.json(),[]);
    const {jobs,buffers,constants}=c.meta.compute;
    assert.equal(jobs.length,3);
    assert.equal(jobs[1].groups,2);
    assert.equal(jobs[1].inverse.capacity,3);
    assert.equal(jobs[2].inverse.capacity,1);
    assert.deepEqual(jobs[1].reads,jobs[2].reads);
    assert.equal(buffers.filter(b=>b.immutable).length,1);
    assert.deepEqual(c.meta.clockFree,[0,1,2]);
    const [table]=buffers.filter(b=>b.immutable);
    assert.ok(table.addr+table.count*16<=c.ir.memBytes);
    assert.equal(table.addr%16,0);
    const changed=build(pair.replace('9],2.0','9],3.0'),{release,portable:true});
    assert.equal(changed.meta.compute.buffers.filter(b=>b.immutable).length,2);
    assert.notEqual(changed.meta.compute.constants,constants);
  }
});
test('inverse diagnostics cover dimensions, public imports, budgets, dependency clocks and domains',()=>{
  for(const [a,b,match] of [
    ['@equation ','',/two-dimensional/],['vec4;260','vec2;260',/separate vec4/],
    ['vec4;260','vec4;261',/candidates per target/],['[12,9]','[1,0]',/grid/],
    ['2.0)','goals)',/constant f32/],['[-1,1,-1,1]','[0,0,-1,1]',/increasing/],
    ['[-1,1,-1,1]','[100000000,100000001,-1,1]',/collapses in f32/],
    ['vec2;65','f32;65',/targets/],['[12,9],2.0','[12,9]',/fixed parameters/],
    ['inputPoints(i) tick','inputPoints(i) frame',/depend on a render frame/],
    ['p.x*p.x','1.0\/p.x',/across zero/],
    ['[12,9]','[64,64]',/storage budget/]
  ]){
    const x=diagnose('universe {adaptive:false,budgetMB:1}\n'+source.replace(a,b)+VIEW);
    assert.match(JSON.stringify(x),match);
  }
  const fromModule='use lib from "./recipe.wl"'+query.replace('inverse(field','inverse(lib.field')+VIEW;
  assert.match(JSON.stringify(diagnose(fromModule,{'recipe.wl':law})),/visible/);
  assert.deepEqual(diagnose(fromModule,{'recipe.wl':law.replace('fn ','pub fn ')}),[]);
});
test('value-only compiled sampler matches checked jets with constants and vector inputs',()=>{
  const code=`@equation fn screen(p:vec2,v:vec3)->vec2{
    let n=normalize(cross(v,vec3(p,1.0)))
    let q=cos(p)-sin(p.yx)
    return q*dot(n,v)+n.xy/(2.0+length(p))
  }`;
  const model=equationModel(mem,'screen',[[3,-1.5,.2]],src(code+VIEW).readFile);
  const sample=model.sampler(),out=new Float64Array(4);
  for(let i=0;i<500;i++){
    const x=Math.cos(.3*i),y=Math.sin(.6*i);
    sample(x,y,out,2);
    assert.deepEqual(Array.from(out.slice(2)),model.eval(x,y).slice(0,2));
  }
  const values=[1e7+.00002,-12.225],words=packTargets(values);
  for(const [i,x] of values.entries())assert.ok(Math.abs(words[i]+words[i+2]-x)<1e-11);
  assert.throws(()=>packTargets([1]),/pairs/);
  assert.throws(()=>packTargets([NaN,1]),/finite/);
  assert.throws(()=>patchMap(model,[0,1,0,1],{nx:3,ny:3,bins:7}),/positive lower bound/);
});
test('table budget includes the packed index and honors an exact bound',()=>{
  const model=equationModel(mem,'field',[2],src(law+VIEW).readFile);
  const probe=patchMap(model,[0,1,0,1],{nx:3,ny:3,bins:7});
  const exact=probe.atlas.byteLength;
  assert.doesNotThrow(()=>patchMap(model,[0,1,0,1],{nx:3,ny:3,bins:7,budget:exact}));
  assert.throws(()=>patchMap(model,[0,1,0,1],{nx:3,ny:3,bins:7,budget:exact-1}),/storage budget/);
  assert.throws(()=>patchMap(model,[0,1,0,1],{nx:512,ny:512}),/Too many/);
});
