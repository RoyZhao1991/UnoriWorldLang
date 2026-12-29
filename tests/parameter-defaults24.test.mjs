import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,VIEW,run} from './util.mjs';

test('defaults are lexical constants per module instance, explicit arguments win',()=>{
  const module=`@option pub const COUNT=3
const INTERVAL=125ms
pub fn amount(n:i32=COUNT*2,dt:f32=INTERVAL,reverse:bool=false)->f32{
  let x=f32(n)*dt
  return if reverse {-x} else {x}
}`;
  const code=`use a from "cell.wl"
use b from "cell.wl" with {COUNT:6}
const COUNT=9
output total=vec4(0.0)
on tick(_dt){let INTERVAL=10.0
  total=vec4(a.amount(),b.amount(),b.amount(COUNT),a.amount(2,INTERVAL,true))
}`;
  const p=run(code,1,{}, {'cell.wl':module});
  assert.deepEqual(p.state('main.total'),[0.75,1.5,1.125,-20]);
});

test('defaulted and explicit arguments produce identical CPU, ink and shader programs',()=>{
  const code=`fn tint(v:vec3,base:vec4=vec4(#638a09,0.5),gain:f32=0.125)->vec3{return v*gain+base.xyz}
fn pin(x:f32=0.125)->f32{return x}
output value=0.0
on start{value=pin()}
sky(d){return tint(d)}
on view(a){rect(vec2(0.0),vec2(4.0),vec4(tint(vec3(a)),1.0))
  camera{eye:vec3(0.0,1.0,5.0),look:vec3(0.0)}
}`;
  const explicit=code.replace('pin()','pin(0.125)').replace('tint(d)','tint(d,vec4(#638a09,0.5),0.125)')
    .replace('tint(vec3(a)),1.0))','tint(vec3(a),vec4(#638a09,0.5),0.125),1.0),0.0)');
  for (const opt of [true,false]){
    const a=build(code,{opt}),b=build(explicit,{opt});
    assert.equal(a.wgsl,b.wgsl);
    assert.deepEqual(a.meta,b.meta);
    assert.ok(Buffer.from(a.wasm).equals(Buffer.from(b.wasm)));
  }
});

test('f32 defaults preserve signed zero and round each operation before substitution',()=>{
  const code=`fn probe(a:f32=-0.0,b:f32=(16777216.0+1.0)-16777216.0)->vec2{return vec2(a,b)}
output pair=vec2(1.0)
on tick(_dt){pair=probe()}`;
  for (const opt of [false,true])
    assert.deepEqual(run(code,1,{opt}).state('main.pair'),[-0,0]);
});

test('equation helpers inherit material defaults without defaulting the unknown',()=>{
  const eq=`const SCALE=3.0
fn scale(x:f32,k:f32=SCALE)->f32{return x*k}
@equation pub fn law(x:f32,b:f32=6.0)->f32{return scale(x)-b}`;
  const code=`use cell from "./cell.wl"
output s=vec4(0.0)
on tick(_dt){
  let j=cell.law_eval(5.0)
  let r=cell.law_solve(0.0,0.0001)
  let roots=cell.law_roots()
  s=vec4(j.value,j.dx,r.point,roots.points.x)
}`;
  for(const opt of [false,true]){
    const p=run(code,1,{opt},{'cell.wl':eq});
    assert.deepEqual(p.state('main.s'),[9,3,2,2]);
  }
});

test('default diagnostics check unused functions, cycles, arity, captures and traps',()=>{
  for (const [code,part] of [
    ['fn f(x:f32=0.0,y:f32){}','required parameter'],
    ['fn f(x:f32=0){}','expected f32'],
    ['fn f(x:f32=1.0/0.0){}','finite compile-time'],
    ['fn f(x:i32=-2147483648/-1){}','finite compile-time'],
    ['fn f(x:i32=1/0){}','division by zero'],
    ['fn f(x:f32,y:f32=x){}','unknown name'],
    ['fn f(x:f32=f())->f32{return x}','cyclic parameter'],
    ['state dirty=1.0\nfn f(x:f32=dirty){}','state'],
    ['fn g()->f32{return 1.0}\nfn f(x:f32=g()){}','finite compile-time'],
    ['fn f(x:f32,y:f32=0.0){}\non start{f()}','1 to 2'],
    ['fn f(x:f32=3.0){}\non start{f(1.0,2.0)}','0 to 1'],
    ['fn f(x:f32=3.0){}\non start{f(1)}','expected f32'],
    ['event pulse(value:f32=1.0)','expected'],
    ['part tail(x:f32=1.0){}','expected'],
  ]){
    const ds=diagnose(code+VIEW);
    assert.ok(ds.length&&JSON.stringify(ds).includes(part),code+' '+JSON.stringify(ds));
  }
});
