import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.env.WL_GLYPH_DIR;
const load=async dir=>(await import(pathToFileURL(join(root,dir,'runtime/ink-match.js')))).matchInk;
const ref=await load('base'),solve=await load('next');
let seed=335566;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
function cloud(n,text,u){
  const f=new Float32Array(4*n);
  for(let i=0;i<n;i++){
    const x=rand()**u;
    f[4*i]=x;f[4*i+1]=rand();f[4*i+2]=rand();f[4*i+3]=Math.floor(x*text.length);
  }
  return f;
}
const groups=[
  ['23','24'],['40','39'],['成长','增长'],['A10B','A11B'],['123123','321321'],['33','34'],
  ['X','C'],['法则','法则']
];
let checks=0,reused=0,rejected=0,orders=0;
for(const n of [511,1023,1024,2048,8191,8192,12288,65536])for(const [beforeText,afterText] of groups){
  if(n===65536&&beforeText!=='23')continue;
  const opts={beforeText,afterText,aspect:.3+rand()*2};
  const registered=cloud(n,beforeText,1),target=cloud(n,afterText,1.2);
  const proof={capture:true};
  assert.deepEqual(solve(registered,target,opts,proof),ref(registered,target,opts));
  if(!proof.sorted||!proof.stable){rejected++;continue;}
  reused++;
  const sent=[];
  for(const s of proof.sorted.groups)if(s)sent.push(s.x.buffer,s.y.buffer);
  assert.ok(sent.reduce((sum,b)=>sum+b.byteLength,0)<=4*n);
  // The target and the plan must denote the same typed array after transfer.
  const {points,sorted}=structuredClone({points:target,sorted:proof.sorted},{transfer:[target.buffer,...sent]});
  assert.equal(sorted.target,points);
  const start=cloud(n,beforeText,.81),current=registered.slice();
  for(const t of [0,.1,.43,.89,1]){
    const s=t*t*(3-2*t);
    for(let i=0;i<current.length;i+=4)for(let k=i;k<i+3;k++)
      current[k]=start[k]+s*(registered[k]-start[k]);
    assert.deepEqual(solve(current,points,opts,undefined,sorted),ref(current,points,opts));
    checks++;
  }
  // Old target, text or pass must never redirect a new assignment.
  const other=cloud(n,afterText,.71);
  assert.deepEqual(solve(current,other,opts,undefined,sorted),ref(current,other,opts));
  const changed={...opts,afterText:'42'};
  assert.deepEqual(solve(current,points,changed,undefined,sorted),ref(current,points,changed));
  const stale={...sorted,id:1000};
  assert.deepEqual(solve(current,points,opts,undefined,stale),ref(current,points,opts));
  const tapped=sorted.groups.map(v=>v&&({...v,get x(){orders++;return v.x;}}));
  assert.deepEqual(solve(current,points,opts,undefined,{...sorted,groups:tapped}),ref(current,points,opts));
}
assert.ok(orders>0&&rejected&&checks);
console.log({checks,reused,rejected,orders});
