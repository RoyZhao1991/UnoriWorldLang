// Verify that the numerical-probe comparison is the actual former compiler,
// and keep the failed module expansion as a reproducible negative control.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {digest} from './scatter-beam.mjs';
import {buildOpticalProgram} from './optical-programs.mjs';
import {pairedTiming} from './paired-timing.mjs';

const [mode='--audit',old]=process.argv.slice(2);
const dir=join(ROOT,'evidence/differentials');
const record=join(dir,'history.json');
const prior='db97287a9563db9e5dc07e34fdef611d82f81f9c';
assert.ok(mode==='--audit'||mode==='--capture'&&old);
const works=['nacre','triptych','disk'];
const info={};
for(const name of works)info[name]=buildOpticalProgram(name,'probes').info;
if(mode==='--capture'){
  const load=file=>import(pathToFileURL(resolve(old,file+'.mjs')));
  const {compile}=await load('src/compile'),{validate}=await load('verify/index'),{webPage}=await load('src/web');
  for(const [name,x] of Object.entries(info)){
    const c=compile(join(ROOT,Object.keys(x.deps)[0]),{portable:true,verify:validate});
    assert.ok(c.proof.ok&&!c.report.rayPlan.features.solarDifferentials);
    assert.deepEqual(c.diags.json(),[]);
    assert.equal(digest(c.wasm),x.wasm,name);
    assert.equal(digest(webPage(c)),x.page,name);
  }
  writeFileSync(record,JSON.stringify({prior,info},null,2)+'\n',{flag:'wx'});
}
assert.deepEqual(JSON.parse(readFileSync(record)),{prior,info});
console.log(JSON.stringify({prior,identicalProbeBuilds:works}));

for(const work of ['triptych','nacre']){
  const names=['inline','current'],src=join(dir,'unbound',work+'-inline-1920.json');
  const raw=JSON.parse(readFileSync(src)),before=buildOpticalProgram(work,'inline');
  const trial=buildOpticalProgram(work,'unbound'),next=buildOpticalProgram(work,'current');
  assert.deepEqual(trial.info.deps,next.info.deps);
  assert.notEqual(trial.info.page,next.info.page);
  const {check}=pairedTiming({names,info:{inline:before.info,current:trial.info},keys:[],
    faces:work==='triptych'?40:16,
    resources(id,s,base){
      for(const k of ['gpu','host','patches'])assert.deepEqual(s[k],base[k]);
    },
    compare(d){assert.ok(work==='triptych'&&d.changed>0&&d.max>0);}
  });
  const bad=check(raw,1920);
  const max=k=>Math.max(...bad.deltas.map(d=>d[k]?.max??0));
  if(work==='triptych'){
    assert.equal(max('rgba'),217);
    assert.ok(bad.deltas.every(d=>d.hdr&&d.rgba));
  }else assert.ok(bad.deltas.every(d=>Object.keys(d).length===0));
  if(mode==='--audit'){
    const good=JSON.parse(readFileSync(join(dir,work+'-inline-1920.json')));
    assert.deepEqual(good.info,{inline:before.info,current:next.info});
    assert.deepEqual(good.shots.map(f=>f.inline),raw.shots.map(f=>f.inline));
    assert.ok(good.shots.every(f=>!Object.keys(f.deltas).length));
  }
  console.log(JSON.stringify({work,frames:raw.shots.length,maxHDR:max('hdr'),maxDisplay:max('rgba')}));
}
