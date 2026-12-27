// The supplemental programs are deliberately separate from the 70 original
// requirements. Compilation and release packaging never imply acceptance.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT} from './util.mjs';
const entries=[
  ...['texture-reflection','displaced-reflection','lighting-reflection','skinned-reflection','moving-mesh']
    .map(n=>'acceptance/07/'+n+'.wl'),
  'examples/filament/main.wl','trials/telemetry/attempt1.wl','trials/telemetry/stdlib.wl',
];
const sha=data=>createHash('sha256').update(data).digest('hex');
const results=entries.map(file=>{
  const c=compile(join(ROOT,file),{verify:validate,portable:true,release:true});
  assert.equal(c.proof?.ok,true,file);
  const html=webPage(c);
  return {file,wasm:c.wasm.byteLength,htmlBytes:Buffer.byteLength(html),proof:true,ms:c.ms.total,
    wasmSHA256:sha(c.wasm),htmlSHA256:sha(html)};
});
console.log(JSON.stringify(results,null,2));
