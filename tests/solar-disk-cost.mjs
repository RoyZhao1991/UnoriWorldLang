// Paired comparison. Both builds compile one identical program, with
// the same root budget, angular samples, node layout and geometry bytes.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {focus,originalDisk} from './focus.mjs';
import {webPage} from '../src/web.mjs';
import {uniformRayNodeCount} from '../runtime/cinema.js';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {pairedTiming} from './paired-timing.mjs';

const [action='--audit',dir=join(ROOT,'evidence/solar-disk'),...only]=process.argv.slice(2);
assert.ok(['--run','--audit'].includes(action));
const legacy=only[0]==='--implicit',rounding=only[0]==='--rounding';
if(legacy||rounding)only.shift();
const tasks={'fold-1920':1920,'fold-3840':3840,'disk-320':320};
for(const task of only.length?only:Object.keys(tasks)){
  assert.ok(Object.hasOwn(tasks,task));
  const w=tasks[task],disk=task.startsWith('disk');
  const entry=join(ROOT,'acceptance/07/mirror-'+(disk?'disk':'fold')+'.wl');
  const program=readFileSync(entry,'utf8'),names=rounding?['implicit','explicit']:['storage','uniform'];
  const keys=disk?['KeyD','KeyF','KeyV','KeyS']:['KeyD','KeyV','KeyD','KeyH'];
  const pages={},info={},compileMs={};
  for(const key of names){
    const legacyStore=legacy||key==='implicit';
    const t=performance.now(),c=focus(program,{entry,legacyStore,lowering:originalDisk});
    compileMs[key]=performance.now()-t;
    assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
    assert.equal(c.report.rayPlan.features.solarDiskSamples,disk?16:undefined);
    assert.equal(c.meta.cinema.raySunPaths,9);
    assert.equal(uniformRayNodeCount(c.meta),36);
    const page=pages[key]=key!=='storage'?webPage(c):webPage(c,undefined,{uniformRayNodes:false});
    assert.equal(page.includes('var<uniform> rayScene:'),key!=='storage');
    assert.equal(page.includes('cfg.roundSolar=meta.raySolarRound'),!legacyStore);
    info[key]={source:digest(program),wasm:digest(c.wasm),page:digest(page),
      bytes:c.wasm.length,pageBytes:Buffer.byteLength(page)};
  }
  const [before,after]=names;
  if(!rounding)assert.equal(info.uniform.wasm,info.storage.wasm);
  else assert.notEqual(info.explicit.wasm,info.implicit.wasm);
  const {measure,check}=pairedTiming({
    names,pages,info,compileMs,keys,faces:16,
    resources(id,s,base){
      assert.equal(s.gpu,base.gpu);assert.equal(s.host,base.host);
      assert.equal(s.patches,null);
    },
    compare(d,k,w){
      // Only an intentional final binary16 conversion may alter a word.
      // Both memory layouts must remain bit-exact for either conversion.
      assert.ok(rounding&&k==='hdr'&&d.changed>0&&d.ulps===1,JSON.stringify({d,k,w}));
    }
  });
  const path=join(dir,(rounding?'round-':'')+task+'.json');
  if(action==='--run')mkdirSync(dir,{recursive:true});
  const data=action==='--run'?await measure(w):JSON.parse(readFileSync(path));
  if(action==='--run')writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  const result=check(data,w);
  for(const k of ['hdr','rgba'])assert.equal(new Set(data.shots.map(x=>x[after][k])).size,disk?5:3);
  console.log(JSON.stringify({task,...result,ratio:result[after].fps/result[before].fps}));
}
