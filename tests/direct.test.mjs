import test from 'node:test';
import assert from 'node:assert/strict';
import {build,mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {validate} from '../verify/index.mjs';

const cell=`use form from "std/form"
mesh Cell {form.box(vec3(0.0),vec3(1.0),NO_ROTATION); displaced(0.3,0.01)}
`;
const solid='material Dye display {surface(f){return Surface{albedo:#328baa,normal:f.normal}}}';
const place='\nworld {place Cell with Dye at translate(vec3(0.0))}\n';

// Reconstruct the original sequence of triangle corners from the actual
// Wasm payload. Compare positions as IEEE-754 words, including signed zeros.
function corners(c){
  const mod=new WebAssembly.Module(c.wasm);
  const section=name=>WebAssembly.Module.customSections(mod,'world.'+name)[0];
  const words=new Uint32Array(section('vertices'));
  const Index=c.meta.indexFormat==='uint16'?Uint16Array:Uint32Array;
  const {base,lods:[[first,n]]}=c.meta.meshes[0];
  const indices=new Index(section('indices')).subarray(first,first+n);
  return {unique:new Set(indices).size,xyz:Array.from(indices,i=>{
    const j=(base+i)*8;
    return [...words.subarray(j,j+3)];
  })};
}

test('a solid display reduces distinct box corners without altering triangles or the mesh cache',()=>{
  const source=cell+solid+place;
  const fast=build(source),full=build(source,{opt:false});
  assert.equal(fast.meta.output,'direct');
  assert.ok(fast.meta.materials[0].positionOnly);
  assert.ok(!full.meta.materials[0].positionOnly);
  const a=corners(fast),b=corners(full);
  assert.equal(a.unique,8);
  assert.equal(b.unique,24);
  assert.equal(a.xyz.length,36);
  assert.deepEqual(a.xyz,b.xyz);
});

test('one ULP of position difference keeps two corners distinct',()=>{
  const c=build(`mesh Cell{
    let a=vert(vec3(1000.0,0.0,0.0))
    let b=vert(vec3(0.0,1.0,0.0))
    let c=vert(vec3(0.0))
    let d=vert(vec3(1000.00006103515625,0.0,0.0))
    let e=vert(vec3(0.0,-1.0,0.0))
    tri(a,b,c)
    tri(d,c,e)
  }\n`+solid+place);
  assert.ok(c.meta.materials[0].positionOnly);
  const {unique,xyz}=corners(c);
  assert.equal(unique,5);
  assert.equal(xyz[3][0]-xyz[0][0],1);
});

test('normal and UV reads in a nested displacement helper preserve the full vertex input',()=>{
  for(const expr of ['v.normal','vec3(v.uv,0.0)']){
    const c=build(cell+`
      fn offset(v:Vertex)->vec3 {return ${expr}*0.1}
      fn bend(v:Vertex)->vec3 {return offset(v)}
      material Dye display {
        displace(v){return bend(v)}
        surface(f){return Surface{normal:f.normal,albedo:vec3(0.45)}}
      }`+place);
    assert.ok(!c.meta.materials[0].positionOnly,expr);
    assert.equal(corners(c).unique,24);
  }
});

test('a shared mesh keeps seams when any reachable draw reads a varying colour or opacity',()=>{
  for(const fields of ['albedo:abs(f.normal)','albedo:vec3(0.7),opacity:f.uv.x']){
    const c=build(cell+solid+place+`
      material Detail display blend {surface(f){return Surface{normal:f.normal,${fields}}}}
      on view(_t){draw Cell with Detail at translate(vec3(3.0,0.0,0.0))}
    `);
    assert.equal(c.meta.output,'direct');
    assert.ok(!c.meta.materials[1].positionOnly,fields);
    assert.equal(corners(c).unique,24);
  }
});

test('LOD morphs and lit passes keep their general vertex shaders',()=>{
  const lod=build('use s from "std/stock"\n'+solid+place.replace('Cell','s.Pipe'));
  assert.ok(lod.meta.meshes[lod.meta.batches.at(-1).mesh].lods.length>1);
  assert.ok(!lod.meta.materials.at(-1).positionOnly);
  const mixed=build(cell+solid+place+`
    material Lit {surface(f){return Surface{normal:f.normal,albedo:vec3(0.3)}}}
    world {place Cell with Lit at translate(vec3(4.0,0.0,0.0))}
  `);
  assert.equal(mixed.meta.output,'mixed');
  assert.ok(!mixed.meta.materials[0].positionOnly);
  assert.equal(corners(mixed).unique,24);
});


test('every draw site participates in the column layout and the full record is preserved',()=>{
  const code=cell+solid+`
    on view(a){
      for i in 0..4096 {
        if i%2==0 {draw Cell with Dye at Transform{pos:vec3(a,1.0,0.0)}}
        else {draw Cell with Dye at Transform{pos:vec3(a,2.0,0.0),scale:vec3(1.0,a,1.0)}}
      }
    }`;
  const c=build(code,{verify:validate}),reference=build(code,{opt:false});
  const col=c.meta.layout.columns;
  assert.deepEqual(c.report.direct,{visibility:'single-batch',positionOnly:['Dye'],
    transformColumns:['pos.x','pos.y','scale.y'],gpuBytesPerTransform:12});
  assert.ok(!reference.report.direct.transformColumns);
  assert.equal(col.count,3);
  assert.equal(col.stride,4096);
  assert.equal(reference.meta.layout.columns,undefined);
  assert.ok(c.proof.ok,JSON.stringify(c.proof.refusedSites));
  const p=instantiate(c),q=instantiate(reference);
  p.init();q.init();
  for(const a of [0.1,0.87,0.1]){
    p.view(a);q.view(a);
    const records=(v,b)=>{const begin=b.meta.layout.insts.addr>>2;return v.i32.subarray(begin,begin+16*4096);};
    const all=records(p,c);
    assert.deepEqual(all,records(q,reference));
    for(let i=0;i<4096;i++)for(const [k,field] of [[0,0],[1,1],[2,9]])
      assert.equal(p.i32[(col.addr>>2)+col.stride*k+i],all[16*i+field]);
  }
});

test('a wider transform or displacement is never reduced to four variable components',()=>{
  const wide=build(cell+solid+'\non view(a){draw Cell with Dye at transform(vec3(a),yaw(a),vec3(a))}');
  assert.equal(wide.meta.layout.columns,undefined);
  const deform=build(cell+solid.replace('surface(f)','displace(v){return v.local*v.tint.x} surface(f)')+
    '\non view(a){draw Cell with Dye at Transform{pos:vec3(a)}}');
  assert.ok(deform.meta.materials[0].positionOnly);
  assert.equal(deform.meta.layout.columns,undefined);
});

test('a numeric batch call can use a nominally unreachable material with distinct normals',()=>{
  const c=build(cell+solid+`
    material Detail display {surface(f){return Surface{albedo:abs(f.normal),normal:f.normal}}}
    world {place Cell with Dye at translate(vec3(3.0,0.0,0.0))}
    fn unused(){draw Cell with Detail at translate(vec3(0.0))}
    on view(a){draw_inst(0,Transform{},vec4(1.0))}
  `);
  assert.equal(corners(c).unique,24);
  assert.deepEqual(c.report.direct.positionOnly,[]);
  assert.equal(c.report.direct.visibility,'general');
});

test('visibility revision follows culling inputs, independent of colour and frame cadence',()=>{
  const c=compile(mem,src(cell+`
    uniform rgb:vec3=vec3(1.0)
    material Panel display {surface(f){return Surface{normal:f.normal,albedo:rgb}}}
    world {
      place Cell with Panel at translate(vec3(0.0))
      place Cell with Panel at translate(vec3(30.0,0.0,0.0))
    }
    on view(a){
      rgb=vec3(a)
      let x=if a>0.5 {30.0} else {0.0}
      camera{eye:vec3(x,0.0,5.0),look:vec3(x,0.0,0.0)}
    }`));
  const p=instantiate(c);
  p.init();
  const read=k=>p.i32[c.meta.layout[k].addr>>2];
  function take(t,w=640){p.view(t,w,360);return [read('visibility_revision'),read('n_visible'),read('visible')];}
  const first=take(0.1);
  assert.equal(first[1],1);
  assert.deepEqual(take(0.4),first);
  const side=take(0.8);
  assert.equal(side[0],first[0]+1);
  assert.equal(side[1],1);
  assert.notEqual(side[2],first[2]);
  assert.deepEqual(take(0.99),side);
  assert.equal(take(0.99,720)[0],side[0]+1);
});

test('display varying sees the displaced point and only welds vertices if normal and UV are dead',()=>{
  for(const expr of ['v.local','v.world','v.tint.xyz','v.normal','vec3(v.uv,0.0)']){
    const source=cell+`
      fn colour(v:Vertex)->vec3{return ${expr}}
      material Dye display {
        displace(v){return v.local*0.01}
        varying(v){return vec4(colour(v),1.0)}
        surface(f){return Surface{albedo:f.attr.xyz,normal:f.normal}}
      }`+place;
    const simple=!/normal|uv/.test(expr);
    const c=build(source),base=build(source,{varyingDirect:false});
    assert.equal(!!c.meta.materials[0].positionOnly,simple,expr);
    assert.equal(corners(c).unique,simple?8:24);
    assert.deepEqual(corners(c).xyz,corners(base).xyz);
    assert.equal(corners(base).unique,24);
  }
});
