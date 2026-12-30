import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,mem,overlay,VIEW} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';
import {dependencies} from '../src/dependency-graph.mjs';
import {explainImpact} from '../src/impact.mjs';
import {editSession} from '../src/edit-session.mjs';

const scenario=`@range(0,12,2) @keys("KeyD","KeyA") @reset("KeyR") state level=2
state steps=0
on tick(dt){steps+=1}
@view uniform tone=vec3(scaled(),0.0,f32(steps))
@view uniform scaledLevel:f32=f32(level-level.min)/f32(level.step)
@view uniform active:bool=level>2
fn scaled()->f32{return scaledLevel+0.5}
sky(d){return tone}
on view(a){print("{tone.x} {tone.z} {active}")}`;
const explicit=scenario.replace('@view uniform tone=vec3(scaled(),0.0,f32(steps))','uniform tone=vec3(0.0)')
  .replace('@view uniform scaledLevel:f32=f32(level-level.min)/f32(level.step)','uniform scaledLevel=0.0')
  .replace('@view uniform active:bool=level>2','uniform active=false')
  .replace('on view(a){','on view(a){scaledLevel=f32(level-level.min)/f32(level.step);active=level>2;tone=vec3(scaled(),0.0,f32(steps));');
const words=p=>{
  const {addr,words}=p.meta.layout.uniforms;
  return [...p.i32.slice(addr/4,addr/4+words)];
};
function boot(code,opt=true,more={}){
  const c=build(code,{opt,portable:true,verify:validate},more);
  if(opt)assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();
  return {c,p};
}
test('view bindings evaluate in dependency order before authored handlers with no additional storage',()=>{
  for(const opt of [false,true]){
    const {p,c}=boot(scenario,opt),{p:ref,c:other}=boot(explicit,opt);
    assert.deepEqual(c.prog.viewBindings.map(s=>s.name),['scaledLevel','active','tone']);
    assert.deepEqual(c.report.viewBindings.at(-1),{name:'main.tone',slot:0,type:'vec3',after:['main.scaledLevel']});
    assert.equal(other.report.viewBindings,undefined);
    assert.deepEqual(c.meta.layout.uniforms,other.meta.layout.uniforms);
    assert.equal(c.wgsl,other.wgsl);
    assert.deepEqual(words(p),Array(12).fill(0));
    for(const [i,key] of ['KeyD','KeyD','KeyA','KeyR','KeyA','KeyA'].entries()){
      for(const app of [p,ref]){
        app.key(key,1);app.key(key,0);
        app.tick();
      }
      const prior=p.hash();
      for(const a of [0,.5,1]){
        p.view(a);ref.view(a);
        assert.deepEqual(p.drain(),ref.drain());
        assert.deepEqual(words(p),words(ref));
        const at=c.meta.layout.uniforms.addr/4;
        assert.equal(p.f32[at],[2.5,3.5,2.5,1.5,.5,.5][i]);
        assert.equal(p.f32[at+2],i+1);
        assert.equal(p.i32[at+8],+(i<3));
        assert.equal(p.hash(),prior);
      }
    }
  }
});
test('configured copies, a diamond, and helper calls use binding identity',()=>{
  const shared=`@option pub const gain=2.0
pub state level=1.25
@view pub uniform color=vec3(power)
@view pub uniform power:f32=level*gain`;
  const code=`use lo from "meter.wl" with {gain:2.0}
use hi from "meter.wl" with {gain:6.0}
@view uniform sum:f32=high()+low+hi.color.x
fn high()->f32{return hi.power}
@view uniform low:f32=lo.color.x
on view(a){print("{sum}")}`;
  const {p,c}=boot(code,true,{'meter.wl':shared});
  p.view();
  assert.deepEqual(p.drain().prints,['17.50']);
  const graph=dependencies(c.prog,c.diags);
  const left=graph.through('main.lo.level').steps.map(s=>s.to);
  assert.ok(left.includes('main.lo.power')&&left.includes('main.sum'));
  assert.ok(!left.includes('main.hi.power'));
  assert.equal(graph.through('main.hi.level').steps.some(s=>s.to==='main.sum'),true);
});
test('dependency, source and impact queries include view binding edges and stay current after edits',()=>{
  const c=build(scenario);
  const graph=dependencies(c.prog,c.diags);
  const info=graph.through('level','shader.main.sky');
  assert.deepEqual(info.steps.map(s=>s.kind),['view binding','view binding','sky']);
  assert.deepEqual(info.steps.map(s=>s.to),['main.scaledLevel','main.tone','shader.main.sky']);
  assert.ok(explainImpact(c.prog,c.diags,'level').direct.some(e=>e.fn==='main.@view scaledLevel'));
  const check=editSession(mem,{readFile:overlay({'main.wl':scenario+VIEW}),semantic:true});
  const ask=context=>check({context}).context;
  assert.deepEqual(ask('tone').focus[0].binding,'@view');
  assert.equal(ask('tone').focus[0].readOnly,true);
  assert.ok(ask('level').sites.some(s=>s.text.includes('@view uniform scaledLevel')));
  assert.ok(ask('scaled').risks.some(t=>t.includes('View reads')));
  assert.ok(ask('tone').sites.some(s=>s.role==='source'&&s.text.includes('scaledLevel')));
  const before=ask('tone');
  assert.deepEqual(check({replace:[['scaledLevel+0.5','0.5']]}).json(),[]);
  assert.ok(!ask('tone').sites.some(s=>s.role==='source'&&s.text.includes('scaledLevel')));
  assert.ok(check({replace:[['return 0.5','return tone.x']]}).json().some(d=>d.code==='E0490'));
  assert.equal(ask('tone').code,'E0490');
  assert.deepEqual(check({text:null}).json(),[]);
  assert.deepEqual(ask('tone'),before);
});
const reject=(source,code,pattern,more={})=>{
  const issues=diagnose(source+VIEW,more);
  const found=issues.find(d=>d.code===code&&pattern.test(d.message));
  assert.ok(found,JSON.stringify(issues));
  return found;
};
test('a real cycle is reported even when the dependent is declared first',()=>{
  const issue=reject(`@view uniform extra:i32=x+1
@view uniform x:i32=read()
fn read()->i32{return y}
@view uniform y:i32=x`,'E0490',/cyclic/);
  assert.equal(issue.notes.length,2);
  assert.deepEqual(issue.notes.map(n=>n.line),[3,4]);
  reject('@view uniform x:i32=x','E0490',/cyclic/);
});
test('binding writes, partial writes, manual dependencies and effectful callees are rejected at source',()=>{
  reject('@view uniform a=vec3(0.0)\non view(t){a.y+=1.0}','E0226',/derived uniform/);
  reject('use a from "a.wl"\nfn set(){a.u=1}','E0226',/derived uniform/,{'a.wl':'@view pub uniform u=2'});
  reject('uniform u=3\nfn read()->i32{return u}\n@view uniform a:i32=read()','E0490',/manually/);
  for(const op of ['n+=1','print("x")','restart()','ordinary=3']){
    reject(`state n=0
uniform ordinary=0
fn change()->i32{${op};return 0}
fn twice()->i32{return change()*2}
@view uniform value:i32=twice()`,'E0240',/@view/);
  }
  reject('@view uniform u=1\non tick(dt){print("{u}")}','E0240',/uniform/);
  reject('@view state a=1','E0110',/@view/);
  reject('@view(2) uniform a=2','E0110',/interpolation/);
  reject('@view @view uniform a=2','E0110',/duplicate/);
  reject('@view uniform a:[i32;2]=[2,3]','E0232',/uniform/);
});

test('a per-view interpolation parameter is scoped to one binding and does not recompute the simulation',()=>{
  const code=`state a=0.125
state motion=2.0
@view(a) uniform travel:f32=motion*a
@view uniform offset:f32=travel+a
@view uniform pair=vec2(travel,offset)
on view(t){print("{travel} {a}")}`;
  for(const opt of [false,true]){
    const {p,c}=boot(code,opt);
    const addr=p.meta.layout.uniforms.addr>>2;
    assert.equal(c.report.viewBindings[0].interpolation,'a');
    for(const alpha of [.75,.5,.25,0]){
      const h=p.hash();
      p.view(alpha);
      assert.equal(p.hash(),h);
      assert.deepEqual([...p.f32.slice(addr+8,addr+10)],[alpha*2,alpha*2+.125]);
    }
    const info=dependencies(c.prog,c.diags).through('a');
    assert.ok(info.steps.some(r=>r.to==='main.offset'));
    assert.ok(!info.steps.some(r=>r.to==='main.travel'));
  }
  const check=editSession(mem,{readFile:overlay({'main.wl':code+VIEW}),semantic:true});
  const arg=check({context:{at:['main.wl',3,7]}}).context;
  assert.equal(arg.focus[0].kind,'parameter');
  assert.equal(arg.focus[0].type,'f32');
  assert.equal(arg.sites.filter(x=>x.role==='read').length,1);
  reject('@view(a) uniform first:f32=a\n@view uniform other:f32=a','E0206',/a/);
});

test('invalid reads trap only when the expression runs and changing the input restores evaluation',()=>{
  const code=`state i=2
const levels:[i32;2]=[8,12]
@view uniform value:i32=levels[i]
on key "KeyA" down {i=1}
on view(a){print("{value}")}`;
  for(const opt of [false,true]){
    const {p}=boot(code,opt);
    const before=p.hash();
    assert.throws(()=>p.view(),/main\.wl:3/);
    assert.equal(p.hash(),before);
    assert.deepEqual(p.drain().prints,[]);
    p.key('KeyA',1);p.key('KeyA',0);
    p.view();
    assert.deepEqual(p.drain().prints,['12']);
    p.init();
    assert.deepEqual(words(p),[0,0,0,0]);
    assert.throws(()=>p.view(),/main\.wl:3/);
  }
});

test('a bound uniform keeps signed zero and cannot leak a previous value via an untaken branch',()=>{
  const code=`state enable=false
@view uniform signed:f32=if enable{1.0}else{-0.0}
on key "KeyS" down {enable=!enable}`;
  for(const opt of [false,true]){
    const {p}=boot(code,opt);
    for(const expected of [-2147483648,1065353216,-2147483648]){
      p.view();assert.equal(words(p)[0],expected);
      p.key('KeyS',1);p.key('KeyS',0);
    }
  }
});
