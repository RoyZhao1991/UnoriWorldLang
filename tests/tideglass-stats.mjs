// Run from the WorldLang repository root. Prints an array of four snapshots.
// node tests/tideglass-stats.mjs
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
const load=p=>import(pathToFileURL(resolve(p)));
const {compile}=await load('src/compile.mjs'),{webPage}=await load('src/web.mjs');
const {validate}=await load('verify/index.mjs'),{launch}=await load('tests/browser.mjs');
const c=compile(resolve('examples/tideglass/main.wl'),{portable:true,release:false,verify:validate});
assert.ok(c.proof.ok);
const dir=mkdtempSync(join(tmpdir(),'wl-tideglass-')),file=join(dir,'tideglass.html');
const width=1280,height=720;
async function capture(){
  const out=[];
  for(const n of [1,1,59,120]){
    wl.step(n);wl.frame(0);
    await wl.renderer.device.queue.onSubmittedWorkDone();
    out.push({
      tick:wl.state("main.frame"),stats:structuredClone(wl.world.cinema.stats),
      metrics:structuredClone(wl.world.metrics()),field:wl.prog.meta.fields[0],
      rayFields:wl.prog.meta.rayFields,renderScale:wl.renderScale,errors:wl.renderer.errors
    });
  }
  return out;
}
let b;
try {
  writeFileSync(file,webPage(c));
  b=await launch({width,height,developer:false});
  const p=await b.page(pathToFileURL(file).href+'?manual=1&quality=native&size='+width+'x'+height);
  try {
    await p.ready(25000);await p.settle();
    const rows=await p.ev('('+capture+')()');
    assert.deepEqual(rows.map(r=>r.tick),[1,2,61,181]);
    for(const r of rows){
      assert.deepEqual([r.field.words,r.renderScale,r.stats.rayTriangles,r.stats.rayBuilds],[241*169*4,1,6,1]);
      assert.deepEqual(r.rayFields,[0]);assert.deepEqual(r.errors,[]);
      assert.equal(r.metrics.adapter.fallback,false);assert.equal(r.metrics.bytes.fields,241*169*16);
    }
    assert.deepEqual(await p.ev('[wl.trap,wl.lost]'),[null,0]);
    assert.deepEqual(p.errors(),[]);
    console.log(JSON.stringify(rows,null,2));
  }finally{await p.close();}
}finally{await b?.close();rmSync(dir,{recursive:true,force:true});}
