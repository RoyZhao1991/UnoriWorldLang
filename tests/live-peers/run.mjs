// --probe [dir] validates the full browser result and optionally archives
// compact evidence. --measure dir requires that archive. --audit runs
// offline, including an independent replay of every retained physical row.
import assert from 'node:assert/strict';
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createCompute} from '../../runtime/compute.js';
import {digest} from '../scatter-beam.mjs';
import {resources} from '../orbit-peer/observe.mjs';
import {directory} from '../equation/inverse-band.mjs';
import {fixture} from './fixture.mjs';
import {adapters} from './runner.mjs';
import {probe,auditProbe} from './preflight.mjs';
import {settings,measure,auditTiming} from './timing.mjs';

const [mode='--audit',out,...extra]=process.argv.slice(2);
assert.ok(['--probe','--measure','--audit','--audit-physics'].includes(mode)&&!extra.length);
const path=join(out??directory,'live-physics.json'),timing=join(out??directory,'live-peers.json');
const load=path=>JSON.parse(readFileSync(path));
const save=(path,data)=>writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
const task=fixture();
const {base,expected,generate,spec}=task;
const {versions,orders,kernel,groups,inputs,output}=base;
assert.equal(digest(adapters),base.adapters);
assert.equal(digest(createCompute.toString()),base.runtime);
assert.equal(digest(resources.toString()),base.observer);
assert.ok(inputs.every(input=>!input.resident));
assert.equal(inputs[1].count,base.settings.count);
assert.equal(inputs[0].count*16,Math.max(...expected.map(f=>f.rawBytes)));
assert.equal(orders.length,6);
assert.equal(new Set(orders.map(o=>o.join('/'))).size,orders.length);
for(const o of orders)assert.deepEqual(o.toSorted(),Object.keys(versions).sort());
const scripts=names=>Object.fromEntries(names.map(name=>[name,
  digest(readFileSync(new URL(name+'.mjs',import.meta.url)))]));
const header={versions,kernel,groups,inputs,output,expected,
  spec:digest(JSON.stringify(spec)),builder:digest(generate),reference:base.spec,
  adapters:base.adapters,runtime:base.runtime,observer:base.observer,
  scripts:scripts(['client','runner','compare','fixture','physics','preflight','../equation/band-reference'])};
if(mode==='--probe'&&out)assert.ok(!existsSync(path),'Choose a new output directory');
if(mode==='--measure')assert.ok(out&&!existsSync(timing),'Specify a directory with physics evidence and no timings');
const data=mode==='--probe'?{header,...await probe(task)}:load(path);
assert.deepEqual(data.header,header);
const frames=auditProbe(task,data);
const summary=frames.map((row,i)=>{
  const {summary:s,saved}=data.physics[i];
  return {t:row.t,tableMatchesNode:row.raw===expected[i].raw,outputMatchesNode:row.output===expected[i].output,
    saved,verified:s.verified,paths:s.paths,energyChecks:s.within1,maxRelativeBound:s.energy.maxBound,
    maxResidual:s.maxResidual};
});
console.log(JSON.stringify({device:data.checks[0].device,summary}));
if(mode==='--probe'&&out){
  mkdirSync(out,{recursive:true});
  save(path,data);
}
if(mode==='--measure'||mode==='--audit'){
  const timingHeader={physics:digest(readFileSync(path)),orders,settings,scripts:scripts(['run','timing'])};
  const verified=data.checks[0];
  const raw=mode==='--measure'?{header:timingHeader,...await measure(task,verified)}:load(timing);
  assert.deepEqual(raw.header,timingHeader);
  const result=auditTiming(task,verified,raw);
  if(mode==='--measure')save(timing,raw);
  console.log(JSON.stringify(result));
}
