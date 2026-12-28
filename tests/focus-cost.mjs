// Both versions solve the same nonlinear refracted solar path. Disabling
// caustics or replacing them by straight shadows would change the workload.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {focus,source} from './focus.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {pairedTiming} from './paired-timing.mjs';

const [action,dir=join(ROOT,'evidence/caustics'),kind='focus',method='probes']=process.argv.slice(2);
assert.ok(['focus','nacre','fold'].includes(kind));
assert.ok(['probes','analytic'].includes(method));
const current=method==='analytic';
const animated=kind==='nacre',fold=kind==='fold';
if(fold)assert.ok(current,'fold needs multiple connections');
const entry=animated?join(ROOT,'examples/focusing/main.wl'):fold?join(ROOT,'acceptance/07/mirror-fold.wl'):undefined;
const program=entry?readFileSync(entry,'utf8'):source;
const names=['general','paired'],keys=animated?[]:fold?['KeyD','KeyV','KeyD','KeyH']:['Digit2','Space','Digit3','Space'];
const pages={},info={},compileMs={};
for(const key of names){
  const general=key==='general',t=performance.now(),c=focus(program,{legacyStore:true,general,entry,lowering:current?(general?{analytic:true}:undefined):{}});
  compileMs[key]=performance.now()-t;
  assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
  assert.equal(c.report.rayPlan.features.pairedProbes,!general);
  assert.equal(!!c.report.rayPlan.features.solarDifferentials,current);
  assert.equal(!!c.meta.rayLeafGroups,current&&!general);
  const page=pages[key]=webPage(c,undefined,{uniformRayNodes:false});
  info[key]={source:digest(program),wasm:digest(c.wasm),page:digest(page),
    bytes:c.wasm.length,pageBytes:Buffer.byteLength(page)};
}
const {measure,check}=pairedTiming({
  names,pages,info,compileMs,keys,faces:16,
  resources(id,s,base){
    assert.equal(s.gpu,base.gpu);assert.equal(s.host,base.host);
    assert.equal(s.patches,null);
  },
  compare(d,k,w){assert.fail(JSON.stringify({d,k,w}));}
});
for(const w of [1920,3840]){
  if(action==='run')mkdirSync(dir,{recursive:true});
  const path=join(dir,kind+'-'+w+'.json');
  const data=action==='run'?await measure(w):JSON.parse(readFileSync(path));
  if(action==='run')writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  const result=check(data,w);
  assert.equal(new Set(data.shots.map(x=>x.paired.hdr)).size,animated?5:fold?3:4);
  assert.equal(new Set(data.shots.map(x=>x.paired.rgba)).size,animated?5:fold?3:4);
  console.log(JSON.stringify(result));
}
