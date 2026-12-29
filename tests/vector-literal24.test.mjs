import test from 'node:test';
import assert from 'node:assert/strict';
import {build,run,diagnose,overlay,mem,VIEW} from './util.mjs';
import {checkOnly,createCheckSession} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

const rejected=(source,code='E0486')=>{
  const out=diagnose(source+VIEW),d=out.find(d=>d.code===code);
  assert.ok(d,JSON.stringify({source,out}));
  return d;
};

test('a known type gives a component list its width in arrays, declarations and nested records',()=>{
  const program=`type Basis=vec3
struct Frame { a:Basis, b:vec2=(1,2) }
const frames:[Frame]=["a": ((1,2,3),(4,5)), "b": ((0,1,0),(6,7))]
const points:[vec2]=[(1,2),(3,4)]
state cells:[vec2;2]=[(5,6);2]
output result:vec4=(0,0,0,0)
fn read(a:Basis=(0,1,0), offset:vec2=(0,0))->vec2{
  let b:Frame=Frame{a:(1,0,0)}
  let corner:vec2=(a.y,b.b.x)
  return (corner.x+offset.x,corner.y+offset.y)
}
on tick(dt){
  cells[1]=if dt<0.0 {(0,0)} else {(3,7,)}
  let p=read(frames[0].a,(points[1].x,cells[1].y))
  let q=read()
  result=(p.x,p.y,q.x,q.y)
}`;
  for(const opt of [true,false]){
    const p=run(program,1,{opt});
    assert.deepEqual(p.state('main.result'),[5,8,1,1]);
  }
});

test('known vectors preserve signed zero, exact literals, single evaluation and order of effects',()=>{
  const code=`state seq=0
fn next()->f32{seq+=1;return f32(seq)}
output vector:vec4=(1,1,1,1)
output limits:vec3=(-16_777_216,16_777_216,500ms)
on tick(dt){vector=(next(),-0,next(),next())}`;
  for(const opt of [true,false]){
    const p=run(code,1,{opt});
    assert.deepEqual(p.state('main.vector'),[1,-0,2,3]);
    assert.deepEqual(p.state('main.limits'),[-16777216,16777216,.5]);
    p.tick();
    assert.deepEqual(p.state('main.vector'),[4,-0,5,6]);
  }
});

test('CPU, shader, drawing and camera contexts produce identical release bytes',()=>{
  const compact=`fn paint(x:vec3)->vec3{return (x.x,x.y,0)}
sky(d){return paint((d.z,d.y,1))}
on view(a){
  camera{eye:(1,2,5),look:(0,0,0)}
  text((28,26),20.0,(1,1,1,a),LEFT,"axis")
  rect((8,2),(80,40),(1,0,0,1),8.0)
}`;
  const explicit=`fn paint(x:vec3)->vec3{return vec3(x.x,x.y,0.0)}
sky(d){return paint(vec3(d.z,d.y,1.0))}
on view(a){
  camera{eye:vec3(1.0,2.0,5.0),look:vec3(0.0,0.0,0.0)}
  text(vec2(28.0,26.0),20.0,vec4(1.0,1.0,1.0,a),LEFT,"axis")
  rect(vec2(8.0,2.0),vec2(80.0,40.0),vec4(1.0,0.0,0.0,1.0),8.0)
}`;
  for(const opt of [true,false]){
    const opts={release:true,portable:true,opt};
    const a=build(explicit,opts),b=build(compact,opts);
    assert.equal(a.wgsl,b.wgsl);
    assert.ok(Buffer.from(a.wasm).equals(Buffer.from(b.wasm)));
    assert.ok(webPage(a)===webPage(b));
  }
});

test('missing and conflicting contexts, cannot silently widen a computed i32, broadcast or use quaternions',()=>{
  for(const line of [
    'fn v(){let a=(1,2)}',
    'fn v()->quat{return (0,0,0,1)}',
    'fn v()->vec2{return (0,)}',
    'fn v()->vec2{return (0,1,2)}',
    'fn v()->vec2{return (16777217,2)}',
    'fn v()->vec2{return (-16777217,2)}',
    'fn v()->vec2{return (0xffffffff,2)}',
    'fn v()->vec2{return (1/2,1)}',
    'fn v()->vec2{return (1<<1,1)}',
    'fn v(i:i32)->vec2{return (i,1)}',
    'fn v()->vec2{return (vec2(1.0),1)}',
    'fn v()->vec2{return (true,1)}',
    'fn v()->vec2{return (1,1)+vec2(0.0)}',
    'fn v()->vec2{return normalize((1,0))}'
  ])rejected(line);
  rejected('state x:f32=1','E0203');
  rejected('state x=vec3(1,0,0)','E0223');
  rejected('const x:[i32]=[(1,2)]','E0485');
  const p=run('state x:i32=(1+2)\noutput a:vec2=(f32(1/2),1)');
  assert.deepEqual(p.state('main.a'),[0,1]);
  assert.equal(p.state('main.x'),3);
});

test('typed edits and imported parameters invalidate independently, including partial failures',()=>{
  const entry='use api from "shape.wl"\nfn local(n:f32)->vec2{return (n,1)}\non tick(dt){print("{api.read((1,2))}")}'+VIEW;
  const lib='pub fn read(p:vec2)->f32{return p.y}';
  const files={'main.wl':entry,'shape.wl':lib},options={readFile:overlay(files),explain:true};
  const session=createCheckSession(mem,options);
  for(const width of [2,2,3,2,4,2]){
    files['shape.wl']=lib.replace('vec2','vec'+width);
    const d=session();
    assert.deepEqual(d.json(),checkOnly(mem,options).json());
    assert.equal(d.json().some(d=>d.code==='E0486'),width!==2);
  }
  assert.equal(session().incremental.semantic.functions.find(f=>f.name==='local')?.result,'reused');
  for(const tail of ['(n,2)','(n,2,3)','(i32(n),1)','(n,-0)','vec2(n,1.0)']){
    files['main.wl']=entry.replace('(n,1)',tail);
    assert.deepEqual(session().json(),checkOnly(mem,options).json());
  }
});
