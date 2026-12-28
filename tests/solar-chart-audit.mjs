// Recompile every recorded artifact, including the previous lowering,
// before comparing the independent captures. No browser is needed here.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {expectedStop} from './solar-stop-reference.mjs';

const data=join(ROOT,'evidence/solar-chart');
const run=(script,...args)=>execFileSync(process.execPath,[join(ROOT,'tests',script+'.mjs'),...args],{encoding:'utf8',cwd:ROOT}).trim();
const load=name=>JSON.parse(readFileSync(join(data,name+'.json')));
const proof=JSON.parse(run('solar-chart'));
assert.equal(proof.states,120);
assert.equal(proof.changed,56);
assert.equal(proof.identical,56);
for(const name of ['edge','edge-moving']){
  const before=proof.stats[name+'/previous'],after=proof.stats[name+'/current'];
  assert.ok(after.mean<before.mean&&after.worst<=before.worst);
}
const control=[];
for(const g of [false,true])for(const sign of [false,true])for(let i=0;i<11;i++){
  const a=expectedStop('edge',160,g,sign,i,true,.0082);
  assert.equal(a.oldVisible,7);
  assert.ok(Math.abs(a.newVisible-7)<1e-11);
  control.push(a.margin);
}
assert.ok(Math.min(...control)>.001);
const series={};
for(const suite of ['quality','holdout']){
  const file=join(data,suite+'.json');
  run('solar-disk','--audit',file,suite,'explicit','current');
  run('solar-disk','--audit',join(data,'../solar-disk',suite+'.json'),suite);
  const old=load('../solar-disk/'+suite),active=load(suite);
  assert.notEqual(active.header.builds.paired.page,old.header.builds.paired.page);
  assert.deepEqual(active.rows,old.rows);
  assert.equal(active.rows.length,36);
  series[suite]=active.rows.length;
}
run('solar-disk-release','--audit',join(data,'release.json'),'--current');
const lines=run('solar-chart-cost').split('\n');
lines.push(run('solar-chart-cost','--audit',join(data,'repeat'),'stable'));
const summaries=lines.map(s=>JSON.parse(s));
const stamps=new Set(),timings=new Set();
for(const [i,test] of summaries.entries()){
  const d=load((i===summaries.length-1?'repeat/':'')+test.task);
  assert.ok(!stamps.has(d.utc));
  stamps.add(d.utc);
  for(const run of d.runs)for(const sample of run.samples){
    const key=JSON.stringify(sample.rows);
    assert.ok(!timings.has(key));
    timings.add(key);
  }
}
for(const ids of [['transition','equivalent','storage'],['slab','glass','sheet'],['stable','repeat/stable']]){
  const a=load(ids[0]);
  for(const id of ids.slice(1)){
    const b=load(id);
    assert.deepEqual(a.info.current,b.info.current);
    assert.deepEqual(a.shots.map(s=>s.current),b.shots.map(s=>s.current));
  }
}
console.log(JSON.stringify({proof,control:control.length,series,measurements:stamps.size}));
for(const s of lines)console.log(s);
