import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build,rng} from './util.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

export const source=readFileSync(new URL('spheres.wl',import.meta.url),'utf8');
const view=new DataView(new ArrayBuffer(4));
const real=x=>{view.setUint32(0,x);return view.getFloat32(0);};
const bits=x=>{view.setFloat32(0,x);return view.getUint32(0);};
const unit=1n<<149n,integer=x=>BigInt(x*2**149);
const sq=x=>x*x;
const sub=(a,b)=>a.map((x,i)=>x-b[i]);
const sum=a=>a.reduce((u,v)=>u+v,0n);
const norm=a=>sum(a.map(sq));
const tiny=2**-126,small=2**-149,large=real(0x7f7fffff),zero=[0,0,0];
const reject=(status,reason)=>({flags:[status,0,-1,0],reason});
const kind=['normal','nonfinite','volume','subnormal','time'];

// Exact geometric oracle. Scale every finite input to integer units 2^-149.
// Find the closest point on the segment by projecting the origin onto it.
// Reconstruct both moving centers at rational times, including that point.
// No discriminant evaluation, polynomial root formula or rounded positions.
export function oracle(row){
  const [a,da,b,db]=row;
  if(row.flat().some(x=>!Number.isFinite(x)))return reject(7,1);
  if(a[3]<=0||b[3]<=0)return reject(7,2);
  if(row.flat().some(x=>x!==0&&Math.abs(x)<tiny))return reject(13,3);
  const [pa,va,pb,vb]=row.map(p=>p.slice(0,3).map(integer));
  const ra=integer(a[3]),rb=integer(b[3]),radius=ra+rb;
  const u=sub(vb,va),axis=sub(pa,pb);
  const denom=norm(u),project=sum(axis.map((x,i)=>x*u[i]));
  const position=(p,v,n,d)=>p.map((x,i)=>x*d+v[i]*n);
  const gap=(n,d)=>norm(sub(position(pa,va,n,d),position(pb,vb,n,d)))-sq(radius*d);
  const start=gap(0n,1n),end=gap(1n,1n);
  const initial=start>0n?0:start===0n?1:norm(axis)>sq(ra-rb)?4:ra>rb?5:ra<rb?6:7;
  const closest=!denom||project<=0n?start:project>=denom?end:gap(project,denom);
  if(closest>0n)return {flags:[0,0,initial,0],reason:0};
  // Compare any binary32 point to an exact endpoint via geometry on the
  // two sides of the projection. Works even if no float lies inside.
  function compare(t,upper){
    const n=integer(t);
    if(upper&&end<=0n)return t===1?0:-1;
    if(!upper&&start<=0n)return t===0?0:1;
    const projection=n*denom-unit*project;
    if(upper?projection<0n:projection>0n)return upper?-1:1;
    const delta=gap(n,unit);
    return delta===0n?0:(delta<0n?-1:1)*(upper?1:-1);
  }
  if((start>0n&&compare(tiny,false)>0)||(end>0n&&(start<0n||project>0n)&&compare(tiny,true)>0))return reject(13,4);
  return {flags:[0,1,initial,+(denom!==0n&&closest===0n)],reason:0,compare};
}
export function check(actual,ref,tag){
  assert.deepEqual(actual.flags,ref.flags,tag);
  assert.equal(actual.reason,ref.reason,tag);
  if(!ref.compare){assert.deepEqual(actual.times,[0,0,0,0],tag);return;}
  for(const i of [0,2]){
    const [a,b]=actual.times.slice(i,i+2);
    assert.ok(0<=a&&a<=b&&b<=1&&bits(a)<=bits(b),tag);
    const upper=i===2;
    if(a===b)assert.equal(ref.compare(a,upper),0,tag);
    else{
      assert.equal(bits(b)-bits(a),1,tag);
      assert.equal(ref.compare(a,upper),-1,tag);
      assert.equal(ref.compare(b,upper),1,tag);
    }
  }
  if(ref.flags[3])assert.deepEqual(actual.times.slice(0,2),actual.times.slice(2),tag);
}
export function runner(opt){
  const c=build(source,{opt,verify:validate,portable:true});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.equal(c.proof.ok,true);
  assert.match(c.meta.compute.jobs[0].code,/@compute/);
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  const ins=w.meta.ports.filter(p=>p.mode==='input');
  const addresses=ins.map(p=>w.meta.state[p.key].addr>>2);
  return {plan:c.meta.compute,wasm:c.wasm,run(row){
    // Nonfinite values are normally refused by the public input API.
    if(row.flat().some(x=>!Number.isFinite(x))){
      row.forEach((v,i)=>w.f32.set(v,addresses[i]));
    }else api.write(Object.fromEntries(ins.map((p,i)=>[p.name,row[i]])));
    w.tick();
    return api.read();
  }};
}
function* examples(){
  const origin=[0,0,0,1];
  const random=rng(0x37b11);
  const signed=(r=1)=>Math.fround(r*(random()*2-1));
  const vector=r=>[signed(r),signed(r),signed(r)];
  const full=()=>real((1+Math.floor(random()*254))*0x800000+Math.floor(random()*0x800000));
  for(const [name,x,y,r,vx,vy] of [
    ['static miss',3,0,1,0,0],['static tangent',2,0,1,0,0],
    ['coincident',0,0,1,0,0],['coincident separating',0,0,1,5,2],
    ['inside touching',1,0,2,2,1],['inside centered',0,0,2,0,0],
    ['overlap',1,1,1,-2,-1],['end tangent',-4,2,1,4,0],
    ['endpoint entering',-4,0,1,2,0],['endpoint leaving',0,0,1,2,0],
    ['start tangent',0,2,1,5,0],['start leaving',2,0,1,1,0],
    ['start entering',2,0,1,-1,0],['both boundaries',2,0,1,-4,0],
    ['tangent',-2,2,1,4,0],['non-dyadic tangent',-2,2,1,6,0],
    ['one ULP miss',-2,real(bits(2)+1),1,4,0],['one ULP hit',-2,real(bits(2)-1),1,4,0],
    ['signed zero',-0,-0,1,0,-0],['non-collinear path',-5,1,1,7,-2]
  ])yield [name,[[x,y,0,r],[vx,vy,0],origin,zero]];
  for(const scale of [tiny,2**-100,2**-60,1,2**64,2**124]){
    yield ['rescaled tangent',[[-3*scale,2*scale,0,scale],[7*scale,0,0],[0,0,0,scale],zero]];
    yield ['rescaled crossing',[[-3*scale,scale,0,scale],[7*scale,0,0],[0,0,0,scale],zero]];
    yield ['relative rest',[[scale,0,0,scale],[large,-large,0],[0,0,0,scale],[large,-large,0]]];
  }
  for(const eps of [tiny,2**-100,2**-52,2**-40]){
    yield ['sub-ulp duration',[[-1,0,0,eps],[3,0,0],[0,0,0,eps],zero]];
    yield ['sub-ulp approach',[[-1,2,0,1],[3,0,0],[0,eps,0,1],zero]];
    yield ['sub-ulp miss',[[-1,2,0,1],[3,0,0],[0,-eps,0,1],zero]];
    yield ['sub-ulp motion',[[-1,2,0,1],[3,0,0],origin,[0,-eps,0]]];
    yield ['cancelled component',[[large,0,0,eps],[0,0,1],[large,0,1,eps],zero]];
  }
  yield ['minimum normal time',[[-3*tiny,0,0,tiny],[1,0,0],[0,0,0,tiny],zero]];
  yield ['nonportable entry',[[-3*tiny,0,0,tiny],[2,0,0],[0,0,0,tiny],zero]];
  yield ['nonportable departure',[[0,0,0,tiny],[8,0,0],[0,0,0,tiny],zero]];
  yield ['subnormal gap at one',[[large,0,0,tiny],[-large,0,0],[-large,0,0,tiny],[large,0,0]]];
  yield ['huge overlap',[[large,0,0,large],zero,[-large,0,0,large],zero]];
  yield ['extreme convolution',[[-large,0,0,tiny],[large,0,0],[0,0,0,tiny],[-large,0,0]]];
  yield ['skew tangent',[[-3,1,0,0.25],[6,0,0],[0,0,0,0.75],zero]];
  yield ['3D tangent',[[1,5.5,-6,3],[4,-3,12],[0,0,0,2],zero]];
  yield ['3D near miss',[[1,5.5,-6,3],[4,-3,12],[0,-tiny,0,2],zero]];
  yield ['3D crossing',[[1,5.5,-6,3],[4,-3,12],[0,tiny,0,2],zero]];
  yield ['minimum normal exit',[[0,0,0,tiny],[2,0,0],[0,0,0,tiny],zero]];
  yield ['truncated at zero',[[0,2*tiny,0,tiny],[large,0,0],[0,0,0,tiny],zero]];
  for(const r of [0,-0,-1,-small,NaN,Infinity,-Infinity,small]){
    yield ['radius',[[1,1,1,r],zero,origin,zero]];
  }
  for(const x of [NaN,Infinity,-Infinity,small,-small]){
    yield ['coordinate',[[x,0,0,1],zero,origin,zero]];
    yield ['displacement',[origin,[1,0,x],origin,zero]];
  }
  for(let i=0;i<600;i++){
    const size=2**(Math.floor(random()*242)-119);
    const ball=()=>[...vector(3*size),size*(0.125+random()*2)];
    yield ['independent motion',[ball(),vector(size*8),ball(),vector(size*8)]];
  }
  for(let i=0;i<80;i++){
    const vector=()=>[0,1,2].map(()=>random()<0.18?0:(random()<0.5?-1:1)*full());
    yield ['full exponents',[[...vector(),full()],vector(),[...vector(),full()],vector()]];
  }
}
export function* cases(){
  const cycle=([x,y,z,...rest])=>[y,z,x,...rest];
  for(const [name,values] of examples()){
    const input=values.map(v=>v.map(Math.fround));
    const [a,da,b,db]=input;
    for(const variant of [input,[b,db,a,da],input.map(cycle)]){
      const expected=oracle(variant);
      yield {name,input:variant,expected,category:kind[expected.reason]};
    }
  }
}
