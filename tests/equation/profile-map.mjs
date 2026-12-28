// Sample only chart construction. No runtime, GPU or peer ranking here.
// Validate all inputs generated during the sample against the measured cases.
import {Session} from 'node:inspector/promises';
import {basename,join} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {bandTargets} from './band-reference.mjs';
import {equationModel} from '../../src/equation-model.mjs';
import {patchMap} from '../../src/equation-patches.mjs';

const ticks=[0,30,111],iterations=3,samplingUs=500;
const cases=ticks.map(t=>{
  const {header}=JSON.parse(readFileSync(join(ROOT,'evidence/equation/inverse','tick-'+t+'.json')));
  const {parameters,domain}=bandTargets(t);
  const model=equationModel(join(ROOT,'tests/equation/search.wl'),'law.refract',parameters);
  return {model,domain,header};
});
const build=({model,domain,header})=>patchMap(model,domain,header.config).atlas;
build(cases[0]);
const runs=[];
const session=new Session();
session.connect();
try{
  await session.post('Profiler.enable');
  await session.post('Profiler.setSamplingInterval',{interval:samplingUs});
  for(let i=0;i<iterations;i++){
    await session.post('Profiler.start');
    const tables=cases.map(build);
    const {profile}=await session.post('Profiler.stop');
    for(const [j,table] of tables.entries())assert.equal(digest(table),cases[j].header.atlas);
    runs.push(count(profile));
  }
}finally{session.disconnect();}
const totals={};
for(const r of runs)for(const [k,v] of Object.entries(r))totals[k]=(totals[k]??0)+v;
const n=Object.values(totals).reduce((a,b)=>a+b);
const percent=Object.fromEntries(Object.entries(totals).map(([k,v])=>[k,Number((100*v/n).toFixed(2))]));
console.log(JSON.stringify({node:process.version,ticks,iterations,samplingUs,runs,n,percent},null,2));

function count({nodes,samples}){
  // The inspector assigns opaque IDs. The nodes array is not indexed by ID.
  const parents=new Map(),names=new Map();
  for(const {id,children,callFrame:f} of nodes){
    names.set(id,basename(f.url)+'/'+f.functionName);
    for(const child of children??[])parents.set(child,id);
  }
  const bins={interval:0,fit:0,table:0,gc:0,other:0};
  for(const leaf of samples){
    const stack=[];
    for(let i=leaf;i!==undefined;i=parents.get(i))stack.push(names.get(i));
    if(stack.includes('equation-atlas.mjs/fitTile')||stack.includes('equation-isolation.mjs/visitTiles'))bins.fit++;
    else if(stack.includes('equation-isolation.mjs/eachTile')||stack.includes('equation-isolation.mjs/compileMap'))bins.interval++;
    else if(stack.includes('equation-patches.mjs/patchMap'))bins.table++;
    else if(stack[0]?.includes('garbage collector'))bins.gc++;
    else bins.other++;
  }
  assert.ok(bins.interval>0&&bins.fit>0&&bins.table>0,'missing construction stacks');
  return bins;
}
