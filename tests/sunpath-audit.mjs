// Rebuild local pages and recheck captured measurements without launching
// Chrome. GPU timing and image acquisition stay in the individual runners.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {focus} from './focus.mjs';
import {digest} from './scatter-beam.mjs';
import {webPage} from '../src/web.mjs';

const dir=join(ROOT,'evidence/sunpath');
const read=file=>JSON.parse(readFileSync(join(dir,file)));
const release=read('release.json'),report={work:{},timing:[]};
const run=(name,...args)=>execFileSync(process.execPath,[join(ROOT,'tests',name+'.mjs'),...args],
  {cwd:ROOT,encoding:'utf8'}).trim();
for(const [id,path,distinct] of [
  ['lens','acceptance/07/mirror-focus.wl',6],
  ['nacre','examples/focusing/main.wl',5],
  ['fold','acceptance/07/mirror-fold.wl',12]
]){
  const entry=join(ROOT,path),s=readFileSync(entry,'utf8'),r=release[id];
  const explicit=s.replace('reflection:"scene"','reflection:1.0,rayMaterials:true,rayMedia:true');
  for(const [code,cost] of [[s,r.cost],[explicit,r.expanded]]){
    const c=focus(code,{legacyStore:true,entry,release:true});
    assert.ok(c.proof.ok&&c.report.rayPlan.features.solarDifferentials);
    const page=webPage(c,undefined,{uniformRayNodes:false});
    assert.equal(digest(page),r.html);
    assert.equal(Buffer.byteLength(page),r.bytes);
    assert.equal(Buffer.byteLength(code),cost.bytes);
    assert.equal(code.trimEnd().split('\n').length,cost.lines);
  }
  assert.equal(digest(s),r.source);
  for(const row of r.rows){
    assert.ok(row.ok&&!row.adapter.fallback);
    assert.match(row.rgba,/^[a-f0-9]{64}$/);
  }
  const shots=r.rows.map(x=>x.rgba);
  if(id==='nacre'){
    assert.deepEqual(r.rows.map(x=>x.code),['Space',null,'KeyC','KeyC','KeyW','KeyW','Space',null]);
    for(const i of [1,3,5])assert.equal(shots[i],shots[0]);
  }else assert.equal(shots.at(-1),shots[0]);
  assert.equal(new Set(shots).size,distinct);
  report.work[id]={sha:r.html,source:r.cost,bytes:r.bytes,shots:shots.length,distinct};
}
run('focus-art','check',join(dir,'nacre.json'),'analytic');
run('focus-wave-reference');
run('focus-roots-reference');
run('focus-degenerate');
report.fold=JSON.parse(run('focus-roots'));
report.wave=JSON.parse(run('focus-wave','json'));
for(const name of ['nacre','focus','fold']){
  for(const line of run('focus-cost','check',dir,name,'analytic').split('\n')){
    const {w,compileMs,general,paired}=JSON.parse(line),raw=read(name+'-'+w+'.json');
    for(const x of raw.shots)assert.deepEqual(x.deltas,{});
    const row={name,w,compileMs,ratio:paired.fps/general.fps};
    for(const [id,r] of Object.entries({general,paired})){
      const blocks=raw.runs.filter(x=>x.id===id).flatMap(x=>x.samples);
      const waits=blocks.filter(s=>s.n===1).flatMap(s=>s.rows.map(([_,end])=>end));
      assert.equal(waits.length,128);
      const slow=waits.filter(t=>t>1000/60).length;
      row[id]={...r,slow,max:Math.max(...waits)};
    }
    report.timing.push(row);
  }
}
console.log(JSON.stringify(report,null,2));
