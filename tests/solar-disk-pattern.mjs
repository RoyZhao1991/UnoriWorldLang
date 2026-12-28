// Unit radiance disk footprint in the paraxial limit. Each row means
// [cos(phi),sin(phi),u], u = (1 - cos(theta))/(1 - cos(half angle)).
// Only this independent geometry benchmark is used to search the rule.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const pi=Math.PI,n=16,w=pi/(2*n),gain=1/(n*w);
const mode=process.argv[2]??'--audit';
function poly(m,u,shift){
  return Array.from({length:m},(_,i)=>{
    const p=2*pi*(i+shift)/m;
    return [Math.cos(p),Math.sin(p),u];
  });
}
// Rings with >=3 vertices give angular moments through order two for
// every aperture. Match axial moments in the cosine variable as well.
function ring({counts,radial,shifts}){
  const mean=f=>counts.reduce((a,m,i)=>a+m*f(radial[i]),0)/n;
  const mu=mean(x=>x),scale=Math.sqrt(1/(12*mean(x=>(x-mu)**2)));
  const z=radial.map(x=>.5+(x-mu)*scale);
  return z.some(v=>v<=0||v>1)?null:counts.flatMap((m,i)=>poly(m,z[i],shifts[i]));
}
function radical(i){
  let x=0;for(let d=.5;i;i>>=1,d*=.5)x+=(i&1)*d;
  return x;
}
function rules(){
  const make=(m,k)=>ring({counts:Array(m).fill(n/m),radial:Array.from({length:m},(_,i)=>i),shifts:Array.from({length:m},(_,i)=>k(i))});
  return {
    original:make(2,i=>(2*i-1)*.25),
    square:make(4,i=>i*.25),
    golden4:make(4,i=>i*.6180339887498949),
    // Axially exact and opposite pairs, but the transverse second moments
    // are generally unequal. Include them only as comparison rules.
    golden2:make(8,i=>i*.6180339887498949),
    hammersley:make(8,radical),
    '6+10':ring({counts:[6,10],radial:[0,1],shifts:[0,1/6]}),
    '5+11':ring({counts:[5,11],radial:[0,1],shifts:[0,.1]}),
    '3+5+8':ring({counts:[3,5,8],radial:[1.5,5.5,12],shifts:[0,.2,.4]})
  };
}
function cap(t){
  return (Math.acos(t)-t*Math.sqrt(Math.max(0,1-t*t)))/pi;
}
// Uniform disk projects to 2 sqrt(1 - x²)/pi. For the positive-side
// inverse square root, x=t+(1-t)sin²(a) removes both endpoint singularities.
function fold(t,steps=512){
  let s=0;
  for(let i=0;i<steps;i++){
    const c=Math.cos((i+.5)*pi/(2*steps)),q=c*c;
    s+=q*Math.sqrt(2-(1-t)*q);
  }
  return s*(2*(1-t)/steps);
}

// Signed-distance threshold sweeps. The continuous reference is never
// blurred. Include the ideal cell closure only to bound the price of not
// having any ray with a real root on the dark side.
const names=['step','front','complete','reflected','C3-6','C3-8','C4-12','C3b-9','C3b-10'];
const aCount=720,tCount=768;
const thresholds=Array.from({length:tCount},(_,j)=>-1+(2*j+1)/tCount);
const oracle=thresholds.map(t=>[cap(t),fold(t,512)]);
const maxGap=Math.max(...thresholds.map((t,i)=>Math.abs(oracle[i][1]-fold(t,2048))));
assert.ok(maxGap<1e-10);
const closures=[[6,17.5,-31.5,15,0],[8,17.5,-31.5,15,0],
  [12,52.5,-189,225,-87.5],[9,27.5,-61.5,35,0],[10,27.5,-61.5,35,0]]
    .map(([k,...coef])=>{
      const mass=coef.reduce((a,c,i)=>a+c/(2+i),0);
      const centroid=coef.reduce((a,c,i)=>a+c/(3+i),0);
      const derivative=coef.reduce((a,c,i)=>a+(i+1)*c,0);
      assert.ok(Math.abs(mass-2)<1e-12&&Math.abs(coef.reduce((a,c)=>a+c,0)-1)<1e-12);
      if(coef[0]===52.5)assert.ok(Math.abs(centroid-2/3)<1e-12);
      if(coef[0]!==27.5)assert.ok(Math.abs(derivative+.5)<1e-12);
      const L=k*w;return {coef,L,g:1/(n*Math.sqrt(L))};
    });
function estimate(p,t,vals){
  vals.fill(0);
  for(const v of p){
    const d=v-t;
    if(d<=-w)continue;
    const avg=(Math.sqrt(d+w)-Math.sqrt(Math.max(0,d-w)))*gain;
    vals[2]+=avg;
    if(d<=0)continue;
    vals[0]+=1/n;
    vals[1]+=avg;
    vals[3]+=avg+Math.sqrt(Math.max(0,w-d))*gain;
    const asymptote=1/(n*Math.sqrt(d));
    for(let j=0;j<closures.length;j++){
      const {coef:c,L,g}=closures[j];
      const t=d/L;
      vals[4+j]+=d>=L?asymptote:g*t*(c[0]+t*(c[1]+t*(c[2]+t*c[3])));
    }
  }
}
function moments(rule,height){
  let a=0,b=0,c=0,X=0,Y=0,Z=0,xy=0,xz=0,yz=0;
  for(const [e,f,u] of rule){
    const z=1-height*u,r=Math.sqrt(height*u*(2-height*u)),x=e*r,y=f*r;
    a+=x/n;b+=y/n;c+=z/n;
    X+=x*x/n;Y+=y*y/n;Z+=z*z/n;xy+=x*y/n;xz+=x*z/n;yz+=y*z/n;
  }
  const sz=1-height+height*height/3,dx=(1-sz)/2;
  return {first:Math.max(Math.abs(a),Math.abs(b),Math.abs(c-1+height/2)),
    second:Math.max(Math.abs(X-dx),Math.abs(Y-dx),Math.abs(Z-sz),Math.abs(xy),Math.abs(xz),Math.abs(yz))};
}
// Exact worst half-plane discrepancy: for fixed angle the supremum lies
// at a sample projection (or one of its one-sided limits). Between rank
// swaps, the ordered projections attain extrema either parallel to their
// own radius or at an interval boundary. Check all such angle events.
function stepWorst(values){
  const events=[];
  for(const [i,[x,y]] of values.entries()){
    events.push(Math.atan2(y,x));
    for(let j=0;j<i;j++)events.push(Math.atan2(values[j][1]-y,values[j][0]-x)+pi*.5);
  }
  let worst=0;
  for(const a of events){
    const sorted=values.map(([x,y])=>x*Math.cos(a)+y*Math.sin(a)).sort((x,y)=>x-y);
    for(const [j,t] of sorted.entries())worst=Math.max(worst,Math.abs(cap(t)-(1-j/n)),Math.abs(cap(t)-(1-(j+1)/n)));
  }
  return worst;
}
function scan(nodes){
  const values=nodes.map(([x,y,u])=>[x*Math.sqrt(u),y*Math.sqrt(u)]);
  const stats=names.map(()=>({mean:0,bias:0,max:0,rms:0}));
  const vals=new Float64Array(names.length),N=aCount*tCount;
  for(let i=0;i<aCount;i++){
    const a=i*2*pi/aCount;
    const p=values.map(([x,y])=>x*Math.cos(a)+y*Math.sin(a));
    for(const [j,t] of thresholds.entries()){
      estimate(p,t,vals);
      for(let k=0;k<vals.length;k++){
        const d=vals[k]-oracle[j][k===0?0:1],s=stats[k];
        s.mean+=Math.abs(d)/N;
        s.max=Math.max(s.max,Math.abs(d));
        s.bias+=d/N;
        s.rms+=d*d/N;
      }
    }
  }
  const exactStepMax=stepWorst(values);
  assert.ok(exactStepMax>=stats[0].max-1e-13);
  const integrals=[.00001,.1,.5,.9,1].map(h=>moments(nodes,h));
  const moments1=Math.max(...integrals.map(v=>v.first)),moments2=Math.max(...integrals.map(v=>v.second));
  return {moments1,moments2,exactStepMax,stats:Object.fromEntries(names.map((item,i)=>[item,{...stats[i],rms:Math.sqrt(stats[i].rms)}]))};
}
const output={aCount,tCount,n,w,maxGap,results:{}};
for(const [name,nodes] of Object.entries(rules())){
  if(!nodes)continue;
  const r=output.results[name]=scan(nodes);
  assert.equal(nodes.length,n);
  assert.ok(r.moments1<1e-14);
  if(!['golden2','hammersley'].includes(name))assert.ok(r.moments2<1e-14);
  console.log(name,'hard supremum',r.exactStepMax.toFixed(6),'moments',r.moments1,r.moments2);
  if(['original','6+10'].includes(name))for(const [key,s] of Object.entries(r.stats))
    console.log(' ',key,...['mean','max','bias','rms'].map(k=>s[k].toFixed(6)));
}
const path=process.argv[3]??new URL('../evidence/solar-disk/pattern.json',import.meta.url);
if(mode==='--save')writeFileSync(path,JSON.stringify(output,null,2)+'\n',{flag:'wx'});
else{
  assert.equal(mode,'--audit');
  const expected=JSON.parse(readFileSync(path));
  function compare(a,b){
    if(typeof a==='number')return assert.ok(Math.abs(a-b)<1e-11);
    assert.deepEqual(Object.keys(a),Object.keys(b));
    for(const [k,v] of Object.entries(a))compare(v,b[k]);
  }
  compare(output,expected);
}
