// Replay authored simulation code with the frozen compiler and separate
// numerical oracle. DOM-only updates are covered by the browser gate.
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {writeFileSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {logs,source,evidence} from './records.mjs';
import {frozen} from './frozen.mjs';
import {reference,schedule,verifyState} from './oracle.mjs';
import {names} from '../../orbit-edit/common.mjs';

export const sha=x=>createHash('sha256').update(x).digest('hex');
export const digest=x=>sha(JSON.stringify(x));
export const fields={
  '01':['twist','peak','limit','alarm','alarms'],
  '03':['coating'],
  '04':['history','cursor','filled','elapsed'],
  '05':['parallel','b','torque']
};
export function drafts(data){
  const out=[];
  for(const {id,side,rows} of data){
    const first=rows.find(v=>v.stage==='first'),final=rows.at(-1);
    const same=digest(first.files)===digest(final.files);
    for(const row of same?[first]:[first,final])out.push({id,side,stage:row.stage,
      submitted:same||row.stage==='submit',files:source(row),sourceSHA256:digest(row.files)});
  }
  return out;
}

export function verifyExtra(id,state,values,r,side){
  const close=(x,y,tolerance)=>assert.ok(Math.abs(x-y)<=tolerance,x+' vs '+y);
  if(id==='01'){
    const [delta,peak,limit,alarm,count]=values;
    close(delta,r.delta,4e-6);close(peak,r.peak,4e-6);close(limit,r.threshold,2e-8);
    assert.equal(+alarm,+r.alarm);assert.equal(count,r.count);
  }
  if(id==='03')assert.equal(values[0],r.finish);
  if(id==='04'){
    let history;
    if(side==='world'){
      const [ring,cursor,filled,elapsed]=values;
      assert.equal(ring.length,16);
      assert.equal(cursor,Math.floor(r.running/6)%16);
      assert.equal(filled,r.history.length);assert.equal(elapsed,r.running%6);
      history=Array.from({length:filled},(_,i)=>ring[(cursor+16-filled+i)%16]);
    }else{
      history=values[0];assert.equal(values[1],r.running);
      assert.equal(history.length,r.history.length);
    }
    history.forEach((x,i)=>close(x,r.history[i],1.6e-5));
    close((1+state[6])/state[9],r.ratio,1.6e-5);
  }
  if(id==='05'){
    const [parallel,b,secondary]=values;
    assert.equal(+parallel,+!!r.b);assert.equal(b,r.b);
    close(secondary,r.secondary,1.5e-6);
    const [phase,,,,,,k,fifth,angle,slope]=state;
    const x=phase/Math.PI-2*Math.floor((phase/Math.PI+1)/2)+(angle-phase)/Math.PI;
    const load=phase/Math.PI-2*Math.floor((phase/Math.PI+1)/2);
    const n=fifth?5:3;
    close(x+k*x**n+secondary,(1+k+b)*load,6e-6);
    close(1+k*n*x**(n-1)+b,slope,1.5e-5);
  }
}

async function measure({id,side,files,...meta},{build,check,instantiate}){
  const result={id,side,...meta,steps:0,maxAngleError:0,maxSlopeError:0,maxResidual:0,maxIterations:0};
  const world=side==='world',ref=reference(id),keys=schedule(id);
  let step;
  if(world){
    const code=files['main.wl'];
    result.diagnostics=check(code);
    if(result.diagnostics.some(d=>d.severity==='error'||d.sev==='error'||d.code.startsWith('E')))return result;
    const c=build(code),p=instantiate(c);
    result.wasm=sha(c.wasm);result.wgsl=sha(c.wgsl);
    p.init();
    const field=n=>p.state('main.'+n);
    step=key=>{
      if(key&&Object.hasOwn(c.meta.keys,key)){p.key(key,1);p.key(key,0);}
      p.tick();
      const state=names.map(field),extra=(fields[id]??[]).map(field);
      const before=p.hash();
      for(const a of [0,0.5,0.9375]){
        p.view(a);
        p.drain();
        assert.equal(p.hash(),before,'view wrote simulation state');
      }
      return {state,extra};
    };
  }else{
    const load=n=>import('data:text/javascript;base64,'+Buffer.from(files[n+'.mjs']).toString('base64'));
    const {controls}=await load('controls'),tick=controls(),{drive,connect}=await load('drive');
    let drawn;
    const app=connect({draw:(control,coat)=>{drawn=[control.slice(),coat];}},drive);
    step=key=>{
      const pose=tick(key);
      app.draw(pose);
      assert.deepEqual(drawn[0],[app.motion[0],...pose.slice(1,4)]);
      if(id==='03')assert.equal(drawn[1],pose[8]);
      const state=[...pose.slice(0,8),...app.motion.slice(0,5)];
      const extra=id==='03'?[pose[8]]:id==='05'?[!!pose[8],pose[8],app.motion[5]]:null;
      return {state,extra};
    };
  }
  const hash=createHash('sha256');
  for(const [i,k] of keys.entries()){
    const r=ref(k);
    try{
      const {state,extra}=step(k);
      verifyState(state,r);
      if(extra)verifyExtra(id,state,extra,r,side);
      result.steps++;
      result.maxAngleError=Math.max(result.maxAngleError,Math.abs(state[8]-r.angle));
      result.maxSlopeError=Math.max(result.maxSlopeError,Math.abs(state[9]-r.slope));
      result.maxIterations=Math.max(result.maxIterations,state[12]);
      result.maxResidual=Math.max(result.maxResidual,Math.abs(state[10]));
      hash.update(JSON.stringify([state,extra])+'\n');
    }catch(e){
      result.failure={step:i+1,key:k,message:e.message};
      break;
    }
  }
  result.states=hash.digest('hex');
  return result;
}
export async function replay(data){
  return frozen(async engine=>{
    const results=[];
    for(const draft of drafts(data)){
      const r=await measure(draft,engine);
      results.push(r);
      console.log(r.id,r.side,r.stage,r.steps,r.failure??r.diagnostics?.[0]??'');
    }
    return results;
  });
}
if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,dir]=process.argv.slice(2);
  const results=await replay(logs({preview:mode==='--preview'?dir:undefined}));
  const file=join(evidence,'simulation.json');
  if(mode==='--record')writeFileSync(file,JSON.stringify(results,null,2)+'\n',{flag:'wx'});
  else if(mode!=='--preview')assert.deepEqual(JSON.parse(JSON.stringify(results)),JSON.parse(readFileSync(file)));
}
