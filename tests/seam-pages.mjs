// Rebuild the 34-program comparison against the runtime immediately
// before the single-bounce triangle fix. Wasm is identical within each pair.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
const rows=readFileSync(join(ROOT,'evidence/beam/seam-pages.ndjson'),'utf8').trim().split('\n').map(v=>JSON.parse(v));
const sources=new Set(rows.map(r=>r.file));
assert.equal(sources.size,34);
assert.equal(rows.length,68);
let changed=0;
for(const file of sources){
  const builds=rows.filter(v=>v.file===file);
  assert.deepEqual(builds.map(v=>v.release),[false,true]);
  for(const item of builds){
    const c=compile(join(ROOT,file),{portable:true,release:item.release});
    const old=webPage(c,undefined,{watertightRays:false}),page=webPage(c);
    assert.equal(digest(c.wasm),item.wasm,file);
    assert.equal(digest(old),item.legacy,file);
    assert.equal(digest(page),item.new,file);
    assert.equal(page!==old,item.changed,file);
    if(item.changed){
      assert.ok(c.meta.layout.ray_colors&&!c.meta.cinema?.reflectionLayers&&!(c.meta.cinema?.reflectionBounces>1));
      changed++;
    }
  }
}
assert.equal(changed,22);
console.log(JSON.stringify({programs:sources.size,changed,unchanged:rows.length-changed}));
