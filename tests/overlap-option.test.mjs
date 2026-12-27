import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {build,diagnose,ROOT,VIEW} from './util.mjs';

const media='rayMaterials:true,rayMedia:true,reflectionLayers:4';
const solids=media+',rayMediumDepth:2';
const enabled='rayOverlap:true';
const cinema=opts=>'cinema {'+opts+'}';
const check=opts=>diagnose(cinema(opts)+VIEW);

function reject(opts,span,message){
  const ds=check(opts);
  assert.equal(ds.length,1,JSON.stringify(ds));
  const [d]=ds;
  assert.deepEqual([d.code,d.severity,d.line,d.endLine],['E0260','error',1,1]);
  assert.equal(cinema(opts).slice(d.col-1,d.endCol-1),span);
  assert.match(d.message,message);
}

test('07.03 rayOverlap is an opt-in boolean for at least two occupied media',()=>{
  for(const bad of ['0','1','2.0','1s','"true"','null','[true]','{}'])
    reject('rayOverlap:'+bad,bad,/rayOverlap expects boolean/);
  for(const suffix of ['',','+media,','+media+',rayMediumDepth:1',','+media+',rayMediumDepth:0x1'])
    reject(enabled+suffix,'true',/rayOverlap requires rayMediumDepth in 2\.\.8/);
  for(const off of ['rayOverlap:false',media+',rayMediumDepth:1,rayOverlap:false'])
    assert.deepEqual(check(off),[]);
  for(const depth of ['2','3','8','0x8']){
    const opts=media+',rayMediumDepth:'+depth;
    assert.deepEqual(check(enabled+','+opts),[]);
    assert.deepEqual(check(opts+','+enabled+',rayRoughSamples:4,reflectionBounces:3,reflectionBranches:8'),[]);
  }
});

test('07.03 invalid overlap prerequisites retain their own diagnostic and span',()=>{
  for(const bad of ['0','9','1.0','2.0','2m','true','null'])
    reject(media+','+enabled+',rayMediumDepth:'+bad,bad,/rayMediumDepth expects an integer literal/);
  const opts=solids+','+enabled;
  reject(opts.replace('rayMedia:true','rayMedia:false'),'2',/rayMediumDepth requires rayMedia:true/);
  reject(opts.replace('rayMaterials:true','rayMaterials:false'),'4',/reflectionLayers requires rayMaterials:true/);
  reject(opts.replace('reflectionLayers:4,',''),'true',/rayMedia requires .*reflectionLayers/);
  reject(opts+',rayTriangles:0','0',/rayTriangles must be positive/);
});

test('07.03 bilingual overlap help identifies placement order and the depth requirement',()=>{
  const [entry]=catalog('cinema.rayOverlap');
  assert.equal(entry.id,'cinema.rayOverlap');
  for(const key of ['rayOverlap','intersecting media','overlapping glass','相交介质','交叠介质','重叠玻璃'])
    assert.deepEqual(catalog(key),[entry]);
  assert.equal(entry.example,'acceptance/07/mirror-overlap.wl');
  assert.deepEqual(diagnose(entry.use+VIEW),[]);
  assert.ok(catalog('cinema')[0].exports.some(e=>e.signature===entry.use));
  const {type,default:def,help}=entry.fields.rayOverlap;
  assert.deepEqual([type,def],['bool',false]);
  assert.match(entry.description,/rayMediumDepth in 2\.\.8/);
  assert.match(help,/last entered.*refractive index and extinction.*placement/i);
  assert.match(catalog('rayMediumDepth')[0].fields.rayMediumDepth.help,/rayOverlap/);
  assert.match(catalog('Medium')[0].description,/rayOverlap/);
  const c=compile(join(ROOT,entry.example),{portable:true,release:true});
  assert.equal(c.meta.cinema.rayOverlap,true);
  assert.ok(c.meta.rayMedia&&c.meta.cinema.rayMediumDepth>=2);
  const world=instantiate(c);
  world.init();world.tick();world.view(0,320,180);
  assert.ok(world.i32[c.meta.layout.n_dyn.addr>>2]>=2);
});

test('07.03 explicit false keeps the original shader and true specializes a shared glass material',()=>{
  const scene=opts=>`use s from "std/stock"
${cinema(opts)}
material Glass medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:f.tint.w,absorption:f.tint.xyz,boundary:true}}
}
world{
  place s.Block with Glass at translate(vec3(0.0,0.0,7.0)) tint vec4(0.3,0.0,0.0,1.4)
  place s.Block with Glass at translate(vec3(0.0,0.0,7.5)) tint vec4(0.0,0.0,0.2,1.8)
}`;
  for(const release of [false,true]){
    const compile=opts=>{
      const c=build(scene(opts),{opt:release,release,portable:true});
      const [section]=WebAssembly.Module.customSections(new WebAssembly.Module(c.wasm),'world.meta');
      const meta=JSON.parse(new TextDecoder().decode(section));
      assert.deepEqual(meta.cinema,c.meta.cinema);
      assert.equal(meta.rayMedia,true);
      assert.ok(meta.rayShader);
      assert.equal(meta.rayShader,c.meta.rayShader);
      return meta;
    };
    const old=compile(solids),off=compile(solids+',rayOverlap:false'),on=compile(solids+','+enabled);
    assert.equal(Object.hasOwn(old.cinema,'rayOverlap'),false);
    assert.equal(off.cinema.rayOverlap,false);
    assert.equal(on.cinema.rayOverlap,true);
    assert.equal(off.rayShader,old.rayShader);
    assert.notEqual(on.rayShader,old.rayShader);
  }
});
