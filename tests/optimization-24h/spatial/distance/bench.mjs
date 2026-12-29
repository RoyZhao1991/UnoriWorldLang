import assert from 'node:assert/strict';
import {cpus,release} from 'node:os';
import {groups} from './cases.mjs';
import {hashes,make} from './source.mjs';
import {sha} from '../harness.mjs';
const reverse=process.argv.includes('--reverse');
const rounds=Number(process.env.REPEATS??256);
const order=r=>(r%4===0||r%4===3)!==reverse?[1,0]:[0,1];
const out={utcStart:new Date(),hashes,platform:process.platform,arch:process.arch,cpu:cpus()[0].model,
  os:release(),node:process.version,unit:'ms per batch',rounds,reverse,cases:[]};
const med=list=>{const s=list.slice().sort((a,b)=>a-b);return (s[list.length>>1]+s[(list.length-1)>>1])/2;};
const duo=[];
for(const j of order(0))duo[j]=make(j);
const samples=Array.from(groups(384));
for(const item of samples){
  for(const app of duo)app.run(item.words);
  assert.deepEqual(duo[0].state,duo[1].state);
}
for(const [label,select] of [
  ['ordinary',s=>s.row],
  ['face',s=>s.row?.expected[1]===3],
  ['oblique',s=>s.row?.name.includes('tilt')],
  ['above',s=>s.label==='above'],
  ['below',s=>s.label==='below'],
  ['equal',s=>s.label==='equal'],
  ['offset',s=>s.label==='offset'],
  ['coincident',s=>s.label==='coincident'||s.label==='same rotation'],
  ['inside',s=>s.label==='inner overlap'||s.label==='small rotation gap'],
  ['boundary',s=>s.label.endsWith('ULP')||s.label==='close face'],
  ['distant axis',s=>s.label==='distant axis']
]){
  if(process.env.WL_TEST_VARIANT==='cardinal-broad'&&['coincident','inside','boundary','distant axis'].includes(label))continue;
  if(process.env.SELECT&&!new RegExp(process.env.SELECT).test(label))continue;
  const rows=samples.filter(select).map(r=>r.words);
  assert.ok(rows.length>0,label);
  const run=(j,loops)=>{
    const p=duo[j],data=p.w.f32,tick=p.w.X.tick,start=performance.now();
    for(let c=0;c<loops;c++)for(const words of rows){data.set(words,p.base);tick();}
    return performance.now()-start;
  };
  for(const j of order(0))run(j,Math.ceil(8000/rows.length));
  const initial=Math.ceil(1600/rows.length);
  const pilot=[];
  for(const j of order(1))pilot[j]=run(j,initial);
  const loops=Math.max(1,Math.min(1e5,Math.ceil(2*initial/Math.max(...pilot))));
  assert.deepEqual(duo[0].state,duo[1].state);
  const raw=[[],[]];
  for(let r=0;r<rounds;r++){
    for(const j of order(r))raw[j].push(run(j,loops));
    assert.deepEqual(duo[0].state,duo[1].state);
  }
  const ratios=raw[0].map((v,i)=>v/raw[1][i]);
  const count=loops*rows.length,ns=raw.map(a=>med(a)*1e6/count);
  const pairedMedian=med(ratios);
  const wins=ratios.filter(x=>x>1).length;
  out.cases.push({label,rows:rows.length,loops,count,pilot,ns,pairedMedian,wins,raw,state:sha(duo[0].state)});
  console.error(label,rows.length,ns.map(v=>v.toFixed(1)).join('/'),'median',pairedMedian.toFixed(3),wins+'/'+rounds);
}
console.log(JSON.stringify({...out,utcEnd:new Date()}));
