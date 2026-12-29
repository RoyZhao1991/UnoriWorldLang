import assert from 'node:assert/strict';
import {cpus,release} from 'node:os';
import {readFileSync} from 'node:fs';
import {finish as old} from '../../../../src/mesh.mjs';
import {finish as trial} from '../../../../../authored/src/mesh.mjs';
import {grid} from './mesh-inputs.mjs';
import {sha} from '../harness.mjs';
const reverse=process.argv.includes('--reverse');
const order=i=>((i%4===0||i%4===3)!==reverse)?[1,0]:[0,1];
const repeats=Number(process.env.REPEATS??32);
const out={utc:new Date(),cpu:cpus()[0].model,os:release(),node:process.version,reverse,repeats,
  hash:['hold','authored'].map(label=>sha(readFileSync(label+'/src/mesh.mjs'))),cases:[]};
const med=a=>{const s=a.slice().sort((x,y)=>x-y);return (s[s.length>>1]+s[(s.length-1)>>1])/2;};
const finishes=[old,trial];
for(const [n,kind] of [[2,'explicit'],[8,'explicit'],[30,'explicit'],[20,'split'],[24,'implicit'],[24,'mixed'],[24,'rare'],[24,'mostly'],[24,'alternating'],[24,'single']]){
  if(!process.argv.includes('--mixed')&&['rare','mostly','alternating','single'].includes(kind))continue;
  const label=kind+'-'+n,m=grid(n,kind);
  // Move the missing-normal sites through the same geometric grid.
  if(['rare','mostly','alternating','single'].includes(kind)){
    for(let i=0;i<m.nrm.length/3;i++){
      const missing=kind==='rare'?i%13!==0:kind==='mostly'?i%13===0:kind==='single'?i===0:i%2===0;
      if(missing)m.nrm.fill(0,3*i,3*i+3);
    }
  }
  const value=old(m,.4);
  assert.deepEqual(value,trial(m,.4),label);
  let checksum=0;
  function run(j,count){
    const finish=finishes[j],start=performance.now();
    for(let k=0;k<count;k++){
      const o=finish(m,.4);
      checksum^=o.idx.length;
    }
    return performance.now()-start;
  }
  const unit=Math.max(1,Math.floor(4000/m.idx.length));
  for(const j of order(0))run(j,unit*4);
  const pilot=[];
  for(const j of order(1))pilot[j]=run(j,unit);
  const count=Math.max(1,Math.ceil(3*unit/Math.max(...pilot)));
  const raw=[[],[]];
  for(let r=0;r<repeats;r++)for(const j of order(r))raw[j].push(run(j,count));
  assert.deepEqual(value,old(m,.4));assert.deepEqual(value,trial(m,.4));
  const ratios=raw[0].map((t,i)=>t/raw[1][i]);
  const pairedMedian=med(ratios),wins=ratios.filter(x=>x>1).length;
  const medians=raw.map(a=>med(a)/count);
  out.cases.push({label,count,pilot,raw,pairedMedian,wins,medians,checksum,sha:sha(JSON.stringify(value))});
  console.error(label,medians.map(v=>v.toFixed(3)).join('/'),pairedMedian.toFixed(3),wins+'/'+repeats);
}
console.log(JSON.stringify({...out,end:new Date()}));
