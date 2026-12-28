// --cpu checks fresh Wasm. --measure [new-file] captures WebGPU records.
// --audit [file] verifies every saved record against a new Wasm execution.
// No timing or graphics workload enters this numerical comparison.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {instantiate} from '../../wl.mjs';
import {ports} from '../../runtime/ports.js';
import {ROOT,rng} from '../util.mjs';
import {openPages,digest} from '../scatter-beam.mjs';

const [mode='--cpu',path]=process.argv.slice(2);
assert.ok(['--cpu','--measure','--audit'].includes(mode));
const savedFile=path??join(ROOT,'evidence/equation/roots.json');
const {abs,max,fround:f}=Math;
const OK=0,REPEATED=1,ALL=2,UNRESOLVED=3;
const cases=[];
function add(kind,c,roots,status=OK,count=roots?.length){
  cases.push({kind,c:c.map(f),roots,status,count});
}
// Include changes of leading sign and power-of-two unit scale.
for(let a=-10;a<=10;a++)for(let b=a;b<=10;b++)for(let d=b;d<=10;d++){
  const roots=[...new Set([a,b,d])];
  const s=(cases.length%2?-1:1)*2**([-80,0,80][cases.length%3]);
  add('integer',[-a*b*d,a*b+b*d+d*a,-a-b-d,1].map(x=>x*s),roots,roots.length<3?REPEATED:OK);
}
assert.equal(cases.length,1771);
for(let i=-16;i<=16;i++)for(const b of [-3,0,3])for(const v of [.5,1,2]){
  const r=i/2,k=b*b+v*v;
  add('conjugate',[-r*k,k+2*r*b,-2*b-r,1],[r]);
}
// These f32 coefficients are exact integer multiples of 2^-54.
// Count roots with the classical integer discriminant, independently
// of the WL stationary points, branch solver and uncertainty thresholds.
const roll=rng(38122);
for(let i=0;i<4200;i++){
  const p=Array.from({length:4},()=>f((roll()-.5)*2**(Math.floor(roll()*45)-22)));
  const [d,c,b,a]=p.map(x=>BigInt(x*2**54));
  const disc=18n*a*b*c*d-4n*b**3n*d+b*b*c*c-4n*a*c**3n-27n*a*a*d*d;
  assert.ok(a!==0n&&disc!==0n);
  add('mixed',p,null,OK,disc>0n?3:1);
}
for(const n of [-120,-90,-60,-30,-12,-3,0,3,12,30,60,90,120]){
  add('powers',[-(2**n),0,0,1],[2**(n/3)]);
  add('powers',[1,0,0,2**n],[-(2**(-n/3))]);
}
for(const x of [-2,2])add('powers',[-x,0,0,1],[Math.cbrt(x)]);
for(const t of [0,2**-40,2**-24,.125,.25,.5,.75,.875,.9375,1-2**-10,1-2**-8,1]){
  const angle=Math.acos(1-2*t)/3;
  const roots=t===0?[0,1.5]:t===1?[-.5,1]:[1,-1,0].map(k=>.5+Math.cos(angle+2*k*Math.PI/3));
  add('stationary',[-t,0,3,-2],roots,roots.length===3?OK:REPEATED);
}
add('multiple',[2,-11,12,9],[-2,1/3],REPEATED);
add('multiple',[-1000000,30000,-300,1],[100],REPEATED);
add('multiple',[-4.5,8.25,-5,1],[1.5,2],REPEATED);
add('multiple',[.5,-1.75,1,1],[-2,.5],REPEATED);
for(const [a,b,c,roots,code=OK] of [
  [0,0,0,[],ALL],[1,0,0,[]],[-1,0,0,[]],
  [0,1,0,[0]],[5,2,0,[-2.5]],[2**-90,-1,0,[2**-90]],[2**90,-1,0,[2**90]],
  [0,0,1,[0],REPEATED],[0,-2,1,[0,2]],[1,1e10,1,[-1e10,-1e-10]],
  [1,-2,1,[1],REPEATED],[1-2**-24,-2,1,[1-2**-12,1+2**-12]],
  [1+2**-23,-2,1,[]],[1,0,1,[]],[-2,0,1,[-Math.SQRT2,Math.SQRT2]],
  [-1,0,1,[-1,1]],[6,-5,1,[2,3]],[-6,5,-1,[2,3]],[-1,1,2,[-1,.5]],[1,-4,4,[.5],REPEATED]
])add('reduced',[a,b,c,0],roots,code);
// The first pair straddles a double root. The latter pair exercises
// a subnormal leading coefficient and an unrepresentable unit change.
for(const c of [[2+2**-22,-3,0,1],[2-2**-22,-3,0,1],[1,0,0,2**-149],[2**-126,0,0,2**127]])
  add('uncertain',c,[],UNRESOLVED);
assert.equal(cases.length,6336);

const words=4*cases.length;
const input=new Float32Array(cases.flatMap(r=>r.c));
const file=join(ROOT,'tests/equation/roots.wl');
const c=compile(file,{portable:true,verify:validate});
assert.ok(c.proof.ok);
assert.deepEqual(c.diags.json(),[]);
const plan=c.report.equations.find(e=>e.name==='poly');
assert.equal(plan.polynomialDegree,3);
assert.deepEqual(c.meta.compute.jobs.map(j=>[j.name,j.rate,j.target]),[['enumerateAll','tick','records']]);
const page=webPage(c),p=instantiate(c);
p.init();
const api=ports(p).api,cpu=new Float32Array(words);
for(const [i,{c:coefficients}] of cases.entries()){
  api.write({coefficients});p.tick();
  cpu.set(api.read().result,4*i);
}
const record=(data,i)=>Array.from(data.subarray(4*i,4*i+4));
function inspect(data){
  assert.equal(data.length,words);
  const families={},samples=[];
  let roots=0,failures=0;
  for(const [i,q] of cases.entries()){
    const a=record(data,i),tag=a[3],count=tag&3,status=tag>>2;
    const family=families[q.kind]??={n:0,roots:0,statuses:[0,0,0,0],maxResidual:0,maxRelative:0,failures:0};
    family.n++;
    let issue;
    if(!a.every(Number.isFinite)||tag<0||tag>15||tag!==Math.trunc(tag))issue='invalid record';
    else{
      family.statuses[status]++;
      roots+=count;family.roots+=count;
      if(status!==q.status||count!==q.count)issue='count or status';
      for(let j=0;j<count;j++){
        const x=a[j];
        if(j&&x<=a[j-1])issue??='branch order';
        const terms=[q.c[0],q.c[1]*x,q.c[2]*x*x,q.c[3]*x*x*x];
        const scale=terms.reduce((s,v)=>s+abs(v),0);
        const residual=scale?abs(terms.reduce((s,v)=>s+v,0))/scale:0;
        family.maxResidual=max(family.maxResidual,residual);
        if(residual>6e-7)issue??='backward error';
        if(q.roots&&j<q.roots.length){
          const r=q.roots[j],relative=r===0?abs(x):abs(x/r-1);
          family.maxRelative=max(family.maxRelative,relative);
          if(relative>2e-6)issue??='known root';
        }
      }
      if(a.slice(count,3).some(v=>v!==0))issue??='nonempty padding';
    }
    if(issue){
      failures++;family.failures++;
      if(samples.length<12)samples.push({i,issue,...q,actual:a});
    }
  }
  return {digest:digest(data),roots,failures,families,samples};
}
const head={source:digest(readFileSync(file)),wasm:digest(c.wasm),page:digest(page),plan,
  inputs:digest(input),n:cases.length,cpu:inspect(cpu)};
console.log('Wasm',JSON.stringify(head.cpu));
assert.equal(head.cpu.failures,0,'Wasm reference checks failed');
function compare(data,adapter){
  assert.ok(adapter&&!adapter.fallback);
  const gpu=inspect(data);
  const a=new Uint32Array(cpu.buffer,cpu.byteOffset,words),b=new Uint32Array(data.buffer,data.byteOffset,words);
  const rank=v=>v>>>31?0x80000000-(v&0x7fffffff):0x80000000+v;
  // Compare root positions only where the two solvers returned the same
  // tag. In particular, an UNRESOLVED row contains padding, not zero roots.
  const diff={changedWords:0,changedNumbers:0,changedRows:0,changedTags:0,
    comparedRoots:0,changedRoots:0,maxAbs:0,maxRelative:0,maxUlp:0,
    worst:null,examples:[],tagExamples:[]};
  for(let i=0;i<cases.length;i++){
    let changed=false;
    const tag=cpu[4*i+3];
    const sameTag=tag===data[4*i+3];
    if(sameTag)diff.comparedRoots+=tag&3;
    else{
      diff.changedTags++;
      if(diff.tagExamples.length<5)diff.tagExamples.push({i,c:cases[i].c,wasm:record(cpu,i),wgsl:record(data,i)});
    }
    for(let j=4*i;j<4*i+4;j++){
      if(a[j]!==b[j])diff.changedWords++;
      if(cpu[j]===data[j])continue;
      diff.changedNumbers++;
      changed=true;
      if(!sameTag||j%4>=(tag&3))continue;
      diff.changedRoots++;
      const delta=abs(cpu[j]-data[j]),relative=cpu[j]?delta/abs(cpu[j]):delta;
      diff.maxAbs=max(diff.maxAbs,delta);
      diff.maxUlp=max(diff.maxUlp,abs(rank(a[j])-rank(b[j])));
      if(relative>diff.maxRelative){
        diff.maxRelative=relative;
        diff.worst={i,c:cases[i].c,wasm:record(cpu,i),wgsl:record(data,i)};
      }
    }
    if(changed){
      diff.changedRows++;
      if(sameTag&&diff.examples.length<5)diff.examples.push({i,c:cases[i].c,wasm:record(cpu,i),wgsl:record(data,i)});
    }
  }
  diff.matchesReference=gpu.failures===0;
  diff.bitIdentical=diff.changedWords===0;
  console.log('WebGPU',JSON.stringify({adapter,gpu,diff}));
  return {gpu,diff};
}
if(mode==='--measure'){
  const dispatch=async encoded=>{
    const bytes=Uint8Array.fromBase64(encoded),g=wl.world.compute;
    g.write('requests',new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4));
    if(await wl.step(1))throw Error('root enumeration failed');
    const result=await g.read('records');
    return new Uint8Array(result.buffer,result.byteOffset,result.byteLength).toBase64();
  };
  await openPages(320,{equation:page},async open=>open('equation',async browser=>{
    const encoded=Buffer.from(input.buffer).toString('base64');
    const raw=await browser.ev('('+dispatch+')('+JSON.stringify(encoded)+')',60000);
    const adapter=await browser.ev('wl.world.metrics().adapter');
    const bytes=Uint8Array.from(Buffer.from(raw,'base64'));
    const report=compare(new Float32Array(bytes.buffer),adapter);
    if(path)writeFileSync(path,JSON.stringify({head,adapter,...report,
      records:gzipSync(bytes).toString('base64')},null,2)+'\n',{flag:'wx'});
  }));
}else if(mode==='--audit'){
  const saved=JSON.parse(readFileSync(savedFile));
  assert.deepEqual(saved.head,head);
  const bytes=gunzipSync(Buffer.from(saved.records,'base64'),{maxOutputLength:words*4});
  assert.equal(bytes.length,words*4);
  const report=compare(new Float32Array(bytes.buffer,bytes.byteOffset,words),saved.adapter);
  assert.deepEqual(report,{gpu:saved.gpu,diff:saved.diff});
}
