// CPU predicate only. Inputs are copied into contiguous scalar ports
// before each complete tick. Both versions see the identical order.
import assert from 'node:assert/strict';
import {cpus,release} from 'node:os';
import {compile as reference} from '../../../../src/compile.mjs';
import {sha} from '../harness.mjs';
import {cases,check,measure} from '../../../oriented-contact-cases.mjs';
import {trial,candidate,project} from './cardinal-source.mjs';
import {readFileSync} from 'node:fs';
const reverse=process.argv.includes('--reverse');
const rounds=Number(process.env.REPEATS??40);
const out={utcStart:new Date(),project,platform:process.platform,arch:process.arch,
  cpu:cpus()[0].model,os:release(),node:process.version,
  source:['hold',project].map(p=>sha(readFileSync(p+'/lib/contact.wl'))),
  unit:'ms per batch',rounds,reverse,cases:[]};
const med=list=>{const s=list.slice().sort((a,b)=>a-b);return (s[list.length>>1]+s[(list.length-1)>>1])/2;};
const order=r=>(r%4===0||r%4===3)!==reverse?[1,0]:[0,1];
const duo=[];
for(const idx of order(0)){
  const p=trial([reference,candidate][idx]);
  const ports=['centerA','halfA','turnA','centerB','halfB','turnB'];
  const base=p.c.meta.state['main.centerA'].addr/4;
  ports.forEach((k,i)=>assert.equal(p.c.meta.state['main.'+k].addr/4,base+4*i));
  p.base=base;
  duo[idx]=p;
}
const samples=cases().map(r=>({...r,words:new Float32Array(r.data.flat())}));
const report=measure();
for(const s of samples){
  const q=duo.map(p=>p.run(s.data));
  assert.deepEqual(q[0],q[1]);
  assert.deepEqual(duo[0].state,duo[1].state);
  check(report,s,q[1]);
}
out.reference=report;
for(const [label,select] of [
  ['all',()=>true],
  ['unconstrained rotation',s=>s.name.startsWith('free ')],
  ['rotated face',s=>s.name.startsWith('rotated ')],
  ['oblique and perturbed',s=>s.name.includes('tilt')],
  ['decimal contact ±1 ULP',s=>s.name.startsWith('sink ')],
  ['rejected',s=>s.expected[0]!==0],
  ['separated',s=>s.expected[1]===0],
  ['touching',s=>s.expected[1]===3]
]){
  const rows=samples.filter(select).map(r=>r.words);
  assert.ok(rows.length>0,label);
  const run=(j,loops)=>{
    const p=duo[j],data=p.world.f32,tick=p.world.X.tick,start=performance.now();
    for(let c=0;c<loops;c++)for(const words of rows){data.set(words,p.base);tick();}
    return performance.now()-start;
  };
  for(const i of order(0))run(i,Math.ceil(4000/rows.length));
  const initial=Math.ceil(1000/rows.length);
  const pilot=[];
  for(const i of order(1))pilot[i]=run(i,initial);
  const loops=Math.max(1,Math.min(1e5,Math.ceil(6*initial/Math.max(...pilot))));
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
