// Reproduce with node evidence/fold-flux/author.mjs [js-tiktoken directory].
// Only the JSON report goes to stdout. No rendering or source edits.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from '../../tests/util.mjs';

const dir=resolve(process.argv[2]??join(ROOT,'../qa/node_modules/js-tiktoken'));
const {name,version}=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));
assert.equal(name,'js-tiktoken');
const {getEncoding}=await import(pathToFileURL(join(dir,'dist/index.js')));
const encoding='o200k_base',enc=getEncoding(encoding);
const read=path=>readFileSync(join(ROOT,path),'utf8');
function measure(path,source=read(path)){
  const noComments=source.split('\n').filter(l=>!l.trimStart().startsWith('//')).join('\n');
  return {path,sha256:createHash('sha256').update(source).digest('hex'),
    bytes:Buffer.byteLength(source),lines:source.trimEnd().split('\n').length,
    tokens:enc.encode(source).length,withoutCommentLines:enc.encode(noComments).length};
}
const keys=['bytes','lines','tokens','withoutCommentLines'];
const combine=(a,b,sign)=>Object.fromEntries(keys.map(k=>[k,a[k]+sign*b[k]]));
const triptych='acceptance/07/functions/triptych/main.wl';
const wave=measure('acceptance/07/functions/shared/wave.wl');
const caustic='acceptance/07/refraction/caustic.wl';
const original=read(triptych),lens=read(caustic);
assert.match(original,/use wave from "\.\.\/shared\/wave\.wl"/);
assert.doesNotMatch(original,/raySunPaths:/);
assert.equal(original.split('rayMediumDepth:1').length,2);
assert.equal(lens.split('raySunPaths:9').length,2);
const one=measure(triptych,original),nine=measure(caustic,lens);

// Mirror the exact in-memory edits in tests/fold-flux/build.mjs. The
// unmodified Triptych omits raySunPaths, whose language default is one.
const budgets=[1,9,16].map(raySunPaths=>{
  const insert=raySunPaths===1?'':',raySunPaths:'+raySunPaths;
  const entry=measure(triptych,original.replace('rayMediumDepth:1','rayMediumDepth:1'+insert));
  return {raySunPaths,insert,entry,project:combine(entry,wave,1),deltaFromOriginal:combine(entry,one,-1)};
});
const lensBudgets=[9,16].map(raySunPaths=>{
  const entry=measure(caustic,lens.replace('raySunPaths:9','raySunPaths:'+raySunPaths));
  return {raySunPaths,entry,deltaFromOriginal:combine(entry,nine,-1)};
});

console.log(JSON.stringify({
  tokenizer:{name,version,encoding},
  method:'Count UTF-8 source bytes and tokens including comments and newlines, physical lines after trimming trailing whitespace, and tokens with full-line // comments removed. Tokenize files separately. Exclude standard libraries, generated code, prompts and tool traffic.',
  triptych:{originalBudget:'implicit 1',sharedModule:wave,
    projectScope:'Entry plus wave.wl once. Deltas compare the same work against its checked-in entry.',budgets},
  caustic:{originalBudget:'explicit 9',budgets:lensBudgets},
  orbital:{
    source:measure('examples/orbital/main.wl'),
    scope:'Complete WorldLang program including controls, time, camera, grade and shading.',
    authoring:{basis:'Recorded by the author during this single AI task',firstCompilePassed:true,
      wlRepairRounds:0,scope:'Orbital .wl only. Host integration and Babylon implementation are excluded.'}
  },
  gallery:{source:measure('tests/orbit-peer/gallery.wgsl'),
    scope:'Standalone WGSL shading source only. Excludes HTML, host and Babylon glue, controls and display-pass source.'}
},null,2));
