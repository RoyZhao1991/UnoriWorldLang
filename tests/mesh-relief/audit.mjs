// Offline only. Passing the evidence audit does not imply image equality.
import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {quality} from './verify.mjs';
import {folder} from './build.mjs';
import {digest} from '../scatter-beam.mjs';
import {reference} from './reference.mjs';
import {samples} from './samples.mjs';

const [mode='audit',dir=folder]=process.argv.slice(2);
assert.ok(['audit','record'].includes(mode));
function run(file,...args){
  return execFileSync(process.execPath,[fileURLToPath(new URL(file+'.mjs',import.meta.url)),...args],
    {encoding:'utf8'}).trim().split('\n');
}
const full={};
for(const variant of ['explicit','source','ordinal']){
  const list=[];
  for(const w of [1920,3840]){
    const {data,summary}=await quality(w,false,dir,variant);
    for(const id of ['babylon','three']){
      const byFrame=new Map(data.engines[id].delta.map(d=>[d.i,d]));
      for(const ch of ['hdr','rgba']){
        const first=[0,1].map(i=>byFrame.get(i)?.[ch].pixels??0);
        const rest=data.engines.world.frames.slice(2).map((_,i)=>byFrame.get(i+2)?.[ch]);
        const later=rest.reduce((a,r)=>a+(r?.pixels??0),0);
        assert.equal(summary[id][ch].pixels,first[0]+first[1]+later);
        summary[id][ch].split={first,later,laterMax:Math.max(...rest.map(r=>r?.max??0))};
      }
    }
    if(variant!=='ordinal'){
      const {replay,differences}=await samples(w,'audit',dir,variant);
      summary.replayed=replay.filter(row=>row.match).length;
      summary.slots=[...new Set(differences.map(d=>d.slot))];
    }
    if(variant==='explicit')summary.reference=reference(w,dir);
    list.push(summary);
    console.log(variant,w,'eligible',summary.eligible,'HDR max',summary.three.hdr.max,'RGBA max',summary.three.rgba.max);
  }
  full[variant]=list;
}
for(const variant of ['explicit','source']){
  full[variant+'Probe']=run('interpolation','audit',dir,variant).map(line=>JSON.parse(line));
}
full.hold=run('hold','audit',dir).map(line=>JSON.parse(line));
console.log(run('guards',dir).join('\n'));
run('vertices','audit',dir);
const {result}=JSON.parse(readFileSync(join(dir,'vertices.json')));
full.vertices={inputs:result.width*result.height*result.output.length};
for(const id of ['source','explicit']){
  full.vertices[id]=[0,1].map(k=>({count:result.output.reduce((n,v)=>n+v[id][k].total,0),
    max:Math.max(...result.output.map(v=>v[id][k].max))}));
}
const summaryPath=join(dir,'summary.json');
full.files=Object.fromEntries(readdirSync(dir).sort().filter(k=>k.endsWith('.json')&&k!=='summary.json')
  .map(k=>[k,digest(readFileSync(join(dir,k)))]));
if(mode==='record')writeFileSync(summaryPath,JSON.stringify(full,null,2)+'\n',{flag:'wx'});
assert.deepEqual(JSON.parse(readFileSync(summaryPath)),full);
console.log('Offline verification passed. Use verify.mjs require-match for the image gate.');
