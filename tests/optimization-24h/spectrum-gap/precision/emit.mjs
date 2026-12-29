import {compile,defaultRead} from '../ref/src/compile.mjs';
import {validate} from '../ref/verify/index.mjs';
import {ROOT} from '../ref/tests/util.mjs';
import {join,resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
const entry=join(ROOT,'tests/mesh-relief/main.wl');
const c=compile(entry,{portable:true,verify:validate});writeFileSync('ref.wgsl',c.wgsl);
import {masked} from '../ref/tests/relief-cold/coverage.mjs';
import {build} from '../ref/tests/mesh-relief/build.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const maskedShader=masked(true);writeFileSync('opaque.wgsl',maskedShader);
const sha=x=>createHash('sha256').update(x).digest('hex');
const evidence=p=>JSON.parse(readFileSync(process.env.WL_COMPARISON_EVIDENCE+p+'.json'));
const peer=readFileSync('../ref/tests/mesh-relief/lighting.wgsl','utf8');
const sources={lighting:sha(peer),world:sha(c.wgsl),coverage:sha(maskedShader),material:sha(defaultRead(entry))};
for(const w of [1920,3840]){
 const sample=evidence('relief-cold/samples-opaque-'+w);
 const current=build(w,true);
 for(const name of ['three','babylon']){
  assert.ok(current.pages[name].includes(JSON.stringify(peer)));
  assert.ok(current.pages[name].includes(name==='three'?'new T.NodeMaterial()':"new ShaderMaterial('strip'"));
 }
 const original=sample.header.info.base;
 assert.equal(sources.material,original.source);
 assert.equal(original.source,current.info.source);
 console.log(w,original.source,original.wasm===current.info.wasm);
}
console.log(sources);
