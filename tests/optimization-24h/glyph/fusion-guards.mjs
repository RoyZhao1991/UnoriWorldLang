// Exercise the eligibility, per-transition and ownership guards in isolation.
// Keep the original matching implementation as the cold reference. Its
// output must agree even if a reused array has the wrong content or identity.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
const root=process.env.WL_GLYPH_DIR;
const read=(dir,name)=>readFileSync(join(root,dir,'runtime/ink-'+name+'.js'),'utf8').replace(/^export /gm,'');
const load=dir=>Function(read(dir,'match')+';return matchInk;')();
const next=load('next'),old=load('base');
const make=dir=>Function('matchInk',read(dir,'motion')+';return inkMotion;');
const n=1024;
let seed=3463;
const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
const cloud=()=>Float32Array.from({length:4*n},(_,j)=>j%4===3?0:random());
const from=cloud(),to=cloud(),prior=cloud(),profile=cloud();
const src={status:1,points:from,profile,cacheKey:'basis'},opts={beforeText:'1',afterText:'2',aspect:1.25};
const proof={},map=next(from,to,opts,proof);
assert.deepEqual(map,old(from,to,opts));assert.equal(proof.stable,true);
const modes=['valid','live','unretained','same-values','changed-aspect','changed-text','changed-source','wrong-length',
  'x','y','z','tag'];
for(const mode of modes){
  const start=mode==='live'?.51:2;
  const aspect=mode==='changed-aspect'?opts.aspect+1e-8:opts.aspect;
  const run=fast=>{
    const xs=new Float32Array(4*n),ink=xs.slice(),seen=[];
    let count=0;
    const fn=fast?(...args)=>{count++;return next(...args);}:old;
    const motion=make(fast?'next':'base')(fn)(xs,1,()=>{},ink);
    motion.retarget({status:1,points:prior,profile},0,'0',opts.aspect,true);
    motion.retarget(src,.15,'1',opts.aspect,mode!=='unretained');
    motion.advance(start);
    const component=['x','y','z','tag'].indexOf(mode);
    if(component!==-1)xs[component+4*(n-1)]+=1;
    const plan={...opts,basis:from,map:Uint16Array.from(map)};
    if(mode==='same-values')plan.basis=from.slice();
    if(mode==='wrong-length')plan.map=plan.map.subarray(1);
    if(mode==='changed-source')plan.beforeText='0';
    count=0;
    motion.retarget({status:1,points:to,profile,plan:fast?plan:null},start,
      mode==='changed-text'?'3':'2',aspect,true);
    if(fast)assert.equal(count,mode==='valid'?0:1,mode);
    for(const time of [start,start+.2,start+.5,start+.5,start+1,start+1.3]){
      motion.advance(time);
      seen.push([xs.slice(),ink.slice(),motion.info()]);
    }
    return seen;
  };
  assert.deepEqual(run(true),run(false),mode);
}
const makeWarm=Function('WeakRef',read('next','warm')+';return inkLookahead;');
let checks=0;
class Cleared {deref(){return undefined;}}
class Resident {constructor(a){this.a=a;}deref(){return this.a;}}
for(const Ref of [undefined,Cleared,Resident]){
  const ctrl=new AbortController();
  const records=[];
  const host={
    Blob,URL:{createObjectURL:()=>'mock://private',revokeObjectURL(){}},
    requestIdleCallback(){assert.fail('explicit jobs only');},
    Worker:class {
      postMessage(job,list){
        assert.ok(list.every(b=>b instanceof ArrayBuffer));
        const {key,scratch,side}=structuredClone(job,{transfer:list});
        const field=scratch??new Float32Array(4*side*side);
        records.push(!!scratch);
        for(let i=0;i<field.length;i++)field[i]=i+records.length;
        this.onmessage({data:structuredClone({key,field},{transfer:[field.buffer]})});
      }
      terminate(){}
    }
  };
  const warm=makeWarm(Ref)(ctrl.signal,host);
  for(const [text,count,side,yes] of [['0',1,1,true],['012345678901234',65536,1024,true],
    ['1',65537,512,false],['1',1024,1025,false],['0123456789012345',8192,512,false],
    ['1\n',1024,512,false],['',1024,512,false],['-2',8192,512,false],['１２',8192,512,false]]){
    assert.equal(warm.eligible(text,count,side),yes);
    checks++;
  }
  const copies=[];
  for(let i=0;i<4;i++){
    const args={key:String(i),mask:new Uint8Array(32),side:i===3?12:16};
    const nothing=()=>{};
    warm.run(args,nothing,nothing,nothing,nothing,nothing);
    const hit=warm.take(args.key);
    copies.push(hit.field.slice());
    warm.release(hit.field);
    warm.release(hit.field);
  }
  assert.deepEqual(records,[false,Ref===Resident,Ref===Resident,false]);
  for(const [i,copy] of copies.entries()){
    assert.equal(copy.length,(i===3?12:16)**2*4);
    assert.ok(copy.every((x,j)=>x===i+j+1));
  }
  ctrl.abort();
}
console.log({motionModes:modes.length,eligibility:checks,storagePolicies:3});
