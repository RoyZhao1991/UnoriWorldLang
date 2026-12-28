// Independent CPU geometry, old and candidate azimuth bases. No GPU.
import assert from 'node:assert/strict';
import {diskQuadrature} from '../src/solar-disk.mjs';
const theta=.53*Math.PI/360,h=1-Math.cos(theta),nodes=diskQuadrature();
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
const norm=a=>Math.hypot(...a);
const unit=a=>a.map(v=>v/norm(a));
let az,axis;
const ray=(s,z,a=az)=>[s*Math.cos(a),s*Math.sin(a),z];
function basis(d,old){
  const [x,y,z]=d,m=Math.max(Math.abs(x),Math.abs(y));
  const east=old?unit(cross(Math.abs(z)>.9?[0,1,0]:[0,0,1],d)):
    m?unit([-y/m,x/m,0]):[1,0,0];
  return [d,east,cross(d,east)];
}
function samples(d,old){
  const [a,b,c]=basis(d,old);
  return nodes.map(([x,y,u])=>{
    const r=Math.sqrt(u*h*(2-u*h));
    return ((1-u*h)*dot(axis,a)+r*(x*dot(axis,b)+y*dot(axis,c)))/Math.sin(theta);
  }).sort((x,y)=>x-y);
}
function compare(seq,old){
  const proj=seq.map(d=>samples(d,old));
  return {visible:proj.map(p=>p.filter(t=>t>.5).length),
    maxShift:proj.slice(1).map((p,i)=>Math.max(...p.map((t,j)=>Math.abs(t-proj[i][j]))))};
}
let largest=0,largest32=0;
const f=Math.fround;
for(const [sign,degrees] of [[1,22.5],[-1,30],[1,15]]){
  az=degrees*Math.PI/180;
  axis=[-Math.sin(az),Math.cos(az),0];
  const crossing=[.899999,.900001].map(z=>ray(Math.sqrt(1-z*z),sign*z));
  const pole=[-1e-8,0,1e-8].map(s=>ray(s,sign*Math.sqrt(1-s*s)));
  const arc=Array.from({length:9},(_,i)=>ray(1e-12,sign,az+i*Math.PI/32));
  for(const [which,seq] of Object.entries({crossing,pole,arc})){
    const old=compare(seq,true),next=compare(seq,false);
    if(which==='crossing'){
      assert.equal(next.visible[0],next.visible[1]);
      assert.ok(next.maxShift[0]<1e-12);
    }
    if(which==='crossing')assert.deepEqual(old.visible,[2,3]);
    if(which==='pole'&&degrees!==22.5)assert.deepEqual(next.visible,[2,3,2]);
    if(which==='arc')assert.ok(new Set(next.visible).size>1);
    console.log(JSON.stringify({sign,degrees,which,old:old.visible,next:next.visible,
      maxBefore:Math.max(...old.maxShift),maxAfter:Math.max(...next.maxShift)}));
  }
  for(let i=0;i<128;i++)for(const s of [0,1e-300,1e-40,1e-35,1e-23,1e-8,.1,.5,1]){
    const d=ray(s,sign*Math.sqrt(1-s*s),i*Math.PI/64);
    const check=([u,v,w])=>Math.max(...[norm(u)-1,norm(v)-1,norm(w)-1,dot(u,v),dot(v,w),dot(w,u),dot(cross(v,w),u)-1].map(Math.abs));
    largest=Math.max(largest,check(basis(d,false)));
    const [x,y,z]=d.map(f),m=Math.max(Math.abs(x),Math.abs(y)),a=[x,y,z];
    const b=m?[f(-y/m),f(x/m),0]:[1,0,0];
    const inv=f(1/Math.sqrt(f(f(b[0]*b[0])+f(b[1]*b[1]))));
    const e=b.map(x=>f(inv*x));
    largest32=Math.max(largest32,check([a,e,cross(a,e).map(f)]));
  }
}
assert.ok(largest<2e-15&&largest32<5e-7);
console.log(JSON.stringify({largest,largest32}));
