import assert from 'node:assert/strict';
import {build,same,bus,sha,example} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/harness.mjs';
import {line,drifting,tilted} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/cases.mjs';
import {schedule} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/oracle.mjs';
import {checkDynamic,checkTilt,checkRail,checkDrift,weakLine,invalid,invalidation} from '../cohort-portable-proof/main-roles/tests/optimization-24h/spatial/audit.mjs';
import {compile as compiler} from './candidate/src/compile.mjs';
import {validate} from '../cohort-portable-proof/main-roles/verify/index.mjs';
const emit=x=>console.log(JSON.stringify(x));
const key=p=>p.c.report.solutionCache?.find(r=>r.stage==='factor');
function pair(program,expected=false,opts={}){
 const duo=[build(program,opts),build(program,{...opts,compiler})];
 const [old,next]=duo;
 const meta=next.info.plan?.forest;
 if(expected)assert.ok(meta&&key(next)?.guarded);
 else{
  assert.equal(meta,undefined);
  assert.equal(old.info.standardSha,next.info.standardSha);
 }
 for(const f of ['srcSha','candidates','relationWords','keyWords','scratchWords','stateBytes','memory'])assert.deepEqual(old.info[f],next.info[f],f);
 return duo;
}
function summary(duo,label){
 const [old,next]=duo;
 const inp=p=>p.c.prog.fns.find(x=>x.name===key(p)?.entry)?.params.map(q=>q.name);
 assert.deepEqual(inp(old),inp(next));
 const take=p=>({standardSha:p.info.standardSha,bytes:p.info.standardBytes,ir:p.c.report.ir});
 return {label,old:take(old),next:take(next),srcSha:old.info.srcSha,plan:next.info.plan,memory:old.info.memory,stateBytes:old.info.stateBytes,words:old.info.scratchWords,stateSha:sha(old.state)};
}
const mode=process.argv[2];
if(mode==='normal'){
 const add=(text,code)=>({text:text.replace('  inject b0=supply','  inject b0=supply\n  '+code)});
 for(const [label,program] of [
   ['small',{text:line(2)}],['below-plan',{text:line(5)}],['author-off',{text:line(6,{attribute:'@factor_reuse(off) '})}],
   ['nonstored',add(line(6),'node spare\n  link wire(spare,b0)=1.0')],
   ['extra-boundary',add(line(6),'fixed pin=0.0\n  link extra(pin,b0)=supply')]
 ]){
  const duo=pair(program);
  const counts={};
  for(let t=0;t<180;t++){
   const x=schedule(t);
   for(const p of duo)p.step(x);
   same(duo);const code=duo[0].status();counts[code]=1+(counts[code]??0);
  }
  emit({...summary(duo,label),counts});
 }
 const rail=pair(bus());
 emit({...summary(rail,'common-rail'),oracle:checkRail(rail)});
 for(const name of ['afterheat-active','charge-relay']){
  const duo=pair(example(name));
  for(const spin of name==='afterheat-active'?[false,true]:[false]){
   for(const app of duo){app.state.set(app.initial);if(name==='afterheat-active')app.write({spin});}
   const status={};
   for(let t=0;t<5000;t++){
    for(const p of duo)p.w.X.tick();
    same(duo);
    const value=duo[0].status();
    status[value]=1+(status[value]??0);
   }
   emit({...summary(duo,name),spin,status});
  }
 }
}
if(mode==='core'){
 for(const [n,heat] of [[6,false],[6,true],[8,false],[8,true],[10,false],[10,true]]){
  const duo=pair({text:line(n,{heat})},true);
  const oracle=checkDynamic(duo,n,heat,800);
  emit({...summary(duo,(heat?'heat':'electric')+n),oracle});
 }
}
if(mode==='unusual'){
 for(const heat of [false,true]){
  const trio=pair({text:line(6,{heat})},true,{portable:true,verify:validate});
  assert.ok(trio.every(p=>p.c.proof.ok));
  const oracle=checkDynamic(trio,6,heat,320);
  emit({...summary(trio,'verified-'+heat),oracle,proof:true});
  const duo=pair({text:line(6,{heat,attribute:'@factor_reuse(auto) '})},true,{opt:false});
  for(const p of duo)p.state.set(trio[0].state);
  for(let t=320;t<500;t++){
   for(const p of [...trio,...duo]){p.step(schedule(t));if(p!==trio[0])same([trio[0],p]);}
  }
  emit({...summary(duo,'opt-off-'+heat),restore:180});
  const fails=pair({text:weakLine(6,heat)},true);
  const readings=invalid(fails,heat);
  emit({...summary(fails,'faults-'+heat),readings});
 }
 const change=pair({text:line(6)},true);
 const history=invalidation(change);
 assert.ok(history.every(r=>r.relationCalls[0]===r.relationCalls[1]));
 emit({...summary(change,'dependencies'),history});
 const drift=pair({text:drifting(7)},true),check=checkDrift(drift,7);
 emit({...summary(drift,'drift'),check});
 const angle=pair({text:tilted(6)},true),rotation=checkTilt(angle,6);
 emit({...summary(angle,'tilted'),rotation});
}
