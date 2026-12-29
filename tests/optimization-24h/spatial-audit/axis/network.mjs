import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {ROOT} from './base/tests/util.mjs';
import {sha,example,same} from './base/tests/optimization-24h/spatial/harness.mjs';
import {line,drifting} from './base/tests/optimization-24h/spatial/cases.mjs';
import {checkDrift,checkDynamic,weakLine,invalid} from './base/tests/optimization-24h/spatial/audit.mjs';
import {execution,module,texts} from './laws.mjs';
export function fixture(s){
 const file=resolve(ROOT,'tests/'+s);
 return {file,text:readFileSync(file,'utf8')};
}
export function drift(axis,n=8){
 const pick=['p','p.zxy','p.yzx'][axis];
 return {text:drifting(n).replace('lo:p,hi:p+','lo:'+pick+',hi:'+pick+'+')};
}
function physical({lift,slide,ceramic,isolate}){
 const A=.05*.05;
 const area=lift?0:.05*Math.max(0,Math.min(.05,.054-slide*.001));
 const S=(x,y,z)=>2*(x*y+y*z+z*x);
 const G=(S(.05,.012,.05)-A-area)*18;
 const L=(S(.076,.016,.068)-A)*18;
 const R=(S(.058,.028,.05)-area)*18;
 const low=A/(.006/4+.008/.42+.0002);
 const inferred=area/(.006/4+.014/(ceramic?.24:205)+.0002);
 const high=isolate?0:inferred;
 const v=18/(G+low*L/(low+L)+high*R/(high+R));
 return {hot:v+24,top:24+v*high/(high+R),bottom:24+v*low/(low+L),area:area*1e4,
  watts:v*high*R/(high+R),inferredGain:inferred,effectiveGain:high};
}
function run(){
 const summary=[];
 function compare(label,p,fn,unchanged=false){
  const duo=['old','nested'].map(k=>execution(p,k));
  const [a,b]=duo;
  if(unchanged)assert.equal(a.info.standardSha,b.info.standardSha);
  for(const field of ['memory','candidates','stateBytes','srcSha','keyWords','relationWords'])
   assert.equal(a.info[field],b.info[field]);
  assert.deepEqual(a.c.report.networks,b.c.report.networks);
  const result=fn(duo);
  same(duo);
  const collect=q=>({bytes:q.info.standardBytes,hash:q.info.standardSha,shader:sha(q.c.wgsl),ir:q.c.report.ir});
  summary.push({label,result,old:collect(a),next:collect(b),state:sha(a.state),source:a.info.srcSha,candidates:a.info.candidates});
  console.log(JSON.stringify(summary.at(-1)));
 }
 for(let i=0;i<3;i++)compare('axis-'+i,drift(i),duo=>checkDrift(duo,8));
 compare('override',{text:line(6)},duo=>checkDynamic(duo,6,false,800));
 compare('failure',{text:weakLine(6,false)},duo=>invalid(duo,false));
 compare('heat-contact',example('heat-contact'),duo=>{
  const errors={};let steps=0;
  for(const lift of [0,1,15,30])for(const ceramic of [false,true])for(const isolate of [false,true])for(let slide=0;slide<46;slide++){
   const x={lift,slide,ceramic,isolate};
   const q=duo[0].step(x);duo[1].step(x);same(duo);steps++;
   assert.equal(q.status,0);
   for(const [name,value] of Object.entries(physical(x)))errors[name]=Math.max(errors[name]??0,Math.abs(value-q[name]));
  }
  assert.ok(Object.values(errors).every(x=>x<.0002),JSON.stringify(errors));
  return {steps,errors};
 });
 compare('wiper',fixture('spatial-library/wiper.wl'),duo=>{
  for(let t=0;t<1024;t++){
   const x={position:(t%64-8)/8,gap:t%5?.0:.25};
   const q=duo[0].step(x);duo[1].step(x);same(duo);
   assert.equal(q.code,0);
   const A=x.gap?0:2*Math.max(0,Math.min(2,x.position+2)-Math.max(0,x.position));
   const B=x.gap?0:2*Math.max(0,Math.min(5,x.position+2)-Math.max(3,x.position));
   assert.equal(q.areas[0],A);assert.equal(q.areas[1],B);
  }
  return {steps:1024};
 });
 for(const name of ['charge-relay','afterheat-active']){
  compare(name,example(name),duo=>{
   const status={};let first;
   for(let t=0;t<2048;t++){
    for(const app of duo)app.w.X.tick();
    same(duo);
    const code=duo[0].status();
    status[code]=(status[code]??0)+1;if(code&&!first)first=t+1;
   }
   return {steps:2048,status,first};
  },name==='afterheat-active');
 }
 const shader=[];
 for(const name of ['old','nested','reuse','selective']){
  const c=module(fixture('spatial-gpu.wl'),name);
  assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
  const jobs=c.meta.compute.jobs.map(({code,name})=>({name,hash:sha(code),bytes:Buffer.byteLength(code)}));
  shader.push({name,render:sha(c.wgsl),jobs,hash:sha(JSON.stringify(jobs)),wasm:c.wasm.length});
 }
 assert.notEqual(shader[0].hash,shader[1].hash);
 console.log(JSON.stringify({shader,note:'generated, not executed',utc:new Date()}));
}
if(process.argv[1]?.endsWith('/network.mjs'))run();
