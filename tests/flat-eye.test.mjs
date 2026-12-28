import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile,flatEye} from '../src/compile.mjs';
import {customSectionHeader} from '../src/wasm.mjs';
import {ROOT} from './util.mjs';

// Compare all instructions, assets and metadata (including secondary rays)
// byte for byte, excluding only the verified primary shader record.
function outsideShader(wasm,code){
  const name='world.wgsl',bytes=Buffer.from(wasm),payload=Buffer.from(code);
  const sections=WebAssembly.Module.customSections(new WebAssembly.Module(wasm),name);
  assert.equal(sections.length,1);
  assert.ok(Buffer.from(sections[0]).equals(payload));
  const record=Buffer.concat([customSectionHeader(name,payload.length),payload]);
  const i=bytes.indexOf(record);
  assert.ok(i>0&&i===bytes.lastIndexOf(record));
  return [bytes.subarray(0,i),bytes.subarray(i+record.length)];
}

// Inline just the draw-invariant binding. Every stage, including mirror,
// shadow and temporal passes, must then match the other compiler output.
function inlineEye({wgsl,meta}){
  const fields=wgsl.match(/\bstruct\s+VOut\s*\{([^}]*)\}/)[1];
  const locations=[...fields.matchAll(/@location\((\d+)\)/g)].map(m=>m[1]);
  assert.equal(new Set(locations).size,locations.length);
  const field=/,\s*@location\(\d+\)\s*@interpolate\(flat\)\s*eye\s*:\s*vec3f\b/;
  assert.match(fields,field);
  const write=/o\.eye\s*=\s*F\[4\]\.xyz\s*;/;
  const read=/\bo\.eye\s*-\s*o\.world\b/;
  const entries=key=>new Set(meta.materials.map(m=>m.entry[key]).filter(Boolean));
  const vs=entries('vs'),fs=entries('fs');
  assert.ok(vs.size&&fs.size);
  for(const [stage,names,pattern] of [['vertex',vs,write],['fragment',fs,read]]){
    for(const name of names){
      const body=wgsl.match(new RegExp('@'+stage+'\\s+fn\\s+'+name+'\\b[^{]*\\{([^}]*)'));
      assert.ok(body,name);
      assert.match(body[1],pattern,name);
    }
  }
  assert.equal(wgsl.match(/\bo\.eye\b/g).length,vs.size+fs.size);
  return wgsl.replace(field,'').replaceAll(new RegExp(write,'g'),'').replaceAll('o.eye','F[4].xyz');
}

const cases=[
  ['examples/gauge/main.wl',m=>m.output==='direct'],
  ['examples/confluence/main.wl',m=>m.reflection&&m.materials.some(x=>x.displace)&&m.materials.some(x=>x.entry.mf)],
  ['acceptance/07/displaced-reflection.wl',m=>m.rayShader&&m.materials.some(x=>x.varying)],
  ['acceptance/08/08.02.wl',m=>m.cinema.shutter>0]
];
for(const [file,covered] of cases)test('flat camera binding · '+file,()=>{
  const build=enabled=>compile(join(ROOT,file),{portable:true,[flatEye]:enabled});
  const base=build(false),flat=build(true);
  assert.ok(covered(base.meta));
  if(base.meta.output==='direct'){
    assert.ok(Buffer.from(flat.wasm).equals(base.wasm));
    return;
  }
  if(base.meta.cinema)assert.match(base.wgsl,/@fragment fn motion_fs_/);
  const normalize=s=>s.replace(/\s+/g,' ');
  assert.ok(normalize(inlineEye(flat))===normalize(base.wgsl),'unexpected change outside the main camera binding');
  const rest=c=>outsideShader(c.wasm,c.wgsl);
  assert.deepEqual(rest(flat),rest(base));
  if(base.streaming||flat.streaming){
    const pages=c=>{const {wasm,...other}=c.streaming();return {...other,rest:outsideShader(wasm,c.wgsl)};};
    assert.deepEqual(pages(flat),pages(base));
  }
});
