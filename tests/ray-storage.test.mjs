import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {mem,src,VIEW,diagnose} from './util.mjs';

const text=name=>readFileSync(new URL('../acceptance/07/'+name+'.wl',import.meta.url),'utf8');
const scene=text('mirror-storage'),motion=text('mirror-storage-motion');
const build=(code,release=false)=>compile(mem,{...src(code),portable:true,verify:validate,release});
const table=(m,slots)=>slots.map(i=>m.cells[i].name);
const declaration=(s,g,b,id)=>new RegExp('@group\\('+g+'\\)\\s*@binding\\('+b+'\\)\\s*var<storage,\\s*read>\\s*'+id+':').test(s);

test('07.03 mirrored tables share typed identifiers and exclude unreachable and compute-only inputs',()=>{
  for(const release of [false,true]){
    const c=build(scene,release),m=c.meta;
    assert.ok(c.proof.ok);
    assert.deepEqual(table(m,m.rayCells),['dye','veil','panel']);
    assert.deepEqual(m.cells.map(v=>v.type),['vec4f','f32','vec4f']);
    assert.equal(m.requiredLimits,undefined);
    assert.ok(!m.rayFields&&!m.rayDeform&&!m.compute.readbacks);
    assert.equal(m.compute.buffers.length,4);
    for(const [i,slot] of m.rayCells.entries()){
      const b=m.cells[slot];
      assert.ok(declaration(m.rayShader,1,i,b.id));
      assert.ok(declaration(c.wgsl,0,b.binding,b.id));
    }
    assert.match(m.rayShader,/wl_cell_0\[clamp\(/);
    assert.ok(webPage(c).includes('rayStorageBindings'));
  }
});

test('07.03 shared helper loads for a dynamic texture use a separate bind group and bounded indices',()=>{
  const code=text('texture-reflection').replace('fn chartColor',`storage power:[f32;4]
compute fill(i) start -> power {return f32(i)}
fn strength(k:i32)->f32{return power[k]}
fn chartColor`).replace('sample2d(Chart,uv).xyz','sample2d(Chart,uv).xyz*strength(i32(uv.x*8.0)-2)');
  for(const release of [false,true]){
    const {meta:m}=build(code,release);
    assert.deepEqual(m.rayImages.ids,[0]);
    assert.deepEqual(m.rayCells,[0]);
    assert.ok(declaration(m.rayShader,2,0,'wl_cell_0'));
    assert.match(m.rayShader,/wl_cell_0\[clamp\([^,]+,\s*0i,\s*3i\)\]/);
  }
  const c=build(code.replace('tint vec4(1.0,1.0,0.72,1.0)','radiance vec3(0.1)'));
  assert.equal(c.meta.cells.length,1);
  assert.equal(c.meta.rayCells,undefined);
  assert.ok(!webPage(c).includes('rayStorageBindings'));
});

test('07.03 displacement, custom attributes and emission bind exactly their own storage dependencies',()=>{
  for(const release of [false,true]){
    const {meta:m}=build(motion,release),d=m.rayDeform;
    assert.deepEqual(table(m,m.rayCells),['watts']);
    assert.deepEqual(table(m,d.cells).sort(),['cursor','path','tones']);
    assert.deepEqual(table(m,d.positionCells).sort(),['cursor','path']);
    assert.ok(!m.requiredLimits);
    for(const [i,s] of d.cells.entries()){
      assert.ok(declaration(d.code,1,i,m.cells[s].id));
      assert.ok(!m.rayShader.includes(m.cells[s].id));
      const position=d.positionCells.includes(s),bits=m.motion.cells;
      assert.ok(bits.vertex&(1<<s));
      for(const mask of [bits.displaced,bits.casters])assert.equal(!!(mask&(1<<s)),position);
    }
  }
});

function many(n,field){
  const arrays=Array.from({length:n},(_,i)=>'storage x'+i+':[vec4;2]').join('\n');
  const total=Array.from({length:n},(_,i)=>'x'+i+'[0]').join('+');
  return `use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true,rayEnvironment:true}
${arrays}
state grid:[vec4;4]=[vec4(0.1);4]
material Elevation {surface(f){
  let a=${total}${field?'+sample_field(grid,2,f.uv)':''}
  return Surface{normal:f.normal,albedo:a.xyz}
}}
world { place s.Panel with Elevation at Transform{} }
${VIEW}`;
}
test('07.03 exact stage limits account for fields, keep the screen tile index out and preserve six-input checks',()=>{
  for(const n of [4,5,6])for(const field of [false,true]){
    const c=build(many(n,field)),count=3+n+Number(field);
    assert.equal(c.meta.rayCells.length,n);
    assert.equal(c.meta.requiredLimits?.maxStorageBuffersPerShaderStage,count>8?count:undefined);
    assert.equal(c.diags.json().filter(d=>d.code==='W0308').length,Number(count>8));
  }
  assert.throws(()=>build(many(7,false)),/maximum of six/);
  assert.ok(diagnose('storage buf:[f32;1]\non tick(dt){let x=buf[0]}'+VIEW).some(d=>d.severity==='error'));
});

test('07.03 a sky-only storage dependency invalidates the environment without activating secondary shading',()=>{
  const c=build('storage t:[vec4;2]\ncompute fill(i) start -> t {return vec4(f32(i))}\nsky(d){return t[0].xyz}\n'+VIEW);
  assert.equal(c.meta.motion.cells.sky,1);
  assert.equal(c.meta.motion.cells.vertex,0);
  assert.equal(c.meta.rayCells,undefined);
  assert.ok(!webPage(c).includes('rayStorageBindings'));
});
