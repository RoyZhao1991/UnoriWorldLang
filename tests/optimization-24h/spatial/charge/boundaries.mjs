import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {line} from '../cases.mjs';
import {schedule} from '../oracle.mjs';
export function boundaries({old,next,instantiate,ports,root}){
const app=(compile,file,opt=true,text=null)=>{
 const path=resolve(root,file);
 const c=compile(path,{opt,readFile:p=>p===path&&text?text:readFileSync(p,'utf8')});
 const w=instantiate(c);w.init();
 const api=ports(w).api;
 const state=Buffer.from(w.X.memory.buffer).subarray(...c.meta.stateRange);
 return {c,state,w,step(p){api.write(p);w.tick();return api.read();}};
};
const record={utc:new Date(),boundary:[]};
function pair(label,file,opt,text){
 const a=app(old,file,opt,text),b=app(next,file,opt,text);
 const r={label,opt,steps:0,codes:{},codeBytes:[a,b].map(p=>p.c.report.codeBytes)};
 record.boundary.push(r);
 return (input,expected)=>{
   const q=a.step(input),s=b.step(input);
   assert.deepEqual(q,s,label+' outputs '+r.steps);
   assert.deepEqual(a.state,b.state,label+' semantic state '+r.steps);
   const code=q.status??q.code;
   if(expected!==undefined)assert.equal(code,expected,label+' '+r.steps);
   r.steps++;r.codes[code]=(r.codes[code]??0)+1;
   return q;
 };
}
for(const opt of [true,false]){
 const step=pair('island','tests/retain-circuit/island.wl',opt);
 step({amps:153e-9},0);const saved=step({amps:1e-8},0);
 for(let k=0;k<4096;k++)assert.deepEqual(step({amps:0},0),{...saved,err:0});
 const reject=step({amps:2**-149},4);
 assert.equal(reject.tail,saved.tail);
 assert.ok(reject.err>0);
 assert.deepEqual(step({amps:0},0),{...saved,err:0});
 const ct=pair('floating','tests/spatial-author/plate.wl',opt);
 ct({film:0,mainWatts:6},11);
 ct({film:0,mainWatts:0,railWatts:0},11);
 ct({film:1},0);
 const exp=pair('high bias','tests/retain-circuit/main.wl',opt);
 const high=2**24;
 exp({gap:1.5,delta:2**-17,farads:[1,1,1],shunts:[0,0,0],initial:[high,high,-high],replace:true,amps:1},0);
 for(let k=0;k<1023;k++)exp({replace:false},0);
 exp({delta:0,replace:true},14);
 exp({delta:2**-17,replace:false},0);
}
for(const heat of [false,true]){
 const step=pair('dynamic '+(heat?'heat':'electric'),'mem/main.wl',true,line(6,{heat}));
 for(let t=0;t<800;t++)step(schedule(t),0);
 const weak=pair('weak links '+heat,'mem/main.wl',true,line(6,{heat}).replace('  inject b0=supply','  inject b0=supply\n  rule (b0,b3)=r.replace(1e-30)'));
 weak({},0);weak({contact:heat?1e30:1e-30},3);weak({source:1.75},3);
 weak({contact:heat?.25:2},0);weak({gap:-.125},8);weak({gap:0,mode:4},12);weak({mode:0},0);
}
return record;
}
