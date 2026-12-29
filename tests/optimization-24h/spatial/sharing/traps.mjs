import assert from 'node:assert/strict';
import {src} from '../../../util.mjs';
import {same,sha} from '../harness.mjs';

const fixture=`use e from "transfer.wl"
network grid(a:e.Cell,b:e.Cell,c:e.Cell,d:e.Cell,air:e.Bath){
  body a,b,c,d
  environment air
  inject a=1.0
  probe bridge(a,d)
  solve a,b,c,d,bridge
}
input active:bool=false
input via:f32=1.0
input live:f32=0.0
input middle:i32=2
input tag:i32=1
input trap:i32=1
output status:i32=0
output contact:f32=0.0
output value:f32=0.0
fn cell(i:i32)->e.Cell{return e.Cell{live:0.0,via:1.0,active:false,tag:1,unused:0,id:i}}
on tick(_dt){
  let a=e.Cell{live:live,via:via,active:active,tag:tag,unused:5/trap,id:0}
  let q=grid(a,cell(1),cell(middle),cell(3),e.Bath{g:1.0})
  status=q.status
  contact=q.bridge_info.gain
  value=q.a
}
on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}`;
const law=`pub struct Cell {live:f32,via:f32,active:bool,tag:i32,unused:i32,id:i32}
pub struct Bath {g:f32}
pub struct Exchange {area:f32=0.0,gain:f32=0.0,status:i32=0}
pub fn reference(r:Bath)->f32{return 0.0}
pub fn jointProperties(r:Bath)->f32{return r.g}
pub fn surfaceProperties(r:Bath)->f32{return r.g}
pub fn exposed(c:Cell,d:f32,masked:f32)->Exchange{return Exchange{gain:c.via*d}}
pub fn between(a:Cell,b:Cell,d:f32)->Exchange{
  if b.id==2{let _check=6/a.tag}
  if a.active{return Exchange{gain:a.via}}
  return Exchange{gain:if bits(a.live)<0 {2.0} else {d}}
}`;
const generations=p=>p.c.report.relationCache.slice(0,3).map(r=>p.w.i32[r.base>>2]);
export function traps(opt,pair){
  const duo=pair({text:fixture},{...src(fixture,{'transfer.wl':law}),opt});
  const [a,b]=duo,trace=[];
  const keys=b.c.report.relationCache.flatMap(r=>r.sharedKeys??[]);
  const {base,width}=keys[0];
  const g={base,width,uses:keys.filter(k=>k.base===base).length};
  assert.equal(g.uses,3);
  const version=()=>b.w.i32[g.base>>2];
  function check(name,options,expect){
    for(const p of duo){
      if(expect===null)assert.throws(()=>p.step(options),/division by zero/,name);
      else assert.equal(p.step(options).contact,expect,name);
    }
    same(duo);
    assert.deepEqual(generations(a),generations(b));
    trace.push({name,generations:duo.map(generations),version:version(),stateSha:sha(a.state)});
  }
  check('cold',{},1);
  assert.equal(version(),1);
  // Force the next counter increment to wrap and collide with an old client.
  b.w.i32[g.base>>2]=-1;
  for(const p of duo)p.w.f32[p.c.meta.state['main.live'].addr>>2]= -0;
  check('wrap signed zero',{},2);
  assert.equal(version(),1);
  check('restore +0',{live:0},1);
  const restore=Buffer.from(a.state);
  check('partial miss, second relation traps',{tag:0,via:3,active:true},null);
  check('trap repeated after first relation hit',{},null);
  check('same shared projection, trap disabled by other operand',{middle:1},3);
  check('discarded operand still evaluated',{trap:0},null);
  for(const p of duo)p.state.set(restore);
  check('restore with scratch intact',{},1);
  check('unused field only',{trap:2},1);
  return {opt,group:g,trace};
}
