// Test-only historical comparisons. Rebuild the exact shader embedded
// in historical pages while preserving all executable Wasm sections.
// Volume benchmarks recorded before the equal-index fix used raw division.
import assert from 'node:assert/strict';
import {compile} from '../src/compile.mjs';
import {customSectionHeader} from '../src/wasm.mjs';

export function replaceShader(c,transform){
  const shader=transform(c.meta.rayShader);
  assert.notEqual(shader,c.meta.rayShader);
  const name='world.meta';
  function rewrite(wasm){
    const module=new WebAssembly.Module(wasm);
    const sections=WebAssembly.Module.customSections(module,name);
    assert.equal(sections.length,1);
    const raw=Buffer.from(sections[0]),meta=JSON.parse(raw);
    assert.equal(meta.rayShader,c.meta.rayShader);
    meta.rayShader=shader;
    const next=Buffer.from(JSON.stringify(meta));
    const b=Buffer.from(wasm);
    const record=Buffer.concat([customSectionHeader(name,raw.length),raw]);
    const i=b.indexOf(record);
    assert.ok(i>0&&i===b.lastIndexOf(record));
    const result=Buffer.concat([b.subarray(0,i),customSectionHeader(name,next.length),next,b.subarray(i+record.length)]);
    assert.ok(WebAssembly.validate(result));
    return result;
  }
  return {...c,meta:{...c.meta,rayShader:shader},wasm:rewrite(c.wasm),
    streaming:c.streaming&&(()=>{const p=c.streaming();return {...p,wasm:rewrite(p.wasm)};})};
}

export function compileArchive(...args){
  const c=compile(...args);
  if(!c.meta.rayShader||!c.meta.cinema.rayMediumDepth)return c;
  assert.ok(!c.meta.cinema.rayScatterSteps);
  const line='v.eta=select(current/nextIndex,1.,current==nextIndex);';
  const comments='  // Reciprocal lowering need not round a/a to one. At equal indices a\n'+
    '  // spurious nonzero Fresnel term could spend the only available fork.\n';
  return replaceShader(c,s=>s.replace(comments,'').replace(line,'v.eta=current/nextIndex;'));
}
