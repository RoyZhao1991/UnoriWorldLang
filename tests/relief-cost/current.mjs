// No material or timing changes are allowed between the production build
// and the independently measured candidate. Check both uninstrumented and
// instrumented versions of the test harness as well as the plain WL page.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {candidate} from './candidate.mjs';
import {execFileSync} from 'node:child_process';
import {ROOT} from '../util.mjs';
import {pagesFor} from '../relief-schedule/page.mjs';
import {resolved} from '../relief-cold/distance.mjs';
import {hash} from '../mesh-relief/build.mjs';
import {digest} from '../scatter-beam.mjs';
import {compile} from '../../src/compile.mjs';
import {validate} from '../../verify/index.mjs';
import {webPage} from '../../src/web.mjs';

const read=path=>JSON.parse(readFileSync(join(ROOT,'evidence/relief-cost',path)));
const c=compile(join(ROOT,'tests/mesh-relief/main.wl'),{portable:true,verify:validate});
assert.deepEqual(c.diags.json(),[]);
assert.ok(c.proof.ok);
const html=webPage(c);
assert.ok(!html.includes('/*moduleopaque:')&&!html.includes('/*opaquehdr:'));
// The actual authoring path must agree as well, before probes substitute
// the shared optical reference. Reconstruct from the frozen source patches.
const verified=candidate('certified',false);
try{
  const original=await import(pathToFileURL(join(verified.src,'src/web.mjs')));
  const web=original.webPage(c);
  assert.equal(digest(html),digest(web));
}finally{verified.clean();}
for(const w of [1920,3840]){
  const {info}=resolved(w,true);
  const timed=pagesFor(w);
  const checks=read('certified/quality-resolved-'+w+'.json');
  assert.deepEqual(info,checks.header.info);
  assert.deepEqual(timed.info,info);
  assert.equal(digest(c.wasm),info.base.wasm);
  for(let round=1;round<=3;round++){
    const block=read('repeat-'+round+'-'+w+'.json');
    const header=block.header.variants.certified;
    assert.equal(header.page,timed.output);
    assert.equal(header.quality,hash(checks));
    assert.equal(header.frames,hash(checks.engines.world.frames));
  }
  console.log(w,'WL',digest(html),'quality',info.output,'timing',timed.output);
}

// --cpu reconstructs the two original and optimized optical probes,
// recompiles each WL input and prints exact Wasm and patch hashes.
// Recorded GPU traces are checked structurally here. Repeat the GPU
// transition command to check pixel and temporal history equivalence.
const transition=candidate('transition',false);
try{
  const lines=s=>s.trim().split('\n').map(line=>JSON.parse(line));
  const log=lines(readFileSync(join(ROOT,'evidence/relief-cost/transitions.ndjson'),'utf8'));
  const headers=lines(execFileSync(process.execPath,
    ['tests/relief-pass/cinema-check.mjs','--combined','--cpu'],{cwd:transition.src,encoding:'utf8'}));
  assert.equal(log.length,4);
  assert.deepEqual(headers,log.slice(0,2));
  for(const [index,kind] of ['host','wl'].entries()){
    const r=log[index+2];
    assert.deepEqual([headers[index].name,r.kind,r.frames,r.age],[kind,kind,19-index,3-index]);
    assert.deepEqual(r.passCount,[5,0,1]);
    assert.deepEqual(r.bytesPerPixel,[140,0,8]);
    assert.ok(r.depth[0]>0&&r.depth[1]>r.depth[0]);
    assert.match(r.trace,/^[0-9a-f]{64}$/);
  }
  const limit=read('limit.json');
  assert.equal(limit.direct,limit.constant);
  assert.notEqual(limit.direct,limit.quantize);
  assert.deepEqual([limit.direct,limit.pack,limit.quantize,limit.clear,limit.cpu],
    [61984,62016,62016,62016,62016]);
  console.log('verified optical probe builds and measured attachment endpoint');
}finally{transition.clean();}
