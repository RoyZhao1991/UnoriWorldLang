import {build} from './expand.mjs';
import {writeInkField} from '../../../runtime/ink-field.js';
import {writeFileSync,readFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import assert from 'node:assert/strict';

const [action,path]=process.argv.slice(2);
const order=['portable','full','branch'],sizes=[256,512,768,1024,1536,2048],inputs=['annulus','mix','flat'];
const rows=action==='audit'?JSON.parse(gunzipSync(readFileSync(path))):[];
function median(arr,p=.5){
  const sorted=arr.slice().sort((a,b)=>a-b);
  return +sorted[Math.ceil(p*sorted.length)-1].toFixed(3);
}
if(action==='run'){
  const kernels=Object.fromEntries(order.slice(1).map(magnitude=>[magnitude,build(sizes.at(-1),{magnitude})]));
  const methods={portable:writeInkField,full:kernels.full.run,branch:kernels.branch.run};
  let seed=8839;
  function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296;}
  for(const n of sizes){
    const count=n*n,dst={portable:new Float32Array(4*count)};
    for(const [key,k]of Object.entries(kernels))dst[key]=new Float32Array(k.buffer.buffer,64,4*count);
    const aspect=.98+(n%7)*.14;
    const grids={flat:new Float32Array(count),mix:new Float32Array(count),annulus:new Float32Array(count)};
    for(let y=0,p=0;y<n;y++)for(let x=0;x<n;x++,p++){
      const a=aspect*(x/(n-1)-.5),b=y/(n-1)-.5;
      grids.annulus[p]=.08-Math.abs(Math.sqrt(a*a+b*b)-.27);
      grids.mix[p]=random()-.5;
      grids.flat[p]=.125;
    }
    for(const type of inputs){
      const grid=grids[type];
      for(const key of order){
        methods[key](dst[key],grid,n,aspect);
        const view=d=>Buffer.from(d.buffer,d.byteOffset,d.byteLength);
        assert.ok(view(dst[key]).equals(view(dst.portable)));
      }
      const repeat=Math.max(1,Math.ceil(530000/count));
      for(let pair=0;pair<6;pair++){
        const seq=order.slice(pair%3).concat(order.slice(0,pair%3));
        if(pair>=3)seq.reverse();
        for(const key of seq){
          const write=methods[key],output=dst[key];
          const start=process.threadCpuUsage(),t0=performance.now();
          for(let i=0;i<repeat;i++)write(output,grid,n,aspect);
          const ms=(performance.now()-t0)/repeat;
          const {user,system}=process.threadCpuUsage(start);
          rows.push({n,type,pair,key,wall:ms,cpu:(user+system)/1000/repeat,touch:output[8*pair]});
        }
      }
    }
  }
  writeFileSync(path,gzipSync(JSON.stringify(rows)),{flag:'wx'});
}
assert.equal(rows.length,sizes.length*inputs.length*order.length*6);
for(const n of sizes)for(const type of inputs){
  const selected=rows.filter(row=>row.n===n&&row.type===type);
  const table=order.map(key=>selected.filter(row=>row.key===key).sort((a,b)=>a.pair-b.pair));
  for(const t of table)assert.deepEqual(t.map(r=>r.pair),[0,1,2,3,4,5]);
  for(let i=0;i<6;i++)for(const t of table)assert.equal(t[i].touch,table[0][i].touch);
  console.log(n,type,...table.map(t=>['cpu','wall'].map(v=>median(t.map(r=>r[v]))).join('/')),
    ...table.slice(1).map(t=>t.filter((r,i)=>r.cpu<table[0][i].cpu).length));
}
