import assert from 'node:assert/strict';
import test from 'node:test';
import {build,run,diagnose,src,mem,overlay,VIEW} from './util.mjs';
import {compile,checkOnly,createCheckSession} from '../src/compile.mjs';
import {explainImpact} from '../src/impact.mjs';
import {ports} from '../runtime/ports.js';

const press=(p,k)=>{p.key(k,1);p.key(k,0);p.tick();return p.drain().prints;};
function expectError(text,code,files){
  const ds=diagnose(text+VIEW,files),d=ds.find(x=>x.code===code);
  assert.ok(d,JSON.stringify({text,ds}));return d;
}
const rows=`struct Region { tint:vec3, weight:f32 }
const regions:[Region]=[
 "甲":(#ff8000,2.0),
 "乙":Region{weight:4.5,tint:#ffffff},
 "丙":(vec3(0.5),-1.0,),
]`;
test('labels, value fields and keyboard actions share one ordinary array',()=>{
  const code=`@choices(regions.labels) @keys("KeyN","KeyP") @reset("Digit0") output current=1
const count:i32=len(regions)
`+rows+`
on tick(dt){
  let selected=regions[current]
  print("{current.label}/{regions.labels[current]} {selected.weight:.1} {selected.tint.x:.1} {count}")
}`;
  for(const opt of [false,true]){
    const p=run(code,0,{opt});
    for(const [k,r] of [['KeyN','丙/丙 -1.0 0.5 3'],['KeyN','甲/甲 2.0 1.0 3'],
        ['KeyP','丙/丙 -1.0 0.5 3'],['Digit0','乙/乙 4.5 1.0 3']])assert.deepEqual(press(p,k),[r]);
  }
  const c=build(code),impact=explainImpact(c.prog,c.diags,'current');
  assert.deepEqual(impact.domain.choices,['甲','乙','丙']);
  assert.equal(impact.choiceSource.array,'main.regions');
  assert.deepEqual(impact.choiceSource.labels.map(x=>x.line),[5,6,7]);
  assert.equal(impact.choiceSource.reference.line,1);
  assert.deepEqual(impact.direct.find(x=>x.fn.endsWith('on tick')).read,[10,11]);
});

test('scalar, boolean, vector, one-field record, literal braces, grouping and old repeats',()=>{
  const code=`const speed:[f32;2]=["{{a}}":1.5,"b":-2.0,]
const flags:[bool]=["开":true,"关":false]
const shades:[vec3]=["c":#ffffff,"d":vec3(0.25)]
const rank:[i32]=[(1+2)*3,4,]
struct Box { top:i32 }
const boxes:[Box]=[(1,),(2,)]
const legacy:[i32;2]=[(1+2);2]
@choices(flags.labels) @keys("Space") state held=false
on tick(dt){
  print("{held.label}/{speed.labels[0]} {speed[1]:.1} {shades[1].y:.2} {rank[0]} {boxes[1].top} {legacy[1]}")
}`;
  const p=run(code);
  assert.deepEqual(p.drain().prints,['开/{a} -2.0 0.25 9 2 3']);
  assert.deepEqual(press(p,'Space'),['关/{a} -2.0 0.25 9 2 3']);
});

test('ordinary names, visibility, imports, configured copies and lexical scopes',()=>{
  const files={'dep.wl':`@option pub const gain:i32=2
pub struct Pair { labels:i32, power:i32 }
pub const labels:[i32;2]=[7,9]
pub const regions:[Pair]=["甲":(4,gain),"乙":(8,gain*2)]
const hidden:[i32]=["a":1,"b":2]`};
  const imports=`use north from "dep.wl" with {gain:3}
use south from "dep.wl" with {gain:9}
`;
  const code=imports+`@choices(north.regions.labels) state x=1
const local:[north.Pair]=["本":(12,5)]
on tick(dt){
  let regions=local[0]
  print("{regions.labels} {north.labels[x]} {north.regions[x].labels} {north.regions.labels[x]} {x.label} {south.regions[x].power}")
}`;
  assert.deepEqual(run(code,1,{},files).drain().prints,['12 9 8 乙 乙 18']);
  const c=build(code,{},files);
  assert.equal(explainImpact(c.prog,c.diags,'x').choiceSource.definition.line,4);
  for(const code of ['@choices(north.hidden.labels) state x=0','on tick(dt){print("{north.hidden.labels[0]}")}'])
    expectError(imports+code,'E0204',files);
  expectError(imports+'on tick(dt){let north=1; print("{north.regions.labels[0]}")}','E0206',files);
  expectError(rows+'\non tick(dt){let regions=2; print("{regions.labels[0]}")}','E0206');
});

test('a malformed row points at its own definition and duplicate labels show both positions',()=>{
  const d=expectError('const a:[i32]=[\n"甲":1,\n"甲":2,\n]','E0485');
  assert.equal(d.line,3);assert.equal(d.notes[0].line,2);
  for(const [text,code] of [
    ['const a:[i32]=[]','E0110'],
    ['const a:[i32]=["A":1,2]','E0110'],
    ['const a:[i32]=[1,"A":2]','E0110'],
    ['const a:[i32]=[" ":1]','E0110'],
    ['const a:[i32]=["{x}":1]','E0110'],
    ['const a:[i32]=[(1,2)]','E0485'],
    ['const a:[f32]=[0.0/0.0]','E0485'],
    ['fn value()->i32{return 4}\nconst a:[i32]=[value()]','E0485'],
    ['const a:[i32]=[b[0]]\nconst b:[i32]=[2]','E0485'],
    ['const a:[i32;3]=["A":1,"B":2]','E0203'],
    ['const a:[i32]=[1,2]\n@choices(a.labels) state x=0','E0485'],
    ['const a:[i32]=["A":1]\n@choices(a.labels) state x=0','E0480'],
    ['const a:[i32]=["A":1,"B":2]\n@choices(a.labels) state x=2','E0480'],
    [rows.replace('2.0),','2),'),'E0203'],
    [rows.replace('2.0),','2.0,5),'),'E0485'],
    [rows+'\non tick(dt){let name=regions.labels[0]}','E0485'],
    [rows+'\non tick(dt){print("{regions.labels[0]:.2}")}','E0485'],
    [rows+'\non tick(dt){print("{regions.labels[0]?a:b}")}','E0485'],
    [rows+'\non tick(dt){print("{regions.labels[3]}")}','E0216'],
    [rows+'\non tick(dt){print("{regions[len(regions)].weight}")}','E0216'],
  ])expectError(text,code);
});

test('a raw input remains host-owned, direct indexing traps and the domain label keeps its fallback',()=>{
  const raw=rows+'\ninput i=0 with {min:0,max:2}\n';
  for(const field of ['regions.labels[i]','regions[i].weight']){
    for(const index of [-1,3]){
      const p=run(raw+'on tick(dt){print("{'+field+'}")}',0);
      const io=ports(p);io.api.write({i:index});
      assert.equal(io.inputs().i,index);
      assert.throws(()=>p.tick(),/index out of range.*main.wl/s);
    }
  }
  const p=run(rows+'\n@choices(regions.labels) state i=0\non tick(dt){i=100;print("{i.label}")}');
  assert.deepEqual(p.drain().prints,['?']);
});

test('GPU and compute use ordinary numeric records only, requiring proven bounds at each access',()=>{
  const full=rows+`
uniform chosen=1
fn shade(i:i32)->vec3{
  let safe=clamp(i,0,len(regions)-1)
  let alias=safe
  return regions[alias].tint
}
sky(d){return shade(chosen)}
storage samples:[f32;8]
compute field(i) tick -> samples {
  var total=0.0
  for k in 0..len(regions){total+=regions[k].weight}
  return total+shade(i).x
}`;
  const spelled=full.replace(rows,`struct Region { tint:vec3, weight:f32 }
const regions:[Region;3]=[
 Region{tint:#ff8000,weight:2.0},
 Region{weight:4.5,tint:#ffffff},
 Region{tint:vec3(0.5),weight:-1.0},
]`);
  for(const opt of [true,false]){
    const a=build(full,{opt}),b=build(spelled,{opt});
    assert.equal(a.wgsl,b.wgsl);
    assert.equal(a.meta.compute.jobs[0].code,b.meta.compute.jobs[0].code);
    assert.doesNotMatch(a.wgsl+a.meta.compute.jobs[0].code,/甲|乙|丙/);
  }
  for(const expr of ['i','clamp(i,-1,2)','clamp(i,0,3)','clamp(i,2,1)']){
    const d=expectError(full.replace('clamp(i,0,len(regions)-1)',expr),'E0240');
    assert.match(d.message,/bounds/);
  }
  expectError(full.replace('let alias','var alias'),'E0240');
  expectError(full.replace('0..len(regions)','0..len(regions)+1'),'E0240');
  assert.deepEqual(diagnose(spelled.replace('clamp(i,0,len(regions)-1)','i')+VIEW),[]);
});

test('an edited imported table rechecks dependent functions and undo restores the domain',()=>{
  const files={'main.wl':`use data from "data.wl"
@choices(data.values.labels) state selected=1
fn score()->i32{return data.values[1]}
on tick(dt){print("{selected.label} {score()}")}`+VIEW};
  const opts={readFile:overlay(files)},session=createCheckSession(mem,opts);
  const good='pub const values:[i32]=["北":2,"南":5]';
  for(const text of [good,good.replace('南','北'),good.replace(',"南":5',''),good]){
    files['data.wl']=text;
    const d=session();assert.deepEqual(d.json(),checkOnly(mem,opts).json());
    assert.equal(d.errors.length===0,text===good);
  }
  assert.deepEqual(compile(mem,opts).report.domains[0].choices,['北','南']);
});

test('presentation output labels follow the ordinary choice domain',()=>{
  const code=rows+`
@choices(regions.labels) @keys("KeyT") output placeId=0
presentation {chapters:[{id:"start",title:"区域",nodes:[
  {id:"caption",kind:"text",text:"{outputs.placeId.label}"}
]}]}`;
  const c=compile(mem,src(code));
  assert.deepEqual(c.meta.presentation.outputHints['outputs.placeId.label'],['甲','乙','丙']);
  assert.deepEqual(explainImpact(c.prog,c.diags,'placeId').presentation.map(x=>x.id),['caption']);
});

test('large direct label lookups avoid domain limits without changing choice domain bounds',()=>{
  const list=Array.from({length:300},(_,i)=>'"item'+i+'":'+i+',').join('');
  const rows='const values:[i32]=['+list+']\n';
  const p=run(rows+`state index=299
on tick(dt){print("item299");print("{values.labels[index]} {values[index]}")}`);
  assert.deepEqual(p.drain().prints,['item299','item299 299']);
  expectError(rows+'@choices(values.labels) state index=0','E0480');
});

test('nested records preserve named defaults, constant references and ordinary fields named labels',()=>{
  const p=run(`struct Id { labels:i32, count:i32=4 }
struct Sensor { id:Id, color:vec3 }
const first:Id=Id{labels:9}
const tint=#ffffff
const sensors:[Sensor]=["north":(first,tint),"south":(Id{labels:2},vec3(0.25))]
@range(0,len(sensors)-1,1) @keys("KeyU","KeyD") state reading=0
on tick(dt){let s=sensors[reading];print("{sensors.labels[reading]} {s.id.labels} {s.id.count} {s.color.x:.2}")}`);
  assert.deepEqual(p.drain().prints,['north 9 4 1.00']);
  assert.deepEqual(press(p,'KeyU'),['south 2 4 0.25']);
});
test('a verified row may be read through a helper before its declaration, even on reinitialization',()=>{
  const code=`const earlier:[i32;1]=[read(0)]
fn read(i:i32)->i32{return later[i]}
const later:[i32]=["a":17]
state result=0
on tick(dt){result=earlier[0]}`;
  const p=run(code,0);
  for(let i=0;i<3;i++){p.init();p.tick();assert.equal(p.state('main.result'),17);}
});
