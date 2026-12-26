import test from 'node:test';
import assert from 'node:assert/strict';
import {build, diagnose, mem, src, VIEW} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';

const leaf=`mesh Triangle {
  vert(vec3(0.0));vert(vec3(1.0,0.0,0.0));vert(vec3(0.0,1.0,0.0));tri(0,1,2)
}
material M {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz}}}
pub part Leaf(c:vec3){place Triangle with M tint vec4(c,1.0)}`;
const kit=`use a from "./unit.wl"
part Arm(c:vec3) {
  mount a.Leaf(c) at translate(vec3(1.0,0.0,0.0))
}
part Frame() {
  mount Arm(#cc1111) at Transform{rot:yaw(90deg),scale:vec3(2.0)}
}`;
const fit='mount Frame() at translate(vec3(1.0,2.0,3.0))';
const files={'unit.wl':leaf};
test('a cross-module assembly produces identical static and moving instances with local transforms',()=>{
  const code=kit+'\nworld{'+fit+'}\n'+VIEW.replace(/\}\s*$/,';'+fit+' }');
  const c=compile(mem,{...src(code,files),inspectParts:true});
  const p=instantiate(c);
  p.init();p.view();
  assert.equal(c.meta.nStatic,1);
  assert.equal(p.i32[c.meta.layout.n_dyn.addr>>2],1);
  const start=c.meta.layout.insts.addr>>2;
  assert.deepEqual(p.i32.slice(start,start+16),p.i32.slice(start+16,start+32));
  const [frame]=c.parts, [arm]=frame.children, [unit]=arm.children;
  assert.deepEqual([frame.part,arm.part,unit.part],['main.Frame','main.Arm','unit.Leaf']);
  assert.equal(unit.scale,2);
  assert.equal(frame.instances,1);
  unit.pos.forEach((x,i)=>assert.ok(Math.abs(x-[1,2,1][i])<1e-5));
  assert.deepEqual([...p.f32.slice(start,start+3)],unit.pos);
  assert.equal(c.ir.layout.assembly,undefined);
  assert.deepEqual(c.wasm,compile(mem,src(code,files)).wasm);
});
test('hierarchy preserves empty siblings, repeated mounts and object counts without tracing the player',()=>{
  const c=build(leaf+`
    part Empty(){}
    part Pack(){mount Empty();for i in 0..3 {mount Leaf(#ffaaee)}}
    world {mount Pack();mount Empty();mount Pack()}`,{inspectParts:true});
  assert.deepEqual(c.parts.map(p=>[p.instances,p.children.length]),[[3,4],[0,0],[3,4]]);
  assert.equal(c.meta.nStatic,6);
  assert.equal(c.parts[0].children[0].instances,0);
  assert.ok(!c.ir.funcs.some(f=>/begin_part|end_part/.test(f.name)));
});
test('mate aligns displaced sockets, rotated scaled plugs and positions without inverse matrices',()=>{
  const c=build(`use sp from "std/space"
    state residual:f32=123.0
    on start {
      let a=transform(vec3(-2.0,3.0,5.0),yaw(37deg),vec3(0.5))
      let b=transform(vec3(0.5,2.0,1.0),axis_angle(vec3(1.0,0.0,0.0),-26deg),vec3(1.3))
      let x=sp.mate(a,b)*b
      residual=distance(x.pos,a.pos)+distance(x.scale,a.scale)+distance(x.rot.xyz,a.rot.xyz)+abs(x.rot.w-a.rot.w)
    }`);
  const p=instantiate(c);p.init();
  assert.ok(p.state('main.residual')<1e-5);
});
test('bad mounts fail before shipping, including cycles, effect leaks and lost shear',()=>{
  for(const [body,re] of [
    ['world {Leaf(#ffff00)}',/use .*mount/],
    ['world {mount Leaf()}',/takes 1 arguments?/],
    ['world {mount vec3()}',/part/],
    ['world {mount print()}',/part/],
    ['fn bad(){}\nworld {mount bad()}',/only a part/],
    ['part U(){mount V()}\npart V(){mount U()}',/cannot contain itself/],
    ['part U(){draw Triangle with M}',/inside a part/],
    ['fn lost(){mount Leaf(#ffaaee)}\npart Parent(){lost()}',/must itself be a part/],
    ['state x:i32=1\npart U(){let k=x}',/part/],
    ['on tick(dt){mount Leaf(#ffff00)}',/mounts a part/],
    ['part Test(){require(true,"size")}\non view(a){mount Test()}',/build-time constraint/]
  ]) {
    const errs=diagnose(leaf+'\n'+body+VIEW).filter(d=>d.severity==='error');
    assert.match(JSON.stringify(errs),re,body+' '+JSON.stringify(errs));
  }
  for(const bad of ['scale:vec3(0.0)','scale:vec3(1.0,2.0,1.0)','rot:quat(0.0,0.0,0.0,0.0)'])
    assert.throws(()=>build(leaf+'\nworld {mount Leaf(#ffff00) at Transform{'+bad+'}}'),/mount Leaf needs/);
  assert.throws(()=>build('part Slot(w:f32){require(w>0.2,"slot too narrow")}\nworld{mount Slot(0.1)}'),/slot too narrow/);
});
