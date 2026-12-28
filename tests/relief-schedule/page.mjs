import assert from 'node:assert/strict';
import {resources,observe} from '../orbit-peer/observe.mjs';
import {hash,peers,observeWork,session,bind} from '../mesh-relief/build.mjs';
import {checkSetup} from '../mesh-relief/verify.mjs';
import {resolved} from '../relief-cold/distance.mjs';

// Remove exactly the three probes from the checked pages. No shader,
// geometry, camera, postprocess, coverage or distance-pass edits.
export function pagesFor(w){
  const {pages,info}=resolved(w,true);
  const probe=`<script>(${resources})();(${observe})();(${observeWork})();</script>`;
  for(const id of peers){
    const parts=pages[id].split(probe);
    assert.equal(parts.length,2);
    pages[id]=parts.join('');
  }
  return {pages,info,probe:hash(probe),output:hash(pages)};
}
export async function visit(w,pages,id,fn){
  await session(w,pages,async open=>open(id,async(p,start)=>{
    const setup=await bind(id,p,w,start);checkSetup(id,setup);
    const check=await p.ev(`[!!globalThis.readOrbit,!!globalThis.orbitBytes,!!globalThis.work,globalThis.contractCount]`);
    assert.deepEqual(check.slice(0,3),[false,false,false]);
    assert.ok(check[3]>0);
    await fn(p,{...setup,contracts:check[3]});
  }),process.env.WL_PEER_MODULES);
}
