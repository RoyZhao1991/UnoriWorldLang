// node tests/fold-flux-reference.mjs
// Independent exit-plane isolation for Triptych, not a renderer seed search.
// Only direct two-crossing paths through the Cobalt strip are counted.
// All lengths are in world units. RGB is linear, before grade and bloom.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {forward,target} from './triptych-reference.mjs';

const {abs,min,max,sqrt,hypot}=Math;
const sx=.0074*1.6,sy=.0082*1.6;
// Expand each elementary interval operation by more than one ulp. The
// calculation is binary64 with conservative guards, not exact algebra.
function pad(a,b=a){
  const e=8*Number.EPSILON*(1+max(abs(a),abs(b)));
  return [a-e,b+e];
}
const mid=([a,b])=>(a+b)/2;
const size=([a,b])=>b-a;
const mag=([a,b])=>max(abs(a),abs(b));
const add=([a,b],[c,d])=>pad(a+c,b+d);
const sub=([a,b],[c,d])=>pad(a-d,b-c);
const scale=(s,[a,b])=>s<0?pad(s*b,s*a):pad(s*a,s*b);
function mul([a,b],[c,d]){
  const p=a*c,q=a*d,r=b*c,s=b*d;
  return pad(min(p,q,r,s),max(p,q,r,s));
}
function inv([a,b]){
  assert.ok(a>0);
  return pad(1/b,1/a);
}
const sq=a=>mul(a,a);
const root=([a,b])=>pad(sqrt(a),sqrt(b));
const intersect=(a,b)=>[max(a[0],b[0]),min(a[1],b[1])];
const empty=([a,b])=>a>b;
const within=([a,b],[l,h])=>a>l&&b<h;
const sum=(...args)=>args.reduce(add);

// Bound both sin and cos over the whole interval by their unit Lipschitz
// constant. At the midpoint reduce to |r| <= pi/4, then Taylor through
// degree 18. The next terms are below 1e-17. 5e-13 covers rounding and
// argument reduction in the restricted range used by this apparatus.
function trig(x){
  const a=mid(x),k=Math.round(a/(Math.PI/2)),r=a-k*(Math.PI/2);
  assert.ok(abs(a)<256);
  let s=0,c=1,v=1;
  for(let i=1;i<=18;i++){
    v*=r/i;
    if(i%2)s+=i%4===1?v:-v;
    else c+=i%4===0?v:-v;
  }
  const q=((k%4)+4)%4,f=[s,c,-s,-c,s],e=size(x)/2+5e-13;
  return [q,q+1].map(j=>[max(-1,f[j]-e),min(1,f[j]+e)]);
}
function light(seconds){
  const [s,c]=trig(scale(.033,trig(scale(.52,pad(seconds)))[0]));
  return [scale(-.6,c),scale(-.6,s),root(pad(1.89))];
}

// L is the optical momentum inside the pane. For raw normal m=(u,v,1),
// Snell gives outgoing r=L+b*m with |r|=1. Use the positive transmitted
// solution and avoid cancellation by rationalizing its quadratic root.
function refract([lx,ly,lz],u,v){
  const d=sum(lz,mul(lx,u),mul(ly,v)),n2=sum([1,1],sq(u),sq(v));
  const t=root(sub(sq(d),scale(1.25,n2)));
  const b=scale(-1.25,inv(add(d,t)));
  const rx=add(lx,mul(b,u)),ry=add(ly,mul(b,v)),rz=add(lz,b);
  const reach=scale(4,inv(rz));
  const delta=[mul(reach,rx),mul(reach,ry)];
  // r.dr=0 implies db= -b*(rx*du+ry*dv)/(r.m), where r.m=t.
  function column(i,du,dv){
    const db=mul(scale(-1,b),mul(inv(t),add(mul(rx,du),mul(ry,dv))));
    return [du,dv].map((dn,j)=>add([+(i===j),+(i===j)],
      mul(reach,add(mul(b,dn),mul(db,sub(j?v:u,scale(.25,delta[j])))))));
  }
  return {delta,column,d,t,n2,ray:[rx,ry,rz]};
}

function enclose(box,L,phase){
  const x=sub(box[0],pad(3.6)),y=sub(box[1],pad(.6));
  const arg=(i,j,k)=>sum(scale(i,x),scale(j,y),scale(k,phase));
  const [s1,c1]=trig(arg(2.1,6.2,.41)),[s2,c2]=trig(arg(-3.4,5.7,-.64));
  const [s3,c3]=trig(arg(7.8,-1.5,-.25)),[s4,c4]=trig(arg(7.9,3.25,.37));
  const [a,ca]=trig(sum(arg(16,2,.81),scale(1.25,s1),scale(.72,s2)));
  const [b,cb]=trig(sum(arg(-2.8,23,-.79),scale(1.2,c3),scale(.59,s4)));
  const optics=refract(L,scale(sx,a),scale(sy,b));
  function col(j,ax,bx,u,v,w,z){
    const da=sum(pad(ax),scale(1.25*u,c1),scale(.72*v,c2));
    const db=sum(pad(bx),scale(-1.2*w,s3),scale(.59*z,c4));
    return optics.column(j,scale(sx,mul(ca,da)),scale(sy,mul(cb,db)));
  }
  const dx=col(0,16,-2.8,2.1,-3.4,7.8,7.9);
  const dy=col(1,2,23,6.2,5.7,-1.5,3.25);
  const determinant=sub(mul(dx[0],dy[1]),mul(dx[1],dy[0]));
  return {...optics,dx,dy,determinant};
}

// Every zero in B lies in K=c-C F(c)+(I-C J(B))(B-c), where C is a
// fixed numeric inverse approximation. Disjointness excludes it. Strict
// containment plus a contraction proves existence and uniqueness in B.
function contract(box,screen,L,phase){
  const {dx,dy,delta}=enclose(box,L,phase);
  for(let j=0;j<2;j++){
    if(empty(intersect(box[j],sub(screen[j],delta[j]))))return null;
  }
  const [a,b]=dx.map(mid),[c,d]=dy.map(mid),det=a*d-b*c;
  if(abs(det)<1e-11)return {box,unique:false};
  const center=box.map(q=>pad(mid(q)));
  const s=enclose(center,L,phase).delta;
  const f=center.map((q,j)=>sub(add(q,s[j]),screen[j]));
  const C=[[d/det,-c/det],[-b/det,a/det]];
  let norm=0;
  const k=C.map(([u,v],i)=>{
    const apply=z=>add(scale(u,z[0]),scale(v,z[1]));
    const r=[dx,dy].map((col,j)=>sub([+(i===j),+(i===j)],apply(col)));
    norm=max(norm,mag(r[0])+mag(r[1]));
    return sum(sub(center[i],apply(f)),...r.map((q,j)=>mul(q,sub(box[j],center[j]))));
  });
  const next=k.map((q,j)=>intersect(q,box[j]));
  if(next.some(empty))return null;
  return {box:next,unique:norm<.99&&k.every((q,j)=>within(q,box[j]))};
}

// Independent flux enclosure. Use the two admittance ratios rather
// than subtracting reflected power from one as in the point estimate.
function transmission(a,b,ci,ct){
  const flux=scale(2*a*b,mul(ci,ct));
  const s=inv(sq(add(scale(a,ci),scale(b,ct))));
  const p=inv(sq(add(scale(a,ct),scale(b,ci))));
  return mul(flux,add(s,p));
}
const fifth=x=>mul(sq(sq(x)),x);
function beer(loss,distance){
  const x=scale(-loss,distance),a=mid(x);
  assert.ok(a<0&&a>-1.4);
  let term=1,y=1;
  for(let i=1;i<=22;i++){term*=a/i;y+=term;}
  const e=size(x)/2+2e-14;
  return [y-e,y+e];
}
function powerBounds({determinant:J,d,t,n2,ray},[x,y],L){
  const area=J[0]>0?J:scale(-1,J);
  const unit=inv(root(n2)),ci=scale(1/1.5,mul(d,unit)),ct=mul(t,unit);
  const tz=scale(1/1.5,L[2]);
  const pass=mul(transmission(1,1.5,pad(.8),tz),transmission(1.5,1,ci,ct));
  const fluxRange=scale(1.65*.8,mul(pass,inv(area)));
  const one=[1,1],eye=inv(root(sum(sq(x),sq(y),sq(pad(13.996)))));
  const view=mul(eye,sum(mul(x,ray[0]),mul(y,ray[1]),scale(13.996,ray[2])));
  const edge=sub(scale(.8,add(one,view)),pad(.5));
  const factor=u=>add(one,mul(edge,fifth(sub(one,u))));
  const diffuse=mul(factor(scale(13.996,eye)),factor(ray[2]));
  const color=scale(.82,mul(diffuse,fluxRange)),distance=scale(2,inv(tz));
  const rgbRange=[.62,.23,.035].map(k=>mul(color,beer(k,distance)));
  return {fluxRange,rgbRange};
}

function contribution(box,screen,seconds,L,phase){
  const map=enclose(box,L,phase),J=map.determinant;
  if(J[0]<=0&&J[1]>=0)return null;
  let p=forward(mid(box[0]),mid(box[1]),seconds);
  for(let i=0;i<3;i++){
    const [a,b]=screen.map((q,j)=>mid(q)-p.receiver[j]);
    const {dx,dy,exit,jacobian}=p;
    p=forward(exit[0]+(a*dy[1]-b*dy[0])/jacobian,
              exit[1]+(b*dx[0]-a*dx[1])/jacobian,seconds);
  }
  const {entry,exit,outgoing,distance,pass,jacobian}=p;
  const [x,y]=screen.map(mid),residual=hypot(p.receiver[0]-x,p.receiver[1]-y);
  if(residual>1e-11||!box.every(([a,b],i)=>exit[i]>=a&&exit[i]<=b)||
     jacobian<J[0]||jacobian>J[1])return null;
  const eye=hypot(x,y,13.996),cosVL=(x*outgoing[0]+y*outgoing[1]+13.996*outgoing[2])/eye;
  const edge=.8*(1+cosVL)-.5,diffuse=(1+edge*(1-13.996/eye)**5)*(1+edge*(1-outgoing[2])**5);
  // Equal areas at entry and exit. Both orientations contribute positively.
  const flux=1.65*.8*pass/abs(jacobian);
  const rgb=[.62,.23,.035].map(loss=>.82*diffuse*flux*Math.exp(-loss*distance));
  const {fluxRange,rgbRange}=powerBounds(map,screen,L);
  assert.ok(within([flux,flux],fluxRange));
  assert.ok(rgb.every((v,i)=>within([v,v],rgbRange[i])));
  return {entry,exit,outgoing,box,residual,jacobian,jacobianRange:J,flux,rgb,fluxRange,rgbRange};
}

// Global envelope for every possible exit satisfying the plane equation.
// At these times the incident y component is nonpositive. A beam entering
// a side cannot transmit through the upper z face (inside z=0.8/1.5 is
// below the critical cosine), nor reach the opposite x side in two metres.
// Parallel y-side exits lie at or below y=.31 and travel toward lower y.
// A flat-face entry cannot transmit through a side. Paths involving more
// reflections are outside the two-crossing model.
export function reference(x,y,width=320,seconds=0){
  const [px,py]=target(x,y,width);
  assert.ok(py>=.4&&py<=.66&&abs(px)<1.25&&seconds>=0&&seconds<=6);
  const screen=[pad(px),pad(py)],L=light(seconds),phase=scale(1.4,pad(seconds));
  const {delta}=refract(L,[-sx,sx],[-sy,sy]);
  const initial=screen.map((s,i)=>sub(s,delta[i]));
  const entrance=initial.map((q,i)=>sub(q,scale(2,mul(L[i],inv(L[2])))));
  const margin=min(...[initial,entrance].flatMap(([a,b])=>[a[0]-1.3,5.9-a[1],b[0]-.31,.89-b[1]]));
  // The bound uses the largest slope amplitude among all three panes.
  // Hence no neighbouring exit can account for a receiver in this crop.
  assert.ok(margin>0,'Global envelope touches a side of the Cobalt pane');
  const roots=[],unresolved=[];
  let boxes=0;
  function isolate(box,depth,known=false){
    if(++boxes>20000||depth>=60){unresolved.push(box);return;}
    const result=contract(box,screen,L,phase);
    if(!result){assert.ok(!known);return;}
    const next=result.box,unique=known||result.unique;
    const extent=max(...next.map(size));
    if(unique&&extent<1e-9){
      const p=contribution(next,screen,seconds,L,phase);
      if(p)roots.push(p);
      else unresolved.push(next);
      return;
    }
    if(unique||extent<.65*max(...box.map(size))){
      isolate(next,depth+1,unique);
      return;
    }
    const i=+(size(next[1])>size(next[0])),q=next[i],m=mid(q);
    for(const half of [[q[0],m],[m,q[1]]]){
      const child=[...next];child[i]=half;
      isolate(child,depth+1);
    }
  }
  isolate(initial,0);
  roots.sort((a,b)=>a.exit[0]-b.exit[0]);
  let separation=Infinity;
  for(let i=0;i<roots.length;i++)for(const p of roots.slice(0,i)){
    const q=roots[i];
    assert.ok(p.box.some((a,j)=>empty(intersect(a,q.box[j]))));
    separation=min(separation,hypot(p.exit[0]-q.exit[0],p.exit[1]-q.exit[1]));
  }
  const complete=unresolved.length===0;
  const degree=roots.reduce((n,p)=>n+Math.sign(p.jacobian),0);
  // The fixed-point map takes the global rectangle to its interior.
  if(complete)assert.equal(degree,1);
  const rgb=[0,1,2].map(j=>roots.reduce((s,p)=>s+p.rgb[j],0));
  const rgbRange=[0,1,2].map(j=>roots.reduce((s,p)=>add(s,p.rgbRange[j]),[0,0]));
  const flux=roots.reduce((s,p)=>s+p.flux,0);
  const fluxRange=roots.reduce((s,p)=>add(s,p.fluxRange),[0,0]);
  return {x,y,width,seconds,roots,rgb,flux,rgbRange,fluxRange,complete,degree,unresolved,margin,boxes,
    separation:roots.length>1?separation:null};
}

// Deterministic selection from geometry only. A negative-J hit is a
// candidate for isolation, never evidence by itself of a complete set.
function tickSeconds(t){
  let s=0;
  for(let i=0;i<t;i++)s=Math.fround(s+Math.fround(1/60));
  return s;
}
function reverseDigits(n,base){
  let scale=1,value=0;
  while(n){scale/=base;value+=(n%base)*scale;n=Math.floor(n/base);}
  return value;
}
function find(i,j,w,t){
  const seconds=tickSeconds(t),angle=.033*Math.sin(.52*seconds),h=w*9/16;
  const pitch=2*13.996*Math.tan(.05)/h;
  const x0=-pitch*w/2+(w*pitch/4)*i,y0=.4+.13*j;
  for(let k=1;k<=256;k++){
    let u=x0+(w*pitch/4)*reverseDigits(k,2)+3*Math.cos(angle);
    let v=y0+.13*reverseDigits(k,3)+3*Math.sin(angle);
    let p=forward(u,v,seconds);
    if(!(p.jacobian<0))continue;
    const x=Math.floor(w/2+p.receiver[0]/pitch),y=Math.floor(h/2-p.receiver[1]/pitch);
    const [a,b]=target(x,y,w);
    if(a<x0||a>=x0+w*pitch/4||b<y0||b>=y0+.13)continue;
    for(let n=0;n<12&&p.jacobian<0;n++){
      const r=a-p.receiver[0],s=b-p.receiver[1];
      if(Math.hypot(r,s)<1e-10)return {x,y,w,t,k};
      u+=(r*p.dy[1]-s*p.dy[0])/p.jacobian;
      v+=(s*p.dx[0]-r*p.dx[1])/p.jacobian;
      p=forward(u,v,seconds);
    }
  }
}
export function samples(){
  const out=[{x:511,y:29,w:640,t:0},{x:140,y:29,w:320,t:0}];
  const times=[0,20,37,63,87,111,135,29];
  for(let s=0;s<4;s++)for(let j=0;j<2;j++)for(let i=0;i<4;i++){
    const w=[320,640,1280,1920][s];
    let p;
    for(let b=0;b<8&&!p;b++)p=find(i,j,w,times[(s+4*j+i+b)%8]);
    if(p)out.push(p);
  }
  return out.map(p=>({...p,holdout:p.w===1280,seconds:tickSeconds(p.t)}));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  for(const {x,y,w,t,holdout,seconds} of samples()){
    const r=reference(x,y,w,seconds);
    console.log(JSON.stringify({w,t,x,y,holdout,complete:r.complete,unresolved:r.unresolved.length,
      count:r.roots.length,boxes:r.boxes,minimum:r.roots.reduce((s,p)=>min(s,abs(p.jacobian)),Infinity),rgb:r.rgb}));
  }
}
