import assert from 'node:assert/strict';
import {rng} from '../../../util.mjs';
import {cases} from '../../../oriented-contact-cases.mjs';
const F=Math.fround;
const random=rng(0x7f0143);
const xyz=[0,1,2];
const mul=(x,a)=>x.map(t=>F(t*a));
const identity=[0,0,0,1];
const v=(x=0)=>[x,x,x];
const p4=a=>a.length===4?a:[...a,0];
const words=(...args)=>new Float32Array(args.flatMap(p4));
const lane=new Float32Array(1),bits=new Uint32Array(lane.buffer);
const shift=(x,ulp)=>{
  lane[0]=x;bits[0]+=ulp;
  return lane[0];
};
function rot(){
  const q=identity.map(()=>2*random()-1);
  return mul(q,(1+(random()-.5)*8e-6)/Math.hypot(...q));
}
const dims=s=>[s,F(Math.max(2**-30,s*random())),F(Math.max(2**-30,s*random()))];
const axis=(n,i)=>xyz.map(k=>k===i?n:0);
const lim=2**50;
const bigger=shift(lim,1);
const smaller=shift(2**-30,-1);
export function* groups(n=2048){
  for(const row of cases())yield {label:'legacy',words:new Float32Array(row.data.flat()),row};
  for(let i=0;i<n;i++){
    const a=2**(Math.floor(random()*78)-30);
    const b=2**(Math.floor(random()*78)-30);
    const ha=dims(a),hb=dims(b);
    const q=rot(),r=rot();
    const cut=F(2.5*F(a+b));
    for(const u of [-1,0,1]){
      const d=shift(cut,u);
      const vec=axis(i%2?d:-d,i%3);
      if(i%5===0)vec[(i+1)%3]=d;
      const label=u===0?'equal':u>0?'above':'below';
      yield {label,gate:u>0,words:words(v(),ha,q,vec,hb,r)};
      yield {label,gate:u>0,words:words(vec,hb,r,v(),ha,q)};
    }
  }
  if(process.env.WL_TEST_VARIANT!=='cardinal-broad')for(let i=0;i<256;i++){
    const center=[0,i/32,0],h=[.5,.75,.5],q=rot();
    const b=(x,y,z)=>[x,F(i/32+y),z];
    yield {label:'coincident',gate:false,kind:7,words:words(center,h,identity,center,h,identity)};
    yield {label:'same rotation',gate:false,words:words(center,h,q,center,h,q)};
    yield {label:'inner overlap',gate:false,kind:4,words:words(center,h,identity,b(.125,.25,.125),h,identity)};
    yield {label:'small rotation gap',gate:false,words:words(center,h,q,b(.25,.25,.125),h,rot())};
    yield {label:'close face',gate:false,kind:3,words:words(center,h,identity,b(1,.25,0),h,identity)};
    yield {label:'outside ULP',gate:false,kind:0,words:words(center,h,identity,b(shift(1,1),.25,0),h,identity)};
    yield {label:'inside ULP',gate:false,kind:4,words:words(center,h,identity,b(shift(1,-1),.25,0),h,identity)};
    yield {label:'distant axis',gate:true,kind:0,words:words(center,h,identity,b(32+i/16,.25,0),h,identity)};
  }
  // A small change at a large absolute position. Generate both sides of
  // the power-of-two boundary, including exact extreme coordinates.
  for(let k=-6;k<=50;k++)for(const sign of [-1,1])for(const i of xyz){
    const x=sign*2**k,u=2**(k-24),y=F(x-sign*32*u);
    const d=F(Math.abs(x-y)),h=F(d/5);
    for(const bias of [-1,0,1]){
      const extent=shift(h,bias);
      const a=axis(x,i),b=axis(y,i);
      yield {label:'offset',words:words(a,v(extent),rot(),b,v(extent),rot()),gate:d>F(2.5*F(extent+extent))};
    }
  }
  for(const i of xyz){
    const q=rot(),r=rot();
    yield {label:'opposed',gate:true,words:words(axis(lim,i),v(2**-30),q,axis(-lim,i),v(2**47),r)};
    yield {label:'occupied',gate:false,words:words(axis(lim,i),v(lim),q,axis(-lim,i),v(lim),r)};
  }
  for(const [what,index,bad,status] of [
    ['bad center',0,NaN,7],['infinite',0,-Infinity,7],['bad half',4,0,7],
    ['negative half',5,-1,7],['negative zero',6,-0,7],['oversize',0,bigger,13],
    ['oversize half',4,bigger,13],['undersize',4,smaller,13],['tiny',2,smaller,13],
    ['tiny rotation',8,smaller,13],['bad rotation',11,F(1.000006),7],
    ['zero rotation',11,0,7],['large norm',11,F(1.000004),0],
    ['small norm',11,F(0.999996),0],['degenerate norm',11,F(0.999994),7],
    ['sign',11,-1,0],['double invalid',6,Infinity,7]
  ]){
    const w=words(v(),v(.5),identity,v(lim),v(.5),identity);
    w[index]=bad;
    if(what==='double invalid')w[12]=bigger;
    yield {label:'invalid and norm',what,status,gate:status===0,words:w};
  }
}
// Independent separation witness. Accepted f32 centres and half widths
// live on the integer lattice with spacing 2^-53. No normalized quaternion,
// SAT, floating-point radius or axis projection enters this proof.
export function exactWitness(w){
  const scale=value=>BigInt(value*2**53);
  const radius=offset=>xyz.reduce((n,i)=>n+scale(w[offset+i])**2n,0n);
  const aa=radius(4),bb=radius(16);
  const d2=xyz.reduce((n,i)=>n+(scale(w[i])-scale(w[i+12]))**2n,0n);
  const gap=d2-aa-bb;
  assert.ok(gap>0n&&gap*gap>4n*aa*bb);
  return Math.sqrt(Number(d2))/(Math.sqrt(Number(aa))+Math.sqrt(Number(bb)));
}
