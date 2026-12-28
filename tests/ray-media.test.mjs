import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {catalog} from '../src/catalog.mjs';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {instanceRays} from '../runtime/ray-geometry.js';
import {diagnose,mem,src,VIEW} from './util.mjs';

const options='cinema {rayMedia:true,rayMaterials:true,reflection:1.0,reflectionLayers:2}';
const glass='material Glass medium {surface(f){return Medium{normal:f.normal,ior:1.5,thickness:0.25}}}';
const place='place s.Panel with Glass at Transform{}';
const scene=(material=glass,at=place,cfg=options)=>`use s from "std/stock"
${cfg}
${material}
world{${at}}${VIEW}`;
const errors=code=>diagnose(code).filter(d=>d.severity==='error');
function reject(code,id,span,pattern){
  const ds=errors(code);
  assert.equal(ds.length,1,JSON.stringify(ds));
  const [d]=ds;
  assert.equal(d.code,id,d.message);
  assert.equal(d.line,d.endLine);
  assert.equal(code.split('\n')[d.line-1].slice(d.col-1,d.endCol-1),span);
  if(pattern)assert.match(d.message,pattern);
}
function execute(code,release){
  const c=compile(mem,{...src(code),opt:release,portable:true,release});
  const mod=new WebAssembly.Module(c.wasm);
  const section=name=>WebAssembly.Module.customSections(mod,'world.'+name)[0];
  const meta=JSON.parse(new TextDecoder().decode(section('meta')));
  assert.deepEqual(meta.cinema,c.meta.cinema);
  assert.equal(meta.rayShader,c.meta.rayShader);
  assert.equal(meta.rayMedia,c.meta.rayMedia);
  const p=instantiate(c);p.init();p.tick();p.view(0,320,180);
  const sections={vertices:section('vertices'),indices:section('indices')};
  const count=meta.nStatic+p.i32[meta.layout.n_dyn.addr>>2];
  return {meta,rays:instanceRays(meta,sections,p.f32,p.i32,count)};
}

test('rayMedia is optional and requires the shared per-segment budget, material rays and triangle capacity',()=>{
  const program=fields=>'cinema {'+fields+'}'+VIEW;
  for(const v of ['0','1','"true"','null','[true]','{}'])
    reject(program('rayMedia:'+v),'E0260',v,/rayMedia expects boolean/);
  for(const extra of ['',',rayMaterials:true',',rayMaterials:false'])
    reject(program('rayMedia:true'+extra),'E0260','true',/rayMedia requires .*reflectionLayers/);
  reject(program('reflectionLayers:1,rayMedia:true,rayMaterials:false'),'E0260','1',/requires rayMaterials:true/);
  for(const v of ['0','17','1.0','1s','null']){
    reject(program('rayMedia:true,rayMaterials:true,reflectionLayers:'+v),'E0260',v,/reflectionLayers expects/);
  }
  const cfg='rayMedia:true,rayMaterials:true,reflectionLayers:16';
  reject(program(cfg+',rayTriangles:0'),'E0260','0',/rayTriangles must be positive/);
  for(const fields of [cfg,cfg+',rayTriangles:1','rayMedia:false,rayTriangles:0'])
    assert.deepEqual(errors(program(fields)),[]);
});

test('rayMedia help is bilingual and the declared example compiles with a finite interface',()=>{
  const [help]=catalog('cinema.rayMedia');
  assert.equal(help.id,'cinema.rayMedia');
  for(const key of ['rayMedia','secondary refraction','镜中介质','镜中折射','有色透射'])
    assert.deepEqual(catalog(key),[help]);
  assert.equal(help.fields.rayMedia.type,'bool');
  assert.equal(help.fields.rayMedia.default,false);
  assert.ok(catalog('cinema')[0].exports.some(e=>e.signature===help.use));
  const {meta}=execute(scene(glass,place,help.use),true);
  assert.equal(meta.cinema.rayMedia,true);
  const demo=readFileSync(new URL('../'+help.example,import.meta.url),'utf8');
  const {meta:player,rays}=execute(demo,true);
  assert.equal(player.rayMedia,true);
  assert.ok(rays.some(r=>player.materials[r.material]?.medium==='layer'));
});

test('07.03 a media option without a reachable automatic interface preserves the surface shader',()=>{
  const base=options.replace('rayMedia:true,','');
  const override=place+' radiance vec3(1.0)';
  const mirror='material Mirror {surface(f){return Surface{normal:f.normal,albedo:vec3(1.0),metal:1.0}}}';
  const mixed=cfg=>scene(glass+'\n'+mirror,override+'\n '+place.replace('Glass','Mirror'),cfg);
  for(const release of [false,true]){
    const prior=execute(mixed(base),release);
    assert.ok(prior.meta.rayShader);
    assert.equal(prior.meta.cinema.rayMedia,undefined);
    for(const cfg of [options,options.replace('rayMedia:true','rayMedia:false')]){
      const {meta,rays}=execute(mixed(cfg),release);
      assert.equal(meta.rayMedia,undefined);
      assert.equal(meta.rayShader,prior.meta.rayShader);
      assert.equal(rays.filter(r=>r.material===undefined).length,1);
    }
  }
});

test('07.03 finite media survive static and dynamic placement, mixed layers and a per-draw override',()=>{
  const sheet='material Coat blend {surface(f){return Surface{albedo:vec3(0.5),normal:f.normal,opacity:0.6}}}';
  const code=scene(glass.replace('medium {','medium two_sided {')+'\n'+sheet,place+'\n place s.Panel with Coat at Transform{}')
    .replace('camera {',`draw s.Panel with Glass at Transform{} tint vec4(0.5,0.25,1.0,1.0)
 draw s.Panel with Glass at Transform{} radiance vec3(1.0,0.0,0.5)
 camera {`);
  for(const release of [false,true]){
    const {meta,rays}=execute(code,release);
    assert.equal(rays.length,4);
    assert.ok(meta.rayShader);
    assert.equal(meta.cinema.reflectionLayers,2);
    assert.equal(meta.rayMedia,true);
    assert.equal(meta.cinema.rayMedia,true);
    assert.equal(meta.materials[rays[2].material].medium,'layer');
    assert.equal(meta.materials[rays[2].material].twoSided,true);
    assert.ok(rays.slice(0,2).some(r=>r.material===rays[2].material));
    assert.ok(rays.slice(0,2).some(r=>meta.materials[r.material].blend));
    assert.deepEqual(rays[2].tint,[.5,.25,1,1]);
    assert.equal(rays[3].material,undefined);
    assert.deepEqual(rays[3].radiance,[1,0,.5]);
  }
});

test('07.03 secondary glass admits deep media and assigned coverage while unbound attributes stay diagnosed',()=>{
  const deep=glass.replace('medium {','medium deep {');
  const masked=glass.replace('thickness:0.25','coverage:0.75');
  const assigned=`fn shade(f:Fragment)->Medium{
    var g=Medium{normal:f.normal}
    g.coverage=f.tint.w
    return g
  }
  material Glass medium {surface(f){return shade(f)}}`;
  for(const material of [deep,masked,assigned,glass.replace('1.5','f.attr.w')]){
    if(material===deep){
      for(const release of [false,true]){
        const {meta,rays}=execute(scene(deep),release);
        assert.equal(meta.materials[rays[0].material].medium,'deep');
        assert.ok(meta.rayDeep&&meta.rayMedia&&meta.rayGradients);
        assert.match(meta.rayShader,/fn rayDeep\(/);
      }
      reject(scene(deep,place,options.replace('rayMedia:true,','')),'E0266',place,/rayMedia/);
    }else if(material===masked||material===assigned){
      for(const release of [false,true]){
        const {meta,rays}=execute(scene(material),release);
        assert.match(meta.rayShader,/rayAccept\(m\.coverage\)/);
        assert.match(meta.rayShader,/fn rayTransmissionRank/);
        assert.match(meta.rayShader,/fn reflectedRank/);
        assert.equal(meta.materials[rays[0].material].mask,true);
      }
      reject(scene(material,place,options.replace('rayMedia:true,','')),'E0266',place,/rayMedia/);
    }else reject(scene(material),'E0266',place);
    const code=scene(material+'\nfn dormant(){draw s.Panel with Glass at Transform{}}',place+' radiance vec3(0.0)');
    const {meta,rays}=execute(code,true);
    assert.equal(meta.rayShader,undefined);
    assert.deepEqual(rays[0].radiance,[0,0,0]);
    assert.equal(rays[0].material,undefined);
  }
  assert.deepEqual(errors(scene(glass.replace('thickness:0.25','coverage:1.0'))),[]);
  for(const disabled of [options.replace('rayMedia:true,',''),options.replace('rayMedia:true','rayMedia:false')])
    reject(scene(glass,place,disabled),'E0266',place);
  // Ordinary raster media keep their previous coverage and depth behavior.
  for(const material of [deep,masked,assigned])assert.deepEqual(errors(scene(material,place,'cinema {reflection:1.0}')),[]);
});

test('07.03 texture, footprint, displacement and vertex varyings follow a reflected Medium into the player',()=>{
  const material=`texture Dye[8,8] mipmap {rect(vec2(0.0),vec2(8.0),vec4(0.5),0.0)}
mesh Card {
  displaced(0.2,0.01)
  quad(vert(vec3(0.0)),vert(vec3(1.0,0.0,0.0)),vert(vec3(1.0)),vert(vec3(0.0,1.0,0.0)))
}
material Glass medium {
  displace(v){return v.normal*0.1}
  varying(v){return vec4(v.local,0.1)}
  surface(f){return Medium{normal:f.normal,thickness:f.attr.w+f.pixelSpan,absorption:sample2d(Dye,f.uv).xyz}}
}`;
  const card=place.replace('s.Panel','Card');
  for(const release of [false,true]){
    const {meta,rays}=execute(scene(material,card),release);
    const id=rays[0].material;
    assert.equal(meta.materials[id].medium,'layer');
    assert.equal(meta.rayGradients,true);
    assert.equal(meta.rayImages.ids.length,1);
    assert.deepEqual(meta.rayImages.ids,meta.materials[id].textures);
    assert.equal(meta.rayDeform.varying,true);
    assert.deepEqual(meta.rayDeform.displaced,[id]);
  }
  reject(scene(material,card+' radiance vec3(1.0)'),'E0266',card+' radiance vec3(1.0)',/without displacement/);
});

function checkMediaWarnings(code,fields,ds=diagnose(code)){
  assert.equal(ds.length,fields.length,JSON.stringify(ds));
  const found=ds.map(d=>{
    assert.equal(d.severity,'warning');
    assert.equal(d.code,'W0307');
    assert.equal(d.line,d.endLine);
    const field=code.split('\n')[d.line-1].slice(d.col-1,d.endCol-1);
    assert.ok(d.message.includes('Medium.'+field));
    assert.match(d.message,/cinema\.rayMedia/);
    assert.match(d.message,field==='scattering'?/only for extinction/:/ignores/);
    assert.match(d.help,/primary view.*radiance vec3/);
    return field;
  });
  assert.deepEqual(found.sort(),[...fields].sort());
}

test('07.03 rayMedia reports explicit optical differences once per source field across shared helpers',()=>{
  const materials=`const dispersion:f32=47.0
    fn finish(f:Fragment)->Medium{
      var m=Medium{normal:f.normal,ior:1.5,absorption:f.tint.xyz,thickness:0.2,
        rough:0.3,phase:f.tint.x,caustics:0.4,foam:0.2,focus_normal:f.normal,
        crest_path:1.0,pixel_variance:0.0,slope_variance:0.02,abbe:dispersion}
      m.boundary=f.tint.y>0.0
      m.scattering.x=f.tint.z
      return m
    }
    fn wrap(f:Fragment)->Medium{return finish(f)}
    material Glass medium {surface(f){return wrap(f)}}
    material Twin medium {surface(f){return finish(f)}}`;
  const code=scene(materials,place+'\n'+place.replace('Glass','Twin'));
  const fields=['rough','phase','caustics','foam','focus_normal','crest_path',
    'pixel_variance','slope_variance','abbe','boundary','scattering'];
  checkMediaWarnings(code,fields);
  const c=compile(mem,{...src(code),opt:true,release:true,portable:true});
  assert.equal(c.meta.rayMedia,true);
  checkMediaWarnings(code,fields,c.diags.json());
});

test('07.03 rayMedia keeps omitted and explicitly disabled controls quiet and checks dynamic writes',()=>{
  checkMediaWarnings(scene(),[]);
  const disabled=`const off:f32=0.0
    const black:vec3=vec3(off)
    const estimate:f32=-1.0
    material Glass medium {surface(f){
      let none=off
      var m=Medium{normal:f.normal,rough:none,phase:-0.0,caustics:off,crest_path:if false {f.tint.w} else {off},
        scattering:black,focus_normal:vec3(0.0,none,0.0),boundary:false,abbe:off,
        slope_variance:0.0,pixel_variance:estimate,coverage:1.0}
      m.foam=none
      return m
    }}`;
  checkMediaWarnings(scene(disabled),[]);
  const dynamic=disabled.replace('let none=off','let none=f.tint.x')
    .replace('if false','if f.tint.w>0.0')
    .replace('scattering:black','scattering:f.tint.xyz')
    .replace('m.foam=none','m.foam+=none');
  checkMediaWarnings(scene(dynamic),['rough','focus_normal','scattering','foam','crest_path']);
});

test('07.03 rayMedia checks only eligible implicit surface closures, including mixed placement batches',()=>{
  const tinted=glass.replace('thickness:0.25','abbe:38.0');
  const forced=place+' radiance vec3(1.0)';
  checkMediaWarnings(scene(tinted,forced),[]);
  checkMediaWarnings(scene(tinted,place,'cinema {reflection:1.0}'),[]);
  checkMediaWarnings(scene(tinted,forced+'\n'+place),['abbe']);
  const unrelated=tinted+`
    fn dormant(){draw s.Panel with Glass at Transform{}}
    fn inspect(f:Fragment)->Medium{return Medium{normal:f.normal,rough:0.5}}
    material Preview {surface(f){return Surface{normal:f.normal,albedo:vec3(inspect(f).rough)}}}
    material Clear medium {surface(f){return Medium{normal:f.normal,absorption:f.tint.xyz}}}`;
  checkMediaWarnings(scene(unrelated,[forced,place.replace('Glass','Preview'),place.replace('Glass','Clear')].join('\n')),[]);
  checkMediaWarnings(scene(tinted.replace('medium {','medium deep {')),['abbe']);
  checkMediaWarnings(scene(tinted.replace('abbe:','coverage:0.5,abbe:')),['abbe']);
});

test('07.03 only active two-sided boundaries opt in to the volume shader and its diagnostic contract',()=>{
  const base=readFileSync(new URL('../acceptance/07/mirror-prism.wl',import.meta.url),'utf8');
  const depthless=base.replace('rayMediumDepth:1,','');
  const flat=base.replace('boundary:true','boundary:false');
  for(const code of [base,flat])assert.deepEqual(diagnose(code),[]);
  checkMediaWarnings(depthless,['boundary']);
  checkMediaWarnings(base.replace('boundary:true,rough:0.0','boundary:true,rough:0.5,scattering:vec3(0.1)'),['rough','scattering']);
  const single=base.replace('medium two_sided','medium');
  reject(single,'E0266','boundary',/two_sided/);
  const conditional=base.replace('boundary:true','boundary:glass.w>1.0');
  reject(conditional.replace('medium two_sided','medium'),'E0266','boundary',/two_sided/);
  for(const [code,enabled] of [[flat,false],[depthless,false],[base,true],[conditional,true]]){
    const c=compile(mem,{...src(code),portable:true});
    assert.equal(c.meta.rayShader.includes('struct RayStack'),enabled);
  }
});
