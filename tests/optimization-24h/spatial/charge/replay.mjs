import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {f,S,tau,check,byMode,oldStep,lattice} from './equations.mjs';
export function replay({old,next,instantiate,ports,root}){
const entry=resolve(root,'examples/charge-relay/main.wl');
const digest=data=>createHash('sha256').update(data).digest('hex');
const programs=[old(entry),next(entry)];
function start(c){
  const w=instantiate(c); w.init();
  const {api}=ports(w);
  const state=Buffer.from(w.X.memory.buffer).subarray(...c.meta.stateRange);
  const at=k=>c.meta.state['main.'+k].addr>>2;
  const vector=k=>['left','gate','right'].map(node=>w.f32[at('$retain$relay$'+k+'$'+node)]);
  const cache=c.report.solutionCache[0];
  const residual=()=>w.f32[(cache.base>>2)+cache.inputs+2];
  const status=()=>w.i32[at('status')];
  const ticks=()=>w.i32[at('ticks')];
  return {state,ticks,status,residual,hi:()=>vector('hi'),lo:()=>vector('lo'),tick:()=>w.X.tick(),api};
}
function modal(t){
  const d=3*(60/62)**179;
  if(t<180){const k=3*(60/62)**t;return [3+k,3-k,0];}
  const a=(3+d)/2*(60/61)**(t-179),b=(-3+3*d)/6*(60/63)**(t-179);
  return [2+a+b,2-2*b,2-a+b];
}
function fixed(){
  const original=start(programs[0]),updated=start(programs[1]),replay=start(programs[0]);
  const count=12000,witnesses=[];
  let maxUlp=0,prefix=0,unchanged=0,rejections=0,repairs=[],maxAbsolute=0,oldFault=null,updatedFault=null;
  for(let k=1;k<=count;k++){
    const x=updated.lo(),previous=updated.hi();
    replay.state.set(updated.state);
    original.tick();replay.tick();updated.tick();
    if(!original.status()){
      assert.deepEqual(original.state,updated.state);
      prefix++;
    }else if(!oldFault)oldFault=k;
    if(!replay.status()){
      assert.deepEqual(replay.state,updated.state);
      unchanged++;
    }else{
      assert.equal(replay.status(),4);
      const model=check(x,oldStep(x));
      assert.equal(model.max,replay.residual());
      if(updated.status()){
        assert.deepEqual(replay.state,updated.state);
        assert.deepEqual(updated.lo(),x);assert.deepEqual(updated.hi(),previous);
        if(!updatedFault)updatedFault=k;
        rejections++;
      }else{
        const repaired=check(x,updated.lo());
        assert.ok(repaired.ok);assert.equal(repaired.max,updated.residual());
        const reference=byMode(x);
        maxUlp=Math.max(maxUlp,...updated.lo().map((v,i)=>Math.abs(v-reference[i])*2**49));
        repairs.push(k);
      }
      if(k===oldFault||k===updatedFault)witnesses.push({
        step:k,high:previous,low:x,legacy:model,grid:lattice(x),
        correction:{status:updated.status(),carry:updated.lo(),residual:updated.residual()}
      });
    }
    const ideal=modal(updated.ticks());
    const out=updated.hi(),lo=updated.lo();
    maxAbsolute=Math.max(maxAbsolute,...out.map((v,i)=>Math.abs(v+lo[i]-ideal[i])));
  }
  assert.ok(maxUlp<=.5);
  const stopped={old:original.ticks(),candidate:updated.ticks()};
  const hashes=[original,updated].map(v=>digest(v.state));
  assert.equal(prefix,1565);assert.equal(oldFault,1566);
  assert.equal(updatedFault,1628);assert.equal(stopped.candidate,1627);
  assert.equal(unchanged+repairs.length+rejections,count);
  assert.equal(witnesses[1].grid.feasible,0);
  assert.ok(witnesses[0].grid.nearCheck.ok);
  const resume=[];
  for(const app of [original,updated]){
    const hold=Buffer.from(app.state),before=app.ticks(),trials=[];
    for(let offset=1;offset<=100;offset++){
      app.state.set(hold);app.api.write({offset});app.tick();
      if(app.status()===0)trials.push(offset);
      else assert.equal(app.ticks(),before);
    }
    resume.push({before,progressOffsets:trials});
  }
  assert.ok(resume[1].progressOffsets.includes(2));
  return {count,maxUlp,prefix,stopped,oldFault,updatedFault,unchanged,rejections,repairs,maxAbsolute,witnesses,hashes,resume};
}
function alternate(){
 const a=start(programs[0]),b=start(programs[1]),count=12000;
 let accepted=0,firstFailure=null;
 a.api.write({offset:99});b.api.write({offset:99});
 for(let t=1;t<=count;t++){
   a.tick();b.tick();
   if(!a.status())assert.deepEqual(a.state,b.state);
   if(!b.status())accepted++;else firstFailure??=t;
 }
 assert.equal(accepted,count);
 assert.deepEqual(a.state,b.state);
 return {count,accepted,firstFailure,old:a.ticks(),candidate:b.ticks(),state:[a,b].map(v=>digest(v.state))};
}
return {sourceSha:digest(readFileSync(entry)),node:process.version,utc:new Date(),S,tau,
 bytes:programs.map(p=>p.report.codeBytes),fixed:fixed(),alternate:alternate()};
}
