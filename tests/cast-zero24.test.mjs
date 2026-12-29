import test from 'node:test';
import assert from 'node:assert/strict';
import {run,rng,build} from './util.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {foldE} from '../src/opt.mjs';
import {SEM,bitsOf} from '../verify/sem.mjs';

const sample=`
state direct=0
state viaLocal=0
state viaCall=0
state fromDefault=0
state minusZero=0
state raw=0
state negative=0
fn narrow(x:f32)->i32{return i32(x)}
fn inspect(x:f32=f32(i32(-0.25)))->i32{return bits(x)}
on tick(_dt){
  let x= -0.25
  direct=bits(f32(i32(-0.25)))
  viaLocal=bits(f32(i32(x)))
  viaCall=bits(f32(narrow(x)))
  fromDefault=inspect()
  minusZero=bits(f32(i32(-0.0)))
  raw=inspect(-0.0)
  negative=bits(f32(i32(-1.75)))
}`;
for(const opt of [false,true])test('zero from integer conversion is positive, opt='+opt,()=>{
  const p=run(sample,1,{opt});
  for(const k of ['direct','viaLocal','viaCall','fromDefault','minusZero'])
    assert.equal(p.state('main.'+k),0,k);
  assert.equal(p.state('main.raw'),-2147483648);
  assert.equal(p.state('main.negative'),-1082130432);
});

test('folded saturating conversions agree with independent bit semantics',()=>{
  const u=new Uint32Array(1),f=new Float32Array(u.buffer);
  const op='i32.trunc_sat_f32_s',back='f32.convert_i32_s';
  const next=rng(251);
  function check(bits){
    u[0]=bits;
    const v=SEM[op](bits);
    const result=foldE({o:'u',op,t:'i32',a:{o:'c',t:'f32',v:f[0]}});
    assert.equal(result.v,v|0);
    const restored=foldE({o:'u',op:back,t:'f32',a:result});
    assert.equal(bitsOf('f32',restored.v),SEM[back](v));
  }
  for(const sign of [0,0x80000000])for(let exponent=0;exponent<256;exponent++)
    for(const fraction of [0,1,0x3fffff,0x7ffffe,0x7fffff,next()&0x7fffff])
      check((sign|(exponent<<23)|fraction)>>>0);
});

// A user law can observe the difference across calls to the same network.
const body=`use e from "toy.wl"
network grid(a:e.Cell,b:e.Cell,air:e.Bath){
  body a,b
  environment air
  inject a=1.0
  probe bridge(a,b)
  solve a,b,bridge
}
input other:bool=false
output status:i32=0
output contact:f32=0.0
output side:i32=0
on tick(_dt){
  let a=e.Cell{live: -0.0}
  let b=e.Cell{live:f32(i32(-0.25))}
  let q=if other {grid(a,a,e.Bath{g:1.0})} else {grid(b,a,e.Bath{g:1.0})}
  side=if other {bits(a.live)} else {bits(b.live)}
  status=q.status
  contact=q.bridge_info.gain
}`;
const law=`pub struct Cell {live:f32}
pub struct Bath {g:f32}
pub struct Exchange {area:f32=0.0,gain:f32=0.0,status:i32=0}
pub fn reference(r:Bath)->f32{return 0.0}
pub fn jointProperties(r:Bath)->f32{return r.g}
pub fn surfaceProperties(r:Bath)->f32{return r.g}
pub fn exposed(c:Cell,d:f32,masked:f32)->Exchange{return Exchange{gain:d}}
pub fn between(a:Cell,b:Cell,d:f32)->Exchange{
  return Exchange{gain:if bits(a.live)<0 {2.0} else {d}}
}`;

for(const opt of [false,true])test('the active relation follows the signed float, opt='+opt,()=>{
  const p=instantiate(build(body,{opt},{'toy.wl':law}));
  p.init();
  const {api}=ports(p);
  for(const other of [false,true,false]){
    api.write({other});p.tick();
    const {side,status,contact}=api.read();
    assert.equal(status,0);
    assert.equal(side,other?-2147483648:0);
    assert.equal(contact,other?2:1);
  }
});
