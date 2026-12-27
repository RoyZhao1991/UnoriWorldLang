import test from 'node:test';
import assert from 'node:assert/strict';
import {catalog} from '../src/catalog.mjs';
import {build,diagnose,VIEW} from './util.mjs';

const source=cinema=>`use s from "std/stock"
${cinema}
sky(d){return vec3(0.4+0.2*d.y,0.3,0.5)}
material Tile {surface(f){return Surface{normal:f.normal,albedo:vec3(0.3),rough:0.4,clearcoat:0.7}}}
world{place s.Panel with Tile at Transform{}}`;

function reject(fields,span,message){
  const code='cinema {'+fields+'}'+VIEW;
  const ds=diagnose(code);
  assert.equal(ds.length,1,JSON.stringify(ds));
  const [d]=ds;
  assert.equal(d.code,'E0260');
  assert.equal(d.severity,'error');
  assert.match(d.message,message);
  assert.equal(d.line,d.endLine);
  assert.equal(code.split('\n')[d.line-1].slice(d.col-1,d.endCol-1),span);
}

test('07.03 rayEnvironment requires a boolean, material rays and a positive triangle capacity',()=>{
  for(const bad of ['0','1','2.0','"true"','null','[true]','{}'])
    reject('rayMaterials:true,rayEnvironment:'+bad,bad,/rayEnvironment expects boolean/);
  for(const suffix of ['',',rayMaterials:false',',reflection:1.0,rayTriangles:8'])
    reject('rayEnvironment:true'+suffix,'true',/rayEnvironment requires rayMaterials:true and positive rayTriangles/);
  reject('rayEnvironment:true,rayMaterials:1','1',/rayMaterials expects boolean/);
  const on='rayEnvironment:true,rayMaterials:true';
  reject(on+',rayTriangles:0','0',/rayTriangles must be positive/);
  for(const n of ['-1','1.5','131073'])
    reject(on+',rayTriangles:'+n,n,/rayTriangles must be in/);
  for(const settings of [on,on+',rayTriangles:1',on+',rayTriangles:131072',
    on+',rayMedia:true,reflectionLayers:1,reflectionBounces:2,reflectionBranches:1',
    'rayEnvironment:false','rayMaterials:false,rayEnvironment:false,rayTriangles:0'])
    assert.deepEqual(diagnose('cinema {'+settings+'}'+VIEW),[]);
});

test('07.03 the sky probe entry is discoverable in both languages and needs no glass or extra bounce',()=>{
  const [entry]=catalog('cinema.rayEnvironment');
  assert.equal(entry.id,'cinema.rayEnvironment');
  for(const key of ['rayEnvironment','secondary environment','environment probe','镜中环境光','次级环境光','环境探针'])
    assert.deepEqual(catalog(key),[entry]);
  assert.equal(entry.fields.rayEnvironment.type,'bool');
  assert.equal(entry.fields.rayEnvironment.default,false);
  assert.equal(entry.example,'acceptance/07/mirror-environment.wl');
  assert.match(entry.description,/sky probe.*smooth.*rough.*clearcoat.*diffuse/);
  assert.match(catalog('rayMaterials')[0].description,/rayEnvironment/);
  assert.ok(catalog('cinema')[0].exports.some(e=>e.signature===entry.use));
  const {meta}=build(source(entry.use),{portable:true,release:true});
  assert.deepEqual(meta.cinema,{reflection:1,rayMaterials:true,rayEnvironment:true});
  assert.ok(meta.rayShader);
});

test('07.03 explicit false preserves the secondary shader generated when rayEnvironment is absent',()=>{
  const cfg='cinema {reflection:1.0,rayMaterials:true';
  const old=build(source(cfg+'}'));
  const off=build(source(cfg+',rayEnvironment:false}'));
  assert.equal(Object.hasOwn(old.meta.cinema,'rayEnvironment'),false);
  assert.equal(off.meta.cinema.rayEnvironment,false);
  assert.ok(old.meta.rayShader);
  assert.equal(off.meta.rayShader,old.meta.rayShader);
});

// Use tiny painted inputs so that only the number of simultaneous bindings
// varies. Bake the grids via world code, just as a portable player would.
function textured(count,{probe=true,volumes=0,placement='auto'}={}){
  const ids=Array.from({length:count},(_,i)=>'Dye'+i);
  const textures=ids.map(id=>'texture '+id+'[4,4] {rect(vec2(0.0),vec2(4.0),vec4(0.3),0.0)}');
  const colors=ids.map(id=>'sample2d('+id+',f.uv).xyz').join('+');
  const tile='place s.Panel with Tile at Transform{}';
  const grids=[
    'field.volume(vec3(-1.0),vec3(1.0),0.5)\nfield.source(vec3(0.0),vec3(0.2),vec3(0.3))',
    'field.reflector(vec3(0.0),vec3(0.0,1.0,0.0),0.4,vec3(0.5))'
  ].slice(0,volumes);
  return `use s from "std/stock"
${volumes?'use field from "std/light"':''}
cinema {reflection:1.0,rayMaterials:true,rayEnvironment:${probe}}
${textures.join('\n')}
material Tile {surface(f){return Surface{normal:f.normal,albedo:(${colors})/${count}.0}}}
material Plain {surface(f){return Surface{normal:f.normal,albedo:vec3(0.2)}}}
fn unused(){draw s.Panel with Tile at Transform{}}
world{
  ${grids.join('\n')}
  ${placement==='unused'?'':tile+(placement==='auto'?'':' radiance vec3(0.5)')}
  ${placement==='mixed'?'place s.Panel with Plain at Transform{}':''}
}`;
}

test('07.03 secondary texture limits include the sky, GGX and both optional baked grids at 16 and 17',()=>{
  for(const extra of [0,2,3,4])for(const total of [16,17]){
    const volumes=Math.max(0,extra-2),count=total-8-extra;
    const code=textured(count,{probe:extra!==0,volumes});
    const c=build(code,{portable:true,release:true});
    assert.equal(c.meta.rayImages.ids.length,count);
    assert.equal(c.meta.rayMedia,undefined);
    assert.equal(!!c.meta.lightGrid,volumes>=1);
    assert.equal(!!c.meta.transport,volumes===2);
    const ds=c.diags.json();
    const wasm=new WebAssembly.Module(c.wasm);
    const section=name=>WebAssembly.Module.customSections(wasm,'world.'+name);
    const published=JSON.parse(new TextDecoder().decode(section('meta')[0]));
    // Count the actual published texture declarations independently of the
    // requested limit. Group 0 also contains the eight runtime attachments.
    const bindings=[...published.rayShader.matchAll(/@group\((\d+)\)\s*@binding\((\d+)\)\s*var\s+\w+\s*:\s*(texture_[23]d|sampler)\b/g)];
    const resources=bindings.filter(([,group])=>group==='0')
      .map(([,,binding,kind])=>[Number(binding),kind]).sort((a,b)=>a[0]-b[0]);
    const probe=[[18,'texture_2d'],[19,'sampler'],[20,'texture_2d'],[21,'texture_3d'],[22,'texture_3d']];
    assert.deepEqual(resources,extra?probe.slice(0,extra+1):[]);
    assert.equal(bindings.filter(([,,,kind])=>kind!=='sampler').length,total-8);
    assert.equal(section('dfg').length,1);
    assert.equal(section('light').length,Number(volumes>=1));
    assert.equal(section('transfer').length,Number(volumes===2));
    assert.deepEqual(published.requiredLimits,c.meta.requiredLimits);
    if(total===16){
      assert.deepEqual(ds,[]);
      assert.equal(published.requiredLimits,undefined);
    }else{
      assert.deepEqual(published.requiredLimits,{maxSampledTexturesPerShaderStage:17});
      assert.equal(ds.length,1,JSON.stringify(ds));
      const [warning]=ds;
      assert.equal(warning.code,'W0305');
      assert.equal(warning.severity,'warning');
      assert.match(warning.message,/secondary shading needs 17 .*eight scene attachments/);
      if(extra)assert.ok(warning.message.includes(extra+' environment images'));
      assert.match(warning.help,/radiance/);
      assert.match(code.split('\n')[warning.line-1],/^cinema /);
    }
  }
});

test('07.03 unused and explicit radiance placements keep their textures out of the secondary union',()=>{
  for(const placement of ['unused','override','mixed']){
    const c=build(textured(7,{placement}),{portable:true,release:true});
    assert.deepEqual(c.diags.json(),[]);
    assert.equal(c.meta.requiredLimits,undefined);
    assert.equal(c.meta.rayImages,undefined);
    assert.equal(!!c.meta.rayShader,placement==='mixed');
  }
});

test('07.03 primary lighting grids use no secondary slots when the probe is off',()=>{
  const c=build(textured(8,{probe:false,volumes:2}),{portable:true,release:true});
  assert.ok(c.meta.transport);
  assert.equal(c.meta.rayImages.ids.length,8);
  assert.equal(c.meta.requiredLimits,undefined);
  assert.deepEqual(c.diags.json(),[]);
});
