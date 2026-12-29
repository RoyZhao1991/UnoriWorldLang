import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const root=process.env.WL_GLYPH_DIR;
const read=(version,name)=>readFileSync(join(root,version,'runtime/ink-'+name+'.js'),'utf8').replace(/^export /gm,'');
const load=(id)=>Function(read(id,'match')+';return matchInk;')();
const original=load('base'),next=load('next');
let seed=99,stable=0,rejected=0,orders=0;
const random=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32;
const shuffled=n=>{
  const a=Uint32Array.from({length:n},(_,i)=>i);
  for(let j=n-1;j>0;j--){
    const k=Math.floor(random()*(j+1));[a[j],a[k]]=[a[k],a[j]];
  }
  return a;
};
const reorder=(a,order)=>{
  const b=new Float32Array(a.length);
  for(let i=0;i<order.length;i++)for(let j=0;j<4;j++)b[4*i+j]=a[4*order[i]+j];
  return b;
};
for(let test=0;test<600;test++){
  const n=test<5?[8192,12288,2047,1024,17][test]:2+Math.floor(110*random());
  const cloud=()=>{
    const a=new Float32Array(n*4);
    for(let i=0;i<a.length;i+=4){
      const d=test%5===2?5:test%5===3?2:1e7;
      a[i]=Math.floor(random()*d)/d;
      a[i+1]=Math.floor(random()*d)/d;
      a[i+2]=random();a[i+3]=Math.floor(random()*4);
    }
    return a;
  };
  const source=cloud(),target=test%17===0?reorder(source,shuffled(n)):cloud();
  const [beforeText,afterText]=[['ABC','BAC'],['形形态','态形形'],['8823','8238'],['3','4'],['x2','x2']][test%5];
  const opts={beforeText,afterText,aspect:[.4,1,2.7,100,1000][test%5]},proof={};
  const map=next(source,target,opts,proof);
  assert.deepEqual(map,original(source,target,opts));
  if(!proof.stable){rejected++;continue;}
  stable++;
  for(let k=0;k<3;k++){
    const order=shuffled(n),live=reorder(source,order);
    const projected=Uint32Array.from(order,r=>map[r]);
    assert.deepEqual(projected,original(live,target,opts),'permutation '+test);
    orders++;
  }
}
assert.ok(stable>0&&rejected>0);
console.log({stable,rejected,orders});
let calls=0;
const tracked=(...args)=>{calls++;return next(...args);};
const make=Function('matchInk',read('next','motion')+';return inkMotion;');
for(const interrupted of [false,true]){
  const n=256,a=new Float32Array(n*4),b=a.slice(),seed=a.slice();
  for(let i=0;i<a.length;i+=4)for(const v of [a,b,seed]){
    v[i]=random();v[i+1]=random();v[i+2]=random();v[i+3]=0;
  }
  const profile=Float32Array.from(a,random),arg=points=>({status:1,points,profile});
  const opts={beforeText:'1',afterText:'2',aspect:1.7},proof={};
  const back=next(a,b,opts,proof);
  assert.equal(proof.stable,true);
  const plan={basis:a,map:Uint16Array.from(back),...opts};
  const start=interrupted ? .63 : 2;
  const run=(match,withPlan)=>{
    const points=new Float32Array(a.length),profile=points.slice(),motion=make(match)(points,1,()=>{},profile);
    motion.retarget(arg(seed),0,'0',1.7);
    motion.retarget(arg(a),.1,'1',1.7);
    calls=0;
    motion.retarget({...arg(b),plan:withPlan?plan:null},start,'2',1.7);
    const first=calls;
    motion.advance(start+.2);
    const partial=[points.slice(),profile.slice()];
    motion.advance(start+1.1);
    return {first,values:[points,profile,...partial]};
  };
  const x=run(tracked,true),y=run(original,false);
  assert.equal(x.first,Number(interrupted));
  assert.deepEqual(x.values,y.values);
}
// The equality shortcut and the sorted path agree for a unique, unchanged
// prefix when the live particle order is arbitrary. Coincidences reject it.
for(const count of [63,1024,2048,8192,12288]){
  const source=new Float32Array(count*4);
  for(let i=0;i<count;i++){
    source[4*i]=(i+1)/16384;
    source[4*i+1]=.5;
    source[4*i+2]=.5;
    source[4*i+3]=i===count-1?1:0;
  }
  const target=source.slice(),proof={};
  const opts={beforeText:'11',afterText:'12',aspect:3.1};
  target[target.length-3]=.7;
  const map=next(source,target,opts,proof);
  assert.equal(proof.stable,true);
  const order=shuffled(count),live=reorder(source,order);
  assert.deepEqual(Uint32Array.from(order,r=>map[r]),original(live,target,opts));
  source[0]=source[4];target[0]=target[4];
  assert.deepEqual(next(source,target,opts,proof),original(source,target,opts));
  assert.equal(proof.stable,false);
}
