import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {instantiate} from '../wl.mjs';
import {grids,source} from './ray-field-fixture.mjs';
import {mem,src,VIEW,diagnose} from './util.mjs';

const scene=readFileSync(new URL('../acceptance/07/mirror-field.wl',import.meta.url),'utf8');
const binding=(s,id)=>new RegExp('@binding\\('+id+'\\)\\s*var<storage,read>\\s*sampled_cells:').test(s);
const compileScene=(code,release)=>compile(mem,{...src(code),release,portable:true,opt:release});

test('07.03 three grids in mixed Surface and Medium closures use one binding and the original raster offsets',()=>{
  for(const release of [false,true]){
    const {meta}=compileScene(scene,release);
    assert.deepEqual(meta.rayFields,[0,6,10]);
    assert.deepEqual(meta.fields.map(({base,words})=>[base,words]),[[0,24],[6,16],[10,24]]);
    assert.ok(binding(meta.rayShader,23));
    assert.equal(meta.rayShader.match(/fn grid_sample\(/g)?.length,1);
    assert.equal(meta.rayDeform,undefined);
  }
  assert.ok(diagnose(scene.replace('dye,3,uv','dye,4,uv')).some(d=>d.code==='E0233'));
});

const code=`use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true}
state cells:[vec4;4]=[vec4(0.0);4]
fn tap(uv:vec2)->vec4{return sample_field(cells,2,uv)}
fn relay(uv:vec2)->vec4{return tap(uv)}
material Paint {
  surface(f){return Surface{normal:f.normal,albedo:relay(f.uv).xyz}}
}
world{place s.Panel with Paint at Transform{}}`+VIEW;
test('07.03 shared helpers, vertex-only readers and explicit radiance allocate only the requested stages',()=>{
  for(const release of [false,true]){
    const both=code.replace('surface(f)','varying(v){return relay(v.uv)} surface(f)');
    const {meta}=compileScene(both,release);
    assert.equal(meta.fields.length,1);
    assert.deepEqual(meta.rayFields,[0]);
    assert.deepEqual(meta.rayDeform.fields,[0]);
    assert.deepEqual(meta.rayDeform.positionFields,[]);
    assert.ok(binding(meta.rayDeform.code,7));
    assert.ok(binding(meta.rayShader,23));
    const v=compileScene(both.replace('relay(f.uv)','f.attr'),release);
    assert.deepEqual(v.meta.rayDeform.fields,[0]);
    assert.equal(v.meta.rayFields,undefined);
    assert.ok(!v.meta.rayShader.includes('sampled_cells'));
    const explicit=compileScene(code.replace('at Transform{}','at Transform{} radiance vec3(0.0)'),release);
    assert.equal(explicit.meta.fields.length,1);
    assert.equal(explicit.meta.rayFields,undefined);
    assert.equal(explicit.meta.rayShader,undefined);
    const text=webPage(explicit);
    assert.ok(!/vertexFields|refitBounds|B\.fields/.test(text));
    const plain=compileScene(code.replace('relay(f.uv)','f.tint'),release);
    assert.equal(plain.meta.rayFields,undefined);
    assert.equal(plain.meta.fields,undefined);
    assert.ok(!/vertexFields|refitBounds|B\.fields|usage\.fields/.test(webPage(plain)));
  }
});


test('07.03 identically named grids in different directories preserve distinct addresses and sizes',()=>{
  for(const release of [false,true]){
    const c=compile(mem,{...src(source,grids),portable:true,release});
    const p=instantiate(c);
    p.init();
    const {fields,rayFields,rayDeform}=c.meta;
    if(!release){
      assert.deepEqual(Object.keys(c.meta.state),['main.east.grid','main.west.grid']);
      assert.deepEqual(Object.values(c.meta.state).map(s=>s.addr),fields.map(s=>s.addr));
    }
    assert.deepEqual(fields.map(({base,words})=>[base,words]),[[0,24],[6,16]]);
    assert.equal(new Set(fields.map(f=>f.addr)).size,2);
    assert.deepEqual(new Set(rayFields),new Set([0,6]));
    assert.deepEqual(rayDeform.fields,[0]);
    const values=()=>fields.map(({addr,words},i)=>p.f32[(addr>>2)+(i===0?words-1:0)]);
    assert.deepEqual(values(),[.25,.75]);
    p.key('KeyE',1);p.tick();
    assert.deepEqual(values(),[.5,.75]);
    p.key('KeyW',1);p.tick();
    assert.deepEqual(values(),[.5,.125]);
  }
});
