// Revisit the union of the two zero masks. A lit pixel can still be
// missing energy. Check both contributions at explicit witness positions.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {classify} from '../fold-flux-reference.mjs';
import {archive} from './stage.mjs';

const {header,rows}=JSON.parse(readFileSync(join(process.argv[2]??archive,'frames.json')));
const {width:w,height:h,schedule,probes}=header;
const stats=()=>({black:0,shadow:0,front:0,sideOnly:0,direct:0,unknown:0});
function add(r,p){
  r.black++;
  if(p.unknown)r.unknown++;
  else if(p.shadow)r.shadow++;
  else if(p.direct)r.direct++;
  else if(p.front.length)r.front++;
  else if(p.side.length)r.sideOnly++;
  else assert.fail('unclassified');
}
const totals=()=>({original:stats(),trial:stats(),newBlack:stats(),newLit:stats()});
const results=[],sum=totals(),samples=[];
for(const [i,t] of schedule.entries()){
  const a=rows.original[i],b=rows.trial[i],mask=new Uint8Array(w*h);
  assert.equal(a.ticks,t);assert.equal(b.ticks,t);assert.equal(a.seconds,b.seconds);
  for(const [bit,r] of [a,b].entries()){
    for(let j=0;j<r.spans.length;j+=2){
      for(let k=r.spans[j];k<r.spans[j+1];k++)mask[k]|=1<<bit;
    }
  }
  const counts=totals();
  for(let k=0;k<mask.length;k++)if(mask[k]){
    const p=classify(k%w,Math.floor(k/w),w,a.seconds);
    if(mask[k]&1)add(counts.original,p);
    if(mask[k]&2)add(counts.trial,p);
    if(mask[k]===1)add(counts.newLit,p);
    if(mask[k]===2)add(counts.newBlack,p);
  }
  for(const [j,[x,y]] of probes.entries()){
    const r=classify(x,y,w,a.seconds);
    if(r.direct||r.unknown)continue;
    const rgb=[0,1,2].map(c=>[...r.front,...r.side].reduce((s,p)=>s+p.rgb[c],0));
    const err=k=>Math.max(...rgb.map((v,c)=>Math.abs(v-k.rgb[j][c])));
    if(t===0||t===60||err(a)>.005||err(b)>.005)
      samples.push({t,x,y,front:r.front.length,side:r.side.length,rgb,original:a.rgb[j],trial:b.rgb[j],
        error:[err(a),err(b)]});
  }
  assert.equal(counts.original.black,a.black);
  assert.equal(counts.trial.black,b.black);
  for(const k in counts)for(const j in counts[k])sum[k][j]+=counts[k][j];
  results.push({t,...counts});
}
console.log(JSON.stringify({sum,results,samples}));
