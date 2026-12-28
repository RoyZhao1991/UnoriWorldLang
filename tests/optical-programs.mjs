// Programs differ only by ordinary WL module boundaries. The old compiler
// fell back to finite differences on these helper calls. The explicit probe
// lowering preserves its other optimizations for comparison.
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ROOT} from './util.mjs';
import {focus} from './focus.mjs';
import {webPage} from '../src/web.mjs';
import {digest} from './scatter-beam.mjs';

const root='acceptance/07/functions/';
const list={
  disk:['acceptance/07/mirror-disk.wl','disk/mirror-disk.wl','disk/fold.wl'],
  nacre:['examples/focusing/main.wl','nacre/main.wl','shared/wave.wl'],
  triptych:[root+'inline/main.wl','triptych/main.wl','shared/wave.wl']
};
export function buildOpticalProgram(work,variant,release=false){
  const [flat,main,lib]=list[work];
  const inline=variant==='inline',before=variant==='probes',general=variant==='general';
  const unbound=variant==='unbound';
  assert.ok(inline||before||general||unbound||variant==='current');
  const files=inline?[flat]:[root+main,root+lib];
  const entry=join(ROOT,files[0]);
  const deps=Object.fromEntries(files.map(f=>[f,digest(readFileSync(join(ROOT,f)))]));
  const code=readFileSync(entry,'utf8');
  const start=performance.now();
  const c=focus(code,{entry,general,release,
    lowering:before?{scalar:true,groups:true}:general?{analytic:true}:
      unbound?{analytic:true,scalar:true,groups:true,bindings:false}:undefined});
  const compileMs=performance.now()-start;
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  const f=c.report.rayPlan.features;
  assert.equal(!!f.solarDifferentials,!before);
  assert.equal(f.pairedProbes,!general);
  assert.equal(f.solarHelperCalls,inline||before?undefined:work==='triptych'?3:1);
  assert.equal(f.solarDiskMaxSamples,work==='disk'?32:undefined);
  const page=webPage(c);
  return {page,compileMs,info:{deps,wasm:digest(c.wasm),page:digest(page),
    bytes:c.wasm.length,pageBytes:Buffer.byteLength(page)}};
}
