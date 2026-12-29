import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {root} from './tools.mjs';
const path=name=>join(root,'next/runtime/ink-'+name+'.js');
const {matchInk}=await import(pathToFileURL(path('match')));
let calls=0,checks=0;
const tracked=(...a)=>{calls++;return matchInk(...a);};
const source=readFileSync(path('motion'),'utf8').replace(/^export /gm,'');
const make=Function('matchInk',source+';return inkMotion;');
const opt=make(tracked),reference=make(matchInk);
let seed=1010;
const random=()=>(seed=(1664525*seed+1013904223)>>>0)/2**32;
const cloud=count=>({status:1,profile:Float32Array.from({length:count*4},random),
  points:Float32Array.from({length:count*4},(_,i)=>(i%4===3?i%3:random()))});
for(const count of [1,17,111,1024,8192,12288]){
  const a=cloud(count),b=cloud(count),c=cloud(count);
  const sample=fn=>{
    const points=new Float32Array(count*4),profile=new Float32Array(count*4);
    const motion=fn(points,1,()=>{},profile);
    return {points,profile,motion};
  };
  for(const failure of ['none','interrupt','beforeText','afterText','aspect','x','tag','offset','length','reset']){
    const x=sample(opt),y=sample(reference);
    const verify=()=>{
      assert.deepEqual(x.points,y.points);assert.deepEqual(x.profile,y.profile);
      assert.deepEqual(x.motion.info(),y.motion.info());checks++;
    };
    for(const {motion} of [x,y]){
      motion.retarget(a,0,'100',1.2);
      motion.retarget(b,1,'101',1.2);
    }
    verify();
    const before=x.motion.endpoint();
    const args={beforeText:'101',afterText:'102',aspect:1.2};
    const plan={before,...args,map:matchInk(before,c.points,args)};
    if(failure==='reset')for(const {motion} of [x,y])motion.reset();
    if(failure==='beforeText'||failure==='afterText')plan[failure]='001';
    if(failure==='aspect')plan.aspect++;
    if(failure==='x')plan.before[0]+=.5;
    if(failure==='tag')plan.before[3]+=1;
    if(failure==='offset')plan.before[plan.before.length-2]+=.5;
    if(failure==='length')plan.map=plan.map.subarray(1);
    const now=failure==='interrupt'?1.5:2;
    calls=0;
    x.motion.retarget({...c,plan},now,'102',1.2);
    y.motion.retarget(c,now,'102',1.2);
    assert.equal(calls,Number(!['none','reset'].includes(failure)),failure);
    verify();
    for(const t of [now+.1,now+.5,now+1]){
      x.motion.advance(t);y.motion.advance(t);verify();
    }
  }
}
console.log({checks});
