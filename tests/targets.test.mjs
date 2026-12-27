import test from 'node:test';
import assert from 'node:assert/strict';
import {WordSpan} from '../runtime/vector.js';
import {ports} from '../runtime/ports.js';
import {instantiate} from '../wl.mjs';
import {build,VIEW,diagnose} from './util.mjs';
import {webPage} from '../src/web.mjs';
import {strokeSteps} from '../runtime/ink.js';
import {surfaceSpan} from '../src/mesh.mjs';

test('typed host batches are atomic, outputs are copied and tracks follow simulation time',()=>{
  const p=instantiate(build(`
input phase:f32=0.0
input cursor:vec2=vec2(0.0)
input gate:bool=false
input count:i32=1
output result:vec2=vec2(0.0)
output level:f32=0.0
output live:bool=false
timeline envelope: 1s {
  track mixIn:f32 smooth {
    0s => 0.0
    1s => 1.0
  }
}
on tick(_dt) {
 result=cursor*f32(count)
 live=gate
 level=envelope.mixIn(phase)
}`));
  p.init();
  const {api,advance}=ports(p);
  api.write({cursor:[0.5,1],count:2,gate:true});
  for(const bad of [{cursor:[0]},{gate:1},{count:3.2},{cursor:[NaN,0]},{phase:1e45},{result:[0,0]},{missing:1}])
    assert.throws(()=>api.write({count:7,...bad}));
  p.tick();
  assert.deepEqual(api.read(),{result:[1,2],level:0,live:true});
  api.read().result[0]=100;
  assert.deepEqual(api.read('result').result,[1,2]);
  assert.throws(()=>api.read('cursor'));
  assert.throws(()=>api.track('gate'));
  const host=api.track('phase',{limit:3});
  host.append([[0,0],[1,1]]);
  assert.throws(()=>host.append([[2,2],[1,3]]));
  assert.equal(host.length,2);
  advance(.25);p.tick();assert.equal(api.read().level,.15625);
  host.pause();advance(32);p.tick();assert.equal(host.time,.25);
  host.seek(.5);p.tick();assert.equal(api.read().level,.5);
  host.resume();advance(.5);p.tick();assert.equal(api.read().level,1);
  host.append([[2,.75],[3,0]]);
  assert.equal(host.length,3);
  host.seek(2);p.tick();assert.equal(api.read().level,.84375);
  assert.throws(()=>api.write({phase:1}));
  host.clear();p.tick();assert.equal(api.read().level,0);
  host.append([[0,.5]]);host.close();
  assert.throws(()=>host.resume());
  api.write({phase:0});
  const xy=api.track('cursor',{mode:'smooth'});
  xy.append([[0,[0,0]],[1,[1,2]]]);
  xy.seek(.25);p.tick();assert.deepEqual(api.read().result,[.3125,.625]);
  const flag=api.track('gate',{mode:'step'});
  flag.append([[0,false],[1,true]]);advance(.5);p.tick();assert.equal(api.read().live,false);
  advance(.5);p.tick();assert.equal(api.read().live,true);
});

test('reject invalid image, port, paint and stage use before generating shaders',()=>{
  for(const code of [
    'texture X[0,32]', 'texture X[8192,16]', 'texture X[4,4] linear {}',
    'texture X[4,4] { camera{eye:vec3(2.0),look:vec3(0.0)} }',
    'texture X[4,4] { let q=sample2d(X,vec2(0.0)) }',
    'texture X[4,4]\non tick(_d){let a=sample2d(X,vec2(0.0))}',
    'input number:i32=0\non tick(_d){number=2}',
    'state a:i32=0\ntexture X[1,1]{a=1}',
    'output a:[i32;2]=[0,1]',
    'material Foo { varying(v){return v.uv} surface(f){return Surface{albedo:vec3(1.0),normal:f.normal}} }',
    'material Foo {surface(f){return Surface{albedo:sample2d(Nope,f.uv).xyz,normal:f.normal}}}',
    'program "bad" {transparent:true}\nsky(d){return d}'
  ])assert.ok(diagnose(code+VIEW).some(x=>x.severity==='error'),code);
});

test('web output omits unused target modules, pure vector stays GPU free',()=>{
  const vector=webPage(build(''));
  assert.doesNotMatch(vector,/function textureBank|function ports|requestAdapter/);
  const direct=build(`use s from "std/stock"
material Color display {surface(f){return Surface{normal:f.normal,albedo:vec3(0.5)}}}
world {place s.Panel with Color at translate(vec3(0.0))}`);
  assert.equal(direct.meta.output,'direct');
  assert.doesNotMatch(webPage(direct),/fn grade_fs|function textureBank/);
});

test('subdivision bounds the cubic chord error, including magnification, and rejects cusps',()=>{
  assert.equal(strokeSteps([0,0,10,0,-10,0,0,0,2],0),0);
  assert.equal(strokeSteps([0,0,0,0,0,0,0,0,2],0),0);
  const cubic=(a,t,k)=>a[k]*(1-t)**3+3*a[k+2]*t*(1-t)**2+3*a[k+4]*t*t*(1-t)+a[k+6]*t**3;
  let accepted=0;
  for(let i=0;i<150;i++){
    const a=[0,0,44,Math.sin(i)*73,106,Math.cos(i)*78,156,7,4];
    for(const scale of [0.5,1,2,4]){
      const n=strokeSteps(a,0,scale);
      if(!n)continue;
      accepted++;
      for(let j=0;j<n;j++){
        for(const t of [.25,.5,.75]){
          const e=k=>cubic(a,(j+t)/n,k)-(1-t)*cubic(a,j/n,k)-t*cubic(a,(j+1)/n,k);
          assert.ok(Math.hypot(e(0),e(1))*scale<=.1250001);
        }
      }
    }
  }
  assert.ok(accepted>480);
});

test('UV spans handle reversed winding, tiling and singular charts without inflating the footprint',()=>{
  const pos=[0,0,0,4,0,1,0,6,0];
  const uv=[0,0,2,0,0,3];
  for(const idx of [[0,1,2],[2,1,0],[1,2,0]])assert.deepEqual(surfaceSpan({pos,uv,idx}),[2,0,.5,0,2,0]);
  assert.deepEqual(surfaceSpan({pos,uv:uv.map(()=>0),idx:[0,1,2]}),Array(6).fill(0));
});

test('retained word ranges reproduce every bit, including shrink, append, packed NaNs and signed zero',()=>{
  const source=new Int32Array(270),offset=13,resident=new Int32Array(257),span=new WordSpan();
  let previous;
  function check(n){
    const next=source.slice(offset,offset+n);
    const changed=span.update(source,offset,n);
    assert.equal(changed,!previous||previous.length!==n||next.some((x,i)=>x!==previous[i]));
    if(span.length){
      assert.ok(span.first+span.length<=n);
      resident.set(span.data.subarray(span.first,span.first+span.length),span.first);
    }
    assert.deepEqual(resident.slice(0,n),next);
    previous=next;
    return [span.first,span.length];
  }
  check(0);check(0);
  source.set([1,2,3,4,5,6,7],offset);check(7);
  source[offset+4]=0x7fc00001;assert.deepEqual(check(7),[4,1]);
  source[offset+4]=0x7fc00002;assert.deepEqual(check(7),[4,1]);
  source[offset+1]=0x80000000;source[offset+4]=0;assert.deepEqual(check(7),[1,4]);
  assert.deepEqual(check(4),[4,0]);assert.deepEqual(check(6),[4,2]);
  for(let i=1;i<=900;i++){
    source[offset+(47*i)%257]=Math.imul(i,0x94372107);
    check((97*(i>>2))%258);
  }
});

test('constant texture inference follows helpers and excludes view or simulation inputs',()=>{
  const code=`use f from "./ink.wl"
input k:f32=0.0
uniform tint:f32=0.1
fn nested(){f.label(k)}
texture Single[64,64]{f.label(10.0)}
texture Host[64,64]{nested()}
texture Film[64,64]{f.label(now())}
texture Lens[64,64]{f.label(hud_size().x)}
texture State[64,64]{f.from_state()}
texture Keys[64,64]{if key("KeyQ"){f.label(2.0)}}
texture Uniform[64,64]{f.label(tint)}
texture External[64,64]
`;
  const lib=`state q:f32=0.0
pub fn label(x:f32){
 rect(vec2(0.0),vec2(64.0),vec4(1.0),3.0)
 text(vec2(x,3.0),8.0,vec4(0.0),LEFT,"Time {x:.2}")
}
pub fn from_state(){label(q)}`;
  const {meta}=build(code,{}, {'ink.wl':lib});
  assert.deepEqual(meta.textures.filter(t=>t.constant).map(t=>t.name),['Single']);
});

test('only the simultaneous material working set requests higher adapter limits',()=>{
  const ids=Array.from({length:17},(_,i)=>i);
  const p=build(`use s from "std/stock"
    ${ids.map(i=>`texture T${i}[1,1]`).join('\n')}
    material Full display {surface(f){
      return Surface{normal:f.normal,albedo:(${ids.map(i=>`sample2d(T${i},f.uv).xyz`).join('+')})/17.0}
    }}
    world{place s.Panel with Full at translate(vec3(0.0))}`);
  assert.equal(p.meta.requiredLimits.maxSampledTexturesPerShaderStage,17);
  assert.equal(p.meta.requiredLimits.maxSamplersPerShaderStage,undefined);
  assert.equal(p.meta.samplers.length,1);
  assert.ok(p.diags.json().some(d=>d.code==='W0305'));
  assert.ok(webPage(p).includes('maxSampledTexturesPerShaderStage'));
});
