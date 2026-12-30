import assert from 'node:assert/strict';
import test from 'node:test';
import {build,diagnose,VIEW,run,src,mem} from './util.mjs';
import {compile,createCheckSession} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {declarations,stripped} from './optimization-24h/language/source.mjs';

function sameArtifact(a,b){
  assert.deepEqual(a.diags.json(),[]);
  assert.deepEqual(b.diags.json(),[]);
  assert.deepEqual(a.meta,b.meta);
  assert.ok(Buffer.from(a.wasm).equals(Buffer.from(b.wasm)),'Wasm differs');
  assert.equal(a.wgsl,b.wgsl);
}
test('initial values determine scalar and vector storage before typed lowering',()=>{
  const original=`const COUNT:i32=3
const SPEED:f32=1e-2
const SHADE:vec3=#f9b631
state cells:[f32;COUNT]=[0.0;COUNT]
state low:i32=(-2147483648)
state offset:f32=(-12.5)
state flip:bool=true
input delay:f32=125ms
output angle:f32=-45deg
output point:vec2=vec2(0.0)
uniform tint:vec4=vec4(SHADE,1.0)
on tick(dt){
  cells[0]=delay+offset
  point=vec2(cells[0],angle)
  flip=!flip
}
sky(d){return tint.xyz*(d.y+SPEED)}`;
  const alt=stripped(original,declarations('mem',original));
  assert.match(alt,/state cells:\[f32;COUNT\]/);
  for(const opt of [false,true]){
    const a=build(original,{opt}),b=build(alt,{opt});
    sameArtifact(a,b);
    const p=instantiate(b);p.init();p.tick();p.view();
    assert.equal(p.state('main.low'),-2147483648);
    assert.deepEqual(p.state('main.point'),[-12.375,Math.fround(-Math.PI/4)]);
    assert.equal(p.state('main.flip'),0);
    assert.equal(p.state('main.delay'),0.125);
  }
});
test('configured imports retain literal type, minimum and distinct state instances',()=>{
  const module=`@option(1) pub const WIDTH=3
@option pub const DELTA=0.75
state pending=0.0
pub fn accrue(){pending+=f32(WIDTH)*DELTA}
pub fn value()->f32{return pending}`;
  const imports={'cell.wl':module};
  const code=`use a from "cell.wl"
use b from "cell.wl"
use c from "cell.wl" with {WIDTH:2,DELTA:1.0}
state result=0.0
on start{a.accrue();c.accrue();result=b.value()+c.value()}`;
  const p=run(code,0,{},imports);
  assert.equal(p.state('main.result'),4.25);
  for(const option of ['WIDTH:1.0','WIDTH:0','DELTA:1']){
    const ds=diagnose('use a from "cell.wl" with {'+option+'}'+VIEW,imports);
    assert.ok(ds.some(d=>d.code==='E0211'),JSON.stringify(ds));
  }
});
test('generated key bindings and output labels use inferred storage and initial value',()=>{
  const p=run(`@choices("日","夜") @keys("KeyD") @reset("Digit0") output sunlit=false
@range(-2,3,1) @keys("KeyA","KeyB") @reset("Digit0") state shift=-1
on tick(dt){print("{sunlit.label} {shift}")}`,0);
  for(const [key,line] of [['KeyD','夜 -1'],['KeyA','夜 0'],['Digit0','日 -1']]){
    p.key(key,1);p.key(key,0);p.tick();
    assert.deepEqual(p.drain().prints,[line]);
  }
});
test('ambiguous initializers require an annotation with the initializer as the diagnostic site',()=>{
  for(const expr of ['value','f(3)','a.vec3(1.0)','a[1]','[0.0;2]','[1,2]','1.0+2.0','if true {1} else {0}','"a"']){
    const ds=diagnose('state x='+expr+VIEW);
    assert.ok(ds.some(d=>d.code==='E0110'&&d.line===1&&d.col===9&&d.help.includes('x: Type')),JSON.stringify(ds));
  }
  const [unknown]=diagnose('state x=Thing{field:2}'+VIEW);
  assert.deepEqual([unknown.code,unknown.line,unknown.col],['E0212',1,9]);
  assert.match(unknown.message,/unknown type .*Thing/);
  assert.deepEqual(diagnose('const k:i32=1+2\nstate x:i32=k\nstate y:[i32;2]=[0;2]'+VIEW),[]);
});
test('omission never changes numeric coercion, mutability or effects',()=>{
  for(const [s,code] of [
    ['state x=vec3(0)','E0223'],['uniform y=vec4(0.0,0.0)','E0223'],
    ['input x=2.0\non tick(dt){x=1.0}','E0226'],
    ['const x=5furlong','E0102'],
    ['state x:f32=0','E0203'],['state x=0\non tick(dt){x=0.5}','E0203'],
    ['state x=0.0\nsky(d){return vec3(x)}','E0240'],
    ['const x=1\nstate y:[i32;x]=[1,2]','E0203']
  ]){
    const ds=diagnose(s+VIEW);
    assert.ok(ds.some(d=>d.code===code),s+' '+JSON.stringify(ds));
  }
});
test('a type change invalidates an unchanged importing caller and recovers after repair',()=>{
  const main='use m from "cell.wl"\nstate x:f32=m.GAIN'+VIEW;
  let gain='pub const GAIN=1.0';
  const {readFile}=src(main,{'cell.wl':gain});
  const check=createCheckSession(mem,{readFile:path=>path.endsWith('/cell.wl')?gain:readFile(path)});
  assert.deepEqual(check().json(),[]);
  gain='pub const GAIN=1';
  const d=check();
  assert.ok(d.errors.some(e=>e.code==='E0203'));
  assert.ok(d.incremental.reused.some(path=>path.endsWith('main.wl')));
  gain='pub const GAIN=0.5';
  assert.deepEqual(check().json(),[]);
  sameArtifact(compile(mem,src(main,{'cell.wl':gain})),compile(mem,src(main,{'cell.wl':'pub const GAIN:f32=0.5'})));
});
