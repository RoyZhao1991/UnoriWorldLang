import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {ROOT} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {digest} from '../scatter-beam.mjs';
import {resources,observe} from '../orbit-peer/observe.mjs';
import {install,trace} from '../orbit-stages/probe.mjs';
import {fixture,hash,ids} from '../orbit-stages/build.mjs';
import {lift} from './lift.mjs';
import {fold} from './constants.mjs';
export {hash,ids,trace};
const entry=join(ROOT,'examples/equation-orbit/main.wl');
const started=performance.now();
const stock=compile(entry,{portable:true,verify:validate});
assert.deepEqual(stock.diags.json(),[]);assert.ok(stock.proof.ok);
const baselineMs=performance.now()-started;
export async function build(w,kind='flat'){
  const f=await fixture(w);
  const before=performance.now();
  const variant=kind==='flat'?lift(stock,16):fold(webPage(stock),stock);
  const {compiled=stock,plan}=variant;
  assert.ok(plan);
  const html=variant.html??webPage(compiled);
  const compileMs=baselineMs+performance.now()-before;
  assert.ok(html!==webPage(stock));
  // Remove the exact diagnostic preamble from our own stage-test helper.
  // Verify each recovered uninstrumented peer against the formal archive.
  const pages={world:html};
  for(const id of ['babylon','three']){
    const page=f.page(id,false).replace('<script>('+install+')();</script>','');
    const timing=JSON.parse(readFileSync(join(ROOT,'evidence/industry-current',id,'times-'+w+'.json')));
    assert.equal(digest(page),timing.header.info[id]);
    assert.equal(digest(webPage(stock)),timing.header.info.world);
    pages[id]=page;
  }
  const probe='<script>('+resources+')();('+install+')();('+observe+')();</script>';
  const check=Object.fromEntries(ids.map(id=>[id,pages[id].replace('<head>','<head>'+probe)]));
  const header={w,h:w*9/16,base:f.header.reference,controls:f.header.sequence,source:digest(readFileSync(entry)),
    wasm:digest(compiled.wasm),shader:digest(compiled.wgsl),plan,
    ...(kind==='flat'?{}:{display:digest(variant.wgsl)}),
    pages:ids.map(id=>[id,digest(pages[id]),digest(check[id])]),qualityProbe:digest(trace.toString())};
  return {...f,pages,check,header,compileMs};
}
