import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import {build,diagnose,ROOT,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {compile} from '../src/compile.mjs';
import {explainNetwork} from '../src/network.mjs';
import {validate} from '../verify/index.mjs';

function instance(c){
  assert.deepEqual(c.diags.json(),[]);
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  return {step(v={}){api.write(v);w.tick();return api.read();},
    counts:()=>c.report.relationCache.map(x=>new Int32Array(w.X.memory.buffer)[x.base>>2]).join('')};
}
const head=`use t from "std/thermal"
use policy from "std/rules"
network n(a:t.Cell,b:t.Cell,air:t.Bath,userPolicy:policy.Choice,manual:policy.Choice,unused:f32){
  body a,b
  environment air
  inject a=6.0
  rule (a,b)=userPolicy
  override (b,a)=manual
  probe joint(a,b)
  probe other(a,air)
  solve a,b,joint,other
}`;
const setup=head+`
input dx:f32=0.0
input mat:f32=1.0
input barrier:f32=0.0
input custom:i32=0
input choice:f32=0.0
input explicit:i32=0
input v:f32=0.0
output status:i32=0
output kind:i32=0
output origin:i32=0
output gain:f32=0.0
output autoGain:f32=0.0
output outflow:f32=0.0
output flux:f32=0.0
output inner:f32=0.0
output outer:f32=0.0
on tick(dt){
  let u=vec3(1.0+dx,0.0,0.0)
  let x=t.Cell{lo:vec3(0.0),hi:vec3(1.0),k:1.0}
  let y=t.Cell{lo:u,hi:u+vec3(1.0),k:mat}
  let r=n(x,y,t.Bath{temperature:0.0,film:1.0,contact:barrier},
    policy.Choice{mode:custom,value:choice},policy.Choice{mode:explicit,value:v},0.0)
  status=r.status
  origin=r.joint_info.source
  kind=r.joint_info.kind
  gain=r.joint_info.gain
  autoGain=r.joint_info.automatic
  outflow=r.other_info.gain
  flux=r.joint
  inner=r.a
  outer=r.b
}`;

test('property scopes survive moving, replacing, isolating and releasing either layer',()=>{
  const c=build(setup,{portable:true,verify:validate});
  const {step,counts}=instance(c),[plan]=c.report.networks;
  assert.ok(c.proof.ok);
  assert.deepEqual(plan.spatial.candidates[0].priority,['override','rule','inferred','default']);
  assert.ok(!plan.dependencies.includes('unused'));
  const trace=explainNetwork(plan);
  assert.doesNotMatch(trace,/\$exchange/);
  assert.match(trace,/resolve\(between\(a, b, jointProperties\(air\)\), userPolicy, manual\)/);
  function check(values,g,source,raw=1,base=5){
    const o=step(values);
    assert.deepEqual([o.status,o.origin,o.outflow,o.kind],[0,source,base,base===5?3:0]);
    assert.ok(Math.abs(o.gain-g)<1e-6&&Math.abs(o.autoGain-raw)<1e-6);
    // Equal bath conductances. The symmetric and antisymmetric modes decouple.
    const flux=6*g/(base+2*g);
    for(const [v,y] of [[o.flux,flux],[o.inner,(6-flux)/base],[o.outer,flux/base]])
      assert.ok(Math.abs(v-y)<2e-6,JSON.stringify(o));
    return o;
  }
  const first=check({},1,1);
  check({custom:3,choice:2},2,2);
  check({explicit:2,v:3},5,3);
  check({explicit:1,v:0},0,3);
  assert.equal(counts(),'111');
  check({mat:2},0,3,4/3);
  check({dx:.125},0,3,0,6);
  check({dx:0},0,3,4/3);
  check({explicit:0},8/3,2,4/3);
  check({custom:0},4/3,1,4/3);
  assert.deepEqual(check({mat:1},1,1),first);
  assert.equal(step({barrier:-1}).status,9);
  check({custom:1,choice:2},2,2,0);
  check({explicit:1,v:0},0,3,0);
  assert.equal(step({v:-1}).status,12);
  assert.equal(step({explicit:17,v:1}).status,12);
  assert.equal(step({barrier:0,custom:17,explicit:2,v:1}).status,12);
  check({explicit:1,v:1},1,3);
  assert.equal(step({explicit:1,v:0,dx:-.125}).status,8);
  assert.equal(step({dx:0,mat:-1}).status,10);
});

test('per-relation caches use exact input bits and preserve residuals',()=>{
  for(const opt of [true,false]){
    const c=compile(join(ROOT,'tests/spatial-author/plate.wl'),{opt,portable:true});
    const {step,counts}=instance(c);
    for(const [v,expect] of [[{},'1111111111'],[{},'1111111111'],[{mainWatts:6},'1111111111'],
      [{travel:[0,1,0]},'1121222222'],[{capK:3},'1131332223'],[{film:4},'1131333334'],[{barrier:0},'2242443334']]){
      assert.equal(step(v).code,0);
      assert.equal(counts(),expect);
    }
    for(const v of [{ambient:1e6},{ambient:20,film:2**-20}]){
      const o=step(v);assert.equal(o.code,4);assert.ok(o.error>0);
    }
    assert.equal(step({film:0}).code,11);
  }
});

test('relations have explicit, locatable conflicts and require a typed environment',()=>{
  for(const [s,msg] of [
    [head.replace('body a,b','body a,b,a'),/duplicate spatial object/],
    [head.replace('environment air',''),/exactly one environment/],
    [head.replace('air:t.Bath','air:f32'),/type from a law module/],
    [head.replace('probe joint','override (a,b)=manual;probe joint'),/conflicting override/],
    [head.replace('probe joint','rule (b,a)=manual;probe joint'),/conflicting rule/],
    [head.replace('probe joint','link extra(b,a)=5.0;probe joint'),/conflicts with an inferred/],
    [head.replace('probe joint(a,b)','probe joint(a,c)'),/different declared/]
  ]){
    const ds=diagnose(s+VIEW);
    assert.ok(ds.some(d=>d.code==='E0471'&&msg.test(d.message)),JSON.stringify(ds));
  }
  const page=readFileSync(join(ROOT,'examples/heat-contact/main.wl'),'utf8');
  for(const v of [0,1.1,-1]){
    const ds=diagnose(page.replace(/maxHeight:[0-9.]+/,'maxHeight:'+v));
    assert.ok(ds.some(d=>d.message.includes('maxHeight')),JSON.stringify(ds));
  }
});

test('fixed-only and imposed flow queries skip unobserved contacts but still type-check them',()=>{
  for(const requested of ['air','supply']){
    const s='use t from "std/thermal"\nnetwork z(a:t.Cell,b:t.Cell,air:t.Bath){body a,b; environment air; flow supply(a,b)=3.0; solve '+requested+' }';
    const c=build(s+'\noutput result:f32=0.0\non tick(dt){let p=t.Cell{lo:vec3(0.0),hi:vec3(1.0),k:1.0};let r=z(p,p,t.Bath{temperature:7.0,film:1.0});result=r.'+requested+'}');
    assert.equal(instance(c).step().result,requested==='air'?7:3);
    assert.equal(c.report.relationCache?.length??0,0);
    assert.deepEqual(c.report.networks[0].dependencies,requested==='air'?['air']:[]);
    assert.ok(diagnose(s.replace('a:t.Cell','a:f32')+VIEW).some(d=>d.code.startsWith('E02')));
  }
});
