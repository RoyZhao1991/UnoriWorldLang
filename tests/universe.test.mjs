import test from 'node:test';
import assert from 'node:assert/strict';
import {createLineage} from '../runtime/lineage.js';
import {worldBudget} from '../runtime/world.js';
import {diagnose,VIEW,build,run} from './util.mjs';
import {catalog} from '../src/catalog.mjs';

test('01.01–02 reject conflicting destinations, accidental reads and unsupported limits before export',()=>{
  const base='storage grid:[f32;16]\n';
  const invalid=[
    'compute f(i) tick -> x{return f32(i)}',
    'storage invalid:[vec3;10]',
    'storage huge:[vec4;5000000]',
    'storage external:[f32;1] from absent',
    'state temperature:f32=0.0\nstorage mirror:[f32;1] from temperature\ncompute bad(i) tick -> mirror {return f32(i)}',
    'compute bad(i) frame -> grid{return f32(i)}\ncompute conflict(i) tick -> grid{return grid[i]}',
    'storage x:[f32;8]\ncompute f(i) frame -> x{return f32(i)}\ncompute g(i) tick -> grid{return x[i]}',
    'state age:f32=0.0\ncompute f(i) frame -> grid {return age}',
    'compute f(i) frame -> grid {grid[i]=1.0; return 0.0}',
    'state sum:f32=0.0\non tick(_dt){sum+=grid[0]}',
    'cloud {count:10,positions:"grid"}','cinema {taa:1.2}','cloud {emitter:"surface"}',
    'universe {records:[{id:"a",parents:["b"],operation:"bad"}]}',
    'cloud {count:100,segments:2.5}', 'universe {budgetMB:1}\nstorage extra:[vec4;65536]'
  ];
  for(const code of invalid)assert.ok(diagnose(base+code+VIEW).some(d=>d.severity!=='warning'),code);
  assert.equal(catalog('compute')[0].id,'compute');
  const c=build(base+'compute heat(i) tick -> grid{return grid[i]+1.0}');
  assert.match(c.meta.compute.jobs[0].code,/@workgroup_size\(64\)/);
});

test('05.01–07 immutable lineage across chapters, split, merge, aggregate, bind, generation and rewind',()=>{
  const v={scene:'street',kind:'model',key:'car'};
  const a=createLineage([{id:'r0',source:'vehicle/sensor.csv:3',value:'13.80',views:[v]}]);
  const p={scene:'sky',kind:'particle',key:77,generation:3};
  a.bind('r0',p);a.select('r0');a.focus('r0');a.update('r0',{expanded:true});
  a.bind('r0',{scene:'chart',kind:'text',key:'label'});
  a.unbind(v);
  assert.equal(a.resolve(p),'r0');assert.equal(a.resolve({...p,generation:4}),null);
  assert.equal(a.locate('r0','chart')[0].key,'label');
  a.split('r0',[{id:'r1',value:7},{id:'r2',value:6.8}],'allocate');
  a.add({id:'r3',source:'manual estimate',value:100});
  a.merge(['r1','r2','r3'],{id:'total',value:'113.80',views:[{scene:'chart',kind:'chart',key:'sum'}]},'sum');
  assert.deepEqual(a.origins('total').map(x=>x.id).sort(),['r0','r3']);
  assert.equal(a.trace('total').length,5);assert.deepEqual(a.descendants('r0').map(x=>x.id),['r1','r2','total']);
  const s=a.snapshot();a.focus('r3');a.update('r0',{expanded:false});a.restore(s);
  assert.deepEqual(a.state('r0'),{focused:true,selected:true,expanded:true});
  assert.throws(()=>a.bind('r1',p));assert.throws(()=>a.add({id:'r0',source:'reuse'}));
  assert.throws(()=>a.split('r0',[{id:'next'},{id:'r1'}]));assert.equal(a.size,5);
  assert.throws(()=>a.restore({records:[{id:'cycle',parents:['cycle'],operation:'invalid'}]}));
  assert.equal(a.size,5);const r=a.get('r0');r.value='0';assert.equal(a.get('r0').value,'13.80');
});

test('07.08 analytic filtering stays bounded at distance, with negative coordinates and narrow samples',()=>{
  const p=run(`use s from "std/shading"
state coverage:vec4=vec4(0.0)
on tick(_dt){
 let v=s.windows(vec2(0.0),s.Footprint{dx:vec2(5.0,0.0),dy:vec2(0.0,5.0)},3,vec2(0.5),0.5,4)
 coverage=vec4(s.stripe(-0.43,0.25,20.0),s.stripe(0.0,0.5,0.0),v)
}`);
  assert.deepEqual(Array.from(p.state('main.coverage')),[.25,1,.125,.25]);
});

test('10.01–03 budget downshifts progressively then returns to native after sustained headroom',()=>{
  const b=worldBudget(16,100);
  let old=0;
  for(let i=0;i<140;i++){
    b.update({interval:40,cpu:10,gpu:37,bytes:120e6,load:{scene:2,cloud:10,compute:4,post:1}});
    assert.ok(Math.abs(b.status().level-old)<=1);old=b.status().level;
  }
  const slow=b.status();assert.equal(slow.level,5);assert.ok(slow.milliseconds.cloud>slow.milliseconds.scene);
  assert.ok(Math.abs(Object.values(slow.milliseconds).reduce((a,b)=>a+b)-16)<1e-6);
  for(let i=0;i<1300;i++)b.update({interval:12,cpu:4,gpu:6,bytes:1e6});
  assert.equal(b.status().density,1);assert.equal(b.status().level,0);
});
