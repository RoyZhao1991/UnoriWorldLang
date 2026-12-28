import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build,rng} from './util.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';

export const source=readFileSync(new URL('oriented-contact.wl',import.meta.url),'utf8');
export const lanes=67;
const I=[0,1,2],origin=[0,0,0],unit=[1,1,1];
const plus=(a,b)=>a.map((x,i)=>x+b[i]);
const minus=(a,b)=>a.map((x,i)=>x-b[i]);
const times=(a,k)=>a.map(x=>x*k);
const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
const turn=(k,t)=>[...I.map(i=>i===k?Math.sin(t/2):0),Math.cos(t/2)];
const direction=q=>q.map(x=>x/Math.hypot(...q));
const basis=([x,y,z,w])=>[
  [1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)],
  [2*(x*y-w*z),1-2*(z*z+x*x),2*(y*z+w*x)],
  [2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)]
];
function box(c=origin,h=unit,q=[0,0,0,1]){
  const [center,half,rot]=[c,h,q].map(v=>v.map(Math.fround));
  const axes=basis(direction(rot)),[x,y,z]=half;
  const vertices=Array.from({length:8},(_,m)=>axes.reduce((p,d,i)=>
    plus(p,times(d,half[i]*(m&(1<<i)?1:-1))),center));
  return {center,half,axes,vertices,surface:8*(x*y+y*z+z*x),data:[[...center,0],[...half,0],rot]};
}

// Independent volume classification: clip all 24 finite edges against
// the opposite six planes and test complete vertex containment. No SAT.
function local(p,b){return b.axes.map(n=>dot(minus(p,b.center),n));}
function inside(a,b){
  return a.vertices.every(p=>local(p,b).every((x,i)=>Math.abs(x)<b.half[i]));
}
function intersects(a,b){
  const p=a.vertices.map(v=>local(v,b));
  for(let i=0;i<8;i++)for(const axis of I){
    const j=i|(1<<axis);
    if(i===j)continue;
    let lo=0,hi=1;
    for(const k of I){
      const d=p[j][k]-p[i][k],h=b.half[k];
      if(!d){if(Math.abs(p[i][k])>h)hi=-1;continue;}
      const x=(-h-p[i][k])/d,y=(h-p[i][k])/d;
      lo=Math.max(lo,Math.min(x,y));hi=Math.min(hi,Math.max(x,y));
    }
    if(hi>lo)return true;
  }
  return false;
}
function volume(a,b){
  if(inside(b,a))return 5;
  if(inside(a,b))return 6;
  return intersects(a,b)||intersects(b,a)?4:0;
}

// In binary64, clip B's face polygon successively against A's four
// supporting half-planes; compute area by triangle fan triangulation.
function patch(a,b,i,j){
  const m=(i+1)%3,n=(i+2)%3,u=(j+1)%3,v=(j+2)%3;
  const d=minus(b.center,a.center),normal=times(a.axes[i],Math.sign(dot(a.axes[i],d)));
  assert.ok(Math.abs(dot(normal,d)-a.half[i]-b.half[j])<1e-13);
  let poly=[[1,1],[-1,1],[-1,-1],[1,-1]].map(([x,y])=>{
    const point=plus(plus(d,times(b.axes[u],x*b.half[u])),times(b.axes[v],y*b.half[v]));
    return [dot(point,a.axes[m]),dot(point,a.axes[n])];
  });
  for(const k of [0,1])for(const sign of [-1,1]){
    const cut=[],side=p=>p[k]*sign-a.half[k?n:m];
    let prev=poly.at(-1);
    for(const p of poly){
      const s=side(prev),t=side(p);
      if((s>0)!==(t>0))cut.push(plus(prev,times(minus(p,prev),s/(s-t))));
      if(t<=0)cut.push(p);
      prev=p;
    }
    poly=cut;
  }
  let area=0;
  for(let k=2;k<poly.length;k++){
    const p=minus(poly[k-1],poly[0]),q=minus(poly[k],poly[0]);
    area+=Math.abs(p[0]*q[1]-p[1]*q[0])/2;
  }
  assert.ok(area>0);
  return {area,normal};
}

export function cases(){
  const rows=[];
  function add(name,a,b,kind,status=0,i=0,j=0){
    const face=kind===3;
    const {area,normal}=face?patch(a,b,i,j):{area:0,normal:origin};
    rows.push({name,data:[...a.data,...b.data],expected:[status,kind,face?i+1:0,face?j+1:0,
      area,face?2*a.half[i]:0,face?2*b.half[j]:0,a.surface,...normal,b.surface]});
  }
  function both(name,a,b,kind,status=0,i=0,j=i){
    add(name,a,b,kind,status,i,j);
    add(name+' reverse',b,a,kind===5?6:kind===6?5:kind,status,j,i);
  }
  const a=box();
  both('edge',a,box([2,2,0]),2);
  both('point',a,box([2,2,2]),1);
  both('coincident',a,box(),7);
  both('nested',a,box([0,.1,0],[.25,.25,.25],turn(0,1.1)),5);
  both('penetration',a,box([1,.2,.3],unit,turn(2,.75)),4);
  // Each face-normal interval overlaps, yet these skew bars are apart.
  // A face-only or bounding-box classifier gives a false positive.
  const bar=box(origin,[2,.25,.25]);
  const skew=box([.125,.5,.75],bar.half,direction([1,2,3,4]));
  for(const axis of [...bar.axes,...skew.axes]){
    const x=bar.vertices.map(p=>dot(p,axis)),y=skew.vertices.map(p=>dot(p,axis));
    assert.ok(Math.min(...x)<Math.max(...y)&&Math.min(...y)<Math.max(...x));
  }
  assert.equal(volume(bar,skew),0);
  both('skew bars',bar,skew,0);
  both('normal axes differ',a,box([2,.25,0],[.5,1,.25],turn(2,Math.PI/2)),3,0,0,1);
  both('opposite normal',a,box([2,.25,0],unit,[0,0,1,0]),3);
  both('near tilt',a,box([2,0,0],unit,turn(2,2**-21)),-1,13);
  both('sliver',a,box([2,2-2**-23,0]),-1,13);
  both('invalid half',a,box([2,0,0],[1,0,.25]),-1,7);
  both('invalid rotation',a,box([2,0,0],unit,[0,0,0,2]),-1,7);
  both('tiny',a,box([0,0,2**-35]),-1,13);
  both('45 degrees',a,box([0,0,2],unit,turn(2,Math.PI/4)),3,0,2);
  both('near 90 degrees',a,box([0,0,2],unit,turn(2,Math.PI/2-2**-21)),3,0,2);
  // A and B share the exact oblique normal (0,-12/13,5/13).
  // Integer multiples of one dyadic give an exactly coplanar twist.
  const f=Math.round(2**23/Math.sqrt(325))/2**23;
  const tilted=box(origin,[1,.75,.5],[10*f,0,0,15*f]);
  for(const [z,kind] of [[.5,3],[.5+2**-24,0],[.5-2**-25,4]]){
    both('tilted z='+z,tilted,box([.25,-.875,z],[1.125,.875,.5],[8*f,-6*f,9*f,12*f]),kind,0,2);
  }
  both('tilted cyclic axes',tilted,box([.25,-.875,.5],[.875,.5,1.125],
    [2.5*f,3.5*f,17.5*f,.5*f]),3,0,2,1);
  both('perturbed tilt',tilted,box([.25,-.875,.5],[1.125,.875,.5],
    [8*f+2**-25,-6*f,9*f,12*f]),-1,13);
  // With decimal dimensions, two distinct gaps can have the same f32
  // rounded centre difference. Exact physical planes must still decide.
  const heat=box([-.006,-.010,0],[.032,.010,.015]);
  for(const angle of [0,18.4,60,90,120.3])for(const [ulp,kind] of [[0,3],[1,0],[-1,4]]){
    const sink=box([.005,Math.fround(.007)+ulp*2**-31,0],[.035,.007,.018],turn(1,angle*Math.PI/180));
    both('sink '+angle+' ulp '+ulp,heat,sink,kind,0,1);
  }
  const random=rng(4923);
  for(let k=0;k<100;k++){
    const i=k%3,hh=()=>I.map(()=>.625+random()),qa=turn(i,random()*6),qb=turn(i,random()*6);
    const h=hh(),g=hh(),p=I.map(()=>random()-.5),q=I.map(()=>random()-.5);
    p[i]=-h[i];q[i]=g[i];
    both('rotated '+k,box(p,h,qa),box(q,g,qb),3,0,i);
  }
  const body=span=>box(I.map(()=>(random()-.5)*span),I.map(()=>.25+random()),
    direction([...I,3].map(()=>random()-.5)));
  while(rows.length<lanes*6){
    const x=body(2),y=body(6);
    both('free '+rows.length,x,y,volume(x,y));
  }
  return rows;
}

export function wasm(opt=true){
  const c=build(source,{portable:true,verify:validate,opt});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.equal(c.proof.ok,true);
  const world=instantiate(c);world.init();
  const {api}=ports(world);
  return ([centerA,halfA,turnA,centerB,halfB,turnB])=>{
    api.write({centerA,halfA,turnA,centerB,halfB,turnB});
    world.tick();
    const r=api.read();
    return [...r.classification,...r.patch,...r.direction];
  };
}

export function measure(){
  return {maxRelativeArea:0,maxNormal:0,counts:{}};
}
export function check(report,row,actual){
  const r=row.expected,label=row.name+' '+JSON.stringify({actual,expected:r});
  assert.equal(actual.length,12,label);
  for(const i of [0,1,2,3,5,6])assert.equal(actual[i],r[i],label);
  for(const i of [7,11])assert.ok(Math.abs(actual[i]-r[i])<2e-6*(1+Math.abs(r[i])),label);
  const normal=Math.hypot(...minus(actual.slice(8,11),r.slice(8,11)));
  assert.ok(normal<2e-6,label);
  if(!r[4])assert.equal(actual[4],0,label);
  const err=r[4]?Math.abs(actual[4]/r[4]-1):0;
  assert.ok(err<5e-6,label);
  report.maxRelativeArea=Math.max(report.maxRelativeArea,err);
  report.maxNormal=Math.max(report.maxNormal,normal);
  const tag=r[0]?'status='+r[0]:'kind='+r[1];
  report.counts[tag]=(report.counts[tag]??0)+1;
}
