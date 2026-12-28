import test from 'node:test';
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {CompileError} from '../src/diag.mjs';
import {instantiate} from '../wl.mjs';
import {instanceRays} from '../runtime/ray-geometry.js';
import {mem,src,VIEW} from './util.mjs';

const opaque='material Finish {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz}}}';
const sheet='material Finish blend {surface(f){return Surface{normal:f.normal,albedo:f.tint.xyz,opacity:f.tint.w}}}';
const placement='place s.Panel with Finish at Transform{}';
const layered='reflectionBounces:3,reflectionLayers:2';
const source=(options,material,at=placement)=>`use s from "std/stock"
cinema {rayMaterials:true,reflection:1.0${options?','+options:''}}
${material}
world{${at}}${VIEW}`;
const compileScene=(code,release=false)=>compile(mem,{...src(code),opt:release,portable:true,release});
function rejected(code,expected,help,statement){
  assert.throws(()=>compileScene(code),e=>{
    assert.ok(e instanceof CompileError);
    const errors=e.diags.json().filter(x=>x.severity==='error');
    assert.equal(errors.length,1,e.message);
    const [d]=errors;
    assert.equal(d.code,'E0266',e.message);
    assert.match(d.message,expected);
    if(help)assert.match(d.help,help);
    const text=code.split('\n')[d.line-1].slice(d.col-1,d.endCol-1);
    assert.ok(text.startsWith('place ')||text.startsWith('draw '),text);
    if(statement)assert.equal(text,statement);
    return true;
  });
}
// Read the actual player payload so release stripping and the compiler's
// in-memory report cannot disagree about which variant was shipped.
function payload(c){
  const wasm=new WebAssembly.Module(c.wasm);
  const section=key=>WebAssembly.Module.customSections(wasm,'world.'+key)[0];
  const meta=JSON.parse(new TextDecoder().decode(section('meta')));
  assert.equal(meta.rayShader,c.meta.rayShader);
  return {meta,sections:{vertices:section('vertices'),indices:section('indices')}};
}

test('07.03 automatic blend requires the layer option, independently of reflection depth and OIT',()=>{
  for(const opts of ['','reflectionBounces:1','reflectionBounces:8','oit:true,reflectionBounces:2']){
    rejected(source(opts,sheet),/rayMaterials/,/reflectionLayers/);
    // Per-placement explicit radiance bypasses the material closure. It
    // remains a real, opaque secondary hit even when RGB is black.
    const c=compileScene(source(opts,sheet,placement+' radiance vec3(0.0)'));
    const {meta,sections}=payload(c);
    assert.equal(meta.rayShader,undefined);
    const p=instantiate(c);p.init();p.view(0,320,180);
    const rays=instanceRays(meta,sections,p.f32,p.i32,meta.nStatic);
    assert.equal(rays.length,1);
    assert.equal(rays[0].material,undefined);
    assert.deepEqual(rays[0].radiance,[0,0,0]);
  }
  const dynamic=source('reflectionBounces:2',sheet,placement+' radiance vec3(0.0)')
    .replace('camera {','draw s.Panel with Finish at Transform{}\n camera {');
  rejected(dynamic,/rayMaterials/,/reflectionLayers/);
});

test('07.03 unreachable draws cannot register a material for an explicit-only batch',()=>{
  const override=placement+' radiance vec3(0.75,0.5,0.25)';
  const draw=placement.replace('place ','draw ');
  const helpers=`fn show(){${draw}}
fn relay(){show()}
fn unused(){${draw} tint vec4(0.5)}
part Spare(){${placement}}`;
  const dormant=source('',sheet+'\n'+helpers,override);
  for(const release of [false,true]){
    const c=compileScene(dormant,release),{meta,sections}=payload(c);
    assert.equal(meta.rayShader,undefined);
    const p=instantiate(c);p.init();p.view(0,320,180);
    const rays=instanceRays(meta,sections,p.f32,p.i32,meta.nStatic+p.i32[meta.layout.n_dyn.addr>>2]);
    assert.equal(rays.length,1);
    assert.equal(rays[0].material,undefined);
    assert.deepEqual(rays[0].radiance,[0.75,0.5,0.25]);
  }
  // The error must point at the called helper, even if a later unused
  // function draws the same mesh and material with another tint.
  rejected(dormant.replace('camera {','relay()\n camera {'),/rayMaterials/,/reflectionLayers/,draw);
  rejected(dormant.replace('world{','world{mount Spare() at Transform{}\n'),/rayMaterials/,/reflectionLayers/,placement);
});

test('07.03 a reachable implicit placement survives a shared explicit override in either order',()=>{
  const override=placement+' radiance vec3(0.0)';
  for(const pair of [[placement,override],[override,placement]]){
    rejected(source('',sheet,pair.join('\n ')),/rayMaterials/,/reflectionLayers/,placement);
  }
});

test('07.03 secondary sheets reject display and transitive forbidden dependencies at the WL placement',()=>{
  const indirect=body=>source(layered,`fn inner(f:Fragment)->f32{${body}}
fn alpha(f:Fragment)->f32{return inner(f)}\n`+sheet.replace('f.tint.w','alpha(f)'));
  rejected(indirect('return f.attr.x'),/reflectionLayers/);
  const letters=compileScene(indirect('return label_mask("A",0,f.uv,0.0)'));
  assert.deepEqual(payload(letters).meta.rayImages,{ids:[],filters:[],labels:true});
  const storage=`storage values:[f32;8]
fn inner(f:Fragment)->f32{return values[i32(f.uv.x*7.0)]}
fn alpha(f:Fragment)->f32{return inner(f)}`;
  const computed=source(layered,storage+'\n'+sheet.replace('f.tint.w','alpha(f)'));
  assert.deepEqual(payload(compileScene(computed)).meta.rayCells,[0]);
  const field=`state grid:[vec4;4]=[vec4(0.0);4]
fn inner(f:Fragment)->f32{return sample_field(grid,2,f.uv).w}
fn alpha(f:Fragment)->f32{return inner(f)}`;
  const sampled=source(layered,field+'\n'+sheet.replace('f.tint.w','alpha(f)'));
  assert.deepEqual(payload(compileScene(sampled)).meta.rayFields,[0]);
  rejected(source(layered,sheet.replace(' blend',' display blend')),/reflectionLayers/);
  assert.equal(compileScene(source(layered,sheet.replace('opacity:', 'particle:true,opacity:'))).meta.rayParticle,true);
  const cut=sheet.replace(' blend',' two_sided');
  rejected(source('',cut),/rayMaterials/,/reflectionLayers/);
  assert.match(compileScene(source(layered,cut)).meta.rayShader,/fn rayCutout/);
  assert.doesNotMatch(compileScene(source(layered,sheet)).meta.rayShader,/fn rayCutout/);
  rejected(source(layered,'material Finish medium {surface(f){return Medium{normal:f.normal,ior:1.5}}}'),/rayMaterials/);
  rejected(source(layered,opaque.replace('Finish','Finish display')),/rayMaterials/);
});

test('07.03 displaced blends and parameterized sheets share supported secondary material inputs',()=>{
  const deform=sheet.replace('surface(f)', 'displace(v){return v.normal*0.1}\n surface(f)');
  const mesh='mesh Quad {quad(vert(vec3(0.0)),vert(vec3(1.0,0.0,0.0)),vert(vec3(1.0)),vert(vec3(0.0,1.0,0.0)));displaced(0.2,0.01)}';
  const code=source(layered,mesh+'\n'+deform,placement.replace('s.Panel','Quad'));
  assert.equal(payload(compileScene(code)).meta.rayDeform.displaced.length,1);
  rejected(code.replace('at Transform{}','at Transform{} radiance vec3(1.0)'),/without displacement/);
  const sampled=code.replace('mesh Quad','state grid:[vec4;4]=[vec4(0.0);4]\nmesh Quad')
    .replace('v.normal*0.1','sample_field(grid,2,v.uv).xyz');
  const meta=payload(compileScene(sampled)).meta;
  assert.deepEqual(meta.rayDeform.fields,[0]);
  assert.equal(meta.rayFields,undefined);
  const patch='patch Patch(u,v){return vec3(u,v,0.0)}';
  const formula=payload(compileScene(source(layered,patch+'\n'+sheet,placement.replace('s.Panel','Patch')))).meta;
  assert.equal(formula.rayPatches.length,1);
  assert.equal(formula.meshes[formula.rayPatches[0]].lods[0][1],6);
});

test('07.03 implicit one-bounce and explicit one-bounce shaders stay identical without layer traversal',()=>{
  for(const release of [false,true]){
    const base=payload(compileScene(source('',opaque),release)).meta;
    const one=payload(compileScene(source('reflectionBounces:1',opaque),release)).meta;
    assert.equal(base.cinema.reflectionBounces,undefined);
    assert.equal(base.cinema.reflectionLayers,undefined);
    assert.equal(one.rayShader,base.rayShader);
    assert.match(base.rayShader,/fn rayMaterial\(/);
    assert.doesNotMatch(base.rayShader,/\b(?:reflectedPath|rayResponse|rayLayerMode|rayHitSegment|rayAxes|rayEdge)\b/);
    const two=payload(compileScene(source('reflectionBounces:2',opaque),release)).meta;
    assert.match(two.rayShader,/fn reflectedPath\(/);
    assert.doesNotMatch(two.rayShader,/\b(?:rayLayerMode|rayHitSegment)\b/);
  }
});

test('07.03 material IDs, facing and explicit overrides survive mixed static and dynamic placement of a shared mesh',()=>{
  const film=sheet.replace('Finish blend','Film blend two_sided')
    .replace('surface(f)','varying(v){return vec4(v.local,0.5)}\n surface(f)')
    .replace('f.tint.w','f.attr.w');
  const code=source(layered,opaque.replace('Finish','Backing')+'\n'+sheet+'\n'+film,
    placement+'\n place s.Panel with Backing at translate(vec3(0.0,0.0,2.0))')
    .replace('camera {',`draw s.Panel with Film at Transform{} tint vec4(0.25,0.5,0.75,1.0)
 draw s.Panel with Finish at Transform{} radiance vec3(0.75,0.5,0.25)
 camera {`);
  for(const release of [false,true]){
    const c=compileScene(code,release),{meta,sections}=payload(c);
    const p=instantiate(c);p.init();p.view(0,320,180);
    const rays=instanceRays(meta,sections,p.f32,p.i32,meta.nStatic+p.i32[meta.layout.n_dyn.addr>>2]);
    assert.equal(rays.length,4);
    const [film,override]=rays.slice(-2);
    assert.deepEqual(override.radiance,[0.75,0.5,0.25]);
    assert.equal(override.material,undefined);
    assert.deepEqual(film.tint,[0.25,0.5,0.75,1]);
    assert.ok(meta.rayDeform.varying);
    assert.deepEqual(meta.rayDeform.ids,[film.material]);
    const modes=meta.rayShader.match(/fn rayLayerMode\([\s\S]*?default:/)[0];
    const actual=[...modes.matchAll(/case (\d+)u:\s*\{return (\d+)u;/g)].map(m=>[+m[1],+m[2]]);
    const one=rays.slice(0,2).find(o=>meta.materials[o.material].blend);
    assert.ok(!meta.materials[one.material].twoSided);
    assert.ok(meta.materials[film.material].twoSided);
    assert.deepEqual(new Map(actual),new Map([[one.material,1],[film.material,2]]));
  }
});
