// Independent CPU reference for the fixed Triptych apparatus. Directions
// follow sunlight toward the receiver. All lengths are world coordinates.
// Neither the shader, a fitted chart, nor a GPU answer enters this check.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {pad,add,sub,mul,scale,mid} from '../projection/cert/optics.mjs';
import {forward,target} from '../triptych-reference.mjs';

const {min,max,abs}=Math;
const pane=[[1.3,5.9],[.31,.89]],search=[[1.68,4.32],[.31,.89]];
const slopes=[[-.011841,.011841],[-.013121,.013121]];
const square=a=>mul(a,a);
const sqrt=([a,b])=>{assert.ok(a>0);return pad(Math.sqrt(a),Math.sqrt(b));};
const inverse=([a,b])=>{assert.ok(a>0);return pad(1/b,1/a);};
const margin=(b,rect)=>min(...b.map(([l,h],i)=>min(l-rect[i][0],rect[i][1]-h)));
const inside=sqrt(pad(1.89));

// The flat entry face preserves the transverse optical momentum L.
// Outgoing unit direction D = (L,inside) + beta * (sx,sy,1).
// Solve the quadratic on the forward branch, then travel 4 / D.z.
function displacement(L,[u,v]){
  const d=add(inside,add(mul(L[0],u),mul(L[1],v)));
  const n=add(pad(1),add(square(u),square(v)));
  const discriminant=sub(square(d),scale(1.25,n));
  const beta=scale(-1.25,inverse(add(d,sqrt(discriminant))));
  const dz=add(inside,beta),reach=scale(4,inverse(dz));
  const delta=[u,v].map((s,i)=>mul(reach,add(L[i],mul(beta,s))));
  return {delta,discriminant,dz};
}
const entryAt=(Q,L)=>Q.map((q,i)=>sub(q,scale(2,mul(L[i],inverse(inside)))));

// Sufficient conditions for using the Cobalt z-face solution ALONE.
// Two transmissions, no internal bounce, no added occluders, point sun.
// This only proves geometric coverage. It cannot certify GPU rounding,
// completeness of an inverse, energy, masking, or clock synchronization.
// The angle sign selects which y wall can emit a parallel side ray.
// sin(a) <= a and cos(a) >= 1-a²/2 for 0 <= a <= .033.
export function aperture({x=1.25,lo=.4,hi=.66,reverse=false,guard=0}={}){
  assert.ok(x>0&&lo<hi&&guard>=0);
  const P=[pad(-x-guard,x+guard),pad(lo-guard,hi+guard)];
  const L=[pad(-.6,-.6*(1-.033**2/2)),scale(reverse?1:-1,pad(0,.6*.033))];
  const {delta,discriminant,dz}=displacement(L,slopes);
  // The same slope envelope covers Amber and Jade. If all possible
  // exits lie inside Cobalt, neither other z face can contribute.
  const exit=P.map((p,i)=>sub(p,delta[i])),entry=entryAt(exit,L);
  const straight=z=>P.map((p,i)=>sub(p,scale((12-z)/.8,L[i])));
  // At a mixed pair of faces the internal cosine stays below the
  // critical cosine. The tilted z face adds at most the slope norm.
  const critical=sqrt(pad(1-1/2.25))[0];
  const tilt=sqrt(add(square(pad(slopes[0][1])),square(pad(slopes[1][1]))))[1];
  const mixedCosine=pad(max(.6/1.5,.8/1.5+tilt))[1];
  const xTransit=scale(4.6*.8,inverse(sqrt(pad(1.25+.6*.6))))[0];
  // An x-to-x traversal needs more z distance than the pane thickness.
  // y-to-y paths leave the lower wall travelling down, or the upper
  // wall travelling up. A ray from Jade can advance by at most 6 tan y.
  const sideMax=reverse?pad(.29+6*.6*.033/.8)[1]:.31;
  const sideMin=reverse ? .89 : Infinity;
  const gaps={
    aperture:min(margin(exit,pane),margin(entry,pane)),
    search:margin(exit,search),
    directBlocked:min(margin(straight(6),pane),margin(straight(8),pane)),
    totalInternalReflection:critical-mixedCosine,
    xSide:xTransit-2,
    ySide:min(P[1][0]-sideMax,sideMin-P[1][1]),
    // Reverse the incident segment from z=6 to the mirror. The camera
    // ray reflected by the mirror must stay left of every sheet at z=8.
    sunClearsMirror:sub(entry[0],scale(6/.8,L[0]))[0]-1,
    viewClearsGlass:1.3-scale(9.996/13.996,P[0])[1],
    mirror:margin(P.map(p=>scale(2/13.996,p)),[[-1,1],[-.6,.6]]),
    plaster:margin(P,[[-3.6,3.6],[-2.2,2.2]])
  };
  return {safe:Object.values(gaps).every(g=>g>0),P,exit,entry,discriminant,dz,gaps};
}

// Enclose an argument interval by a degree-18 series at its midpoint
// and the unit Lipschitz bound. For |a| < 128 the 5e-13 allowance covers
// quadrant reduction, rounding and the omitted Taylor tail.
function trig(a){
  const x=mid(a),k=Math.round(x/(Math.PI/2)),r=x-k*Math.PI/2;
  assert.ok(abs(x)<128&&abs(r)<.786);
  let s=0,c=1,p=1;
  for(let j=1;j<=18;j++){
    p*=r/j;
    if(j%2)s+=j%4===1?p:-p;
    else c+=j%4===0?p:-p;
  }
  const q=(k%4+4)%4,e=(a[1]-a[0])/2+5e-13;
  return [s,c,-s,-c,s].slice(q,q+2).map(v=>pad(v-e,v+e));
}
function wave([u,v],t){
  const x=sub(u,pad(3.6)),y=sub(v,pad(.6));
  const arg=(a,b,c)=>add(add(scale(a,x),scale(b,y)),scale(c,t));
  const a=add(arg(16,2,.81),add(scale(1.25,trig(arg(2.1,6.2,.41))[0]),scale(.72,trig(arg(-3.4,5.7,-.64))[0])));
  const b=add(arg(-2.8,23,-.79),add(scale(1.2,trig(arg(7.8,-1.5,-.25))[1]),scale(.59,trig(arg(7.9,3.25,.37))[0])));
  return [scale(.01184,trig(a)[0]),scale(.01312,trig(b)[0])];
}

// Reverse playback from the initial frame. Prove existence of an
// unphysical solution of the UNCLIPPED exit map by Poincare-Miranda.
// Newton merely selects a small rectangle. Strict opposite signs of
// the preconditioned residual on each pair of complete faces certify
// a zero inside, independently of how the centre was chosen.
export function reverseCounterexample(){
  let t=0;
  for(let i=0;i<181;i++)t=Math.fround(t-Math.fround(1/60));
  const pixel=[1640,231,1920],P=target(...pixel).slice(0,2);
  const angle=scale(.033,trig(scale(.52,pad(t)))[0]);
  assert.ok(angle[1]<0);
  const [s,c]=trig(angle),L=[scale(-.6,c),scale(-.6,s)];
  let [u,v]=P.map((p,i)=>p-5*mid(L[i]));
  for(let i=0;i<8;i++){
    const {receiver,dx,dy,jacobian:J}=forward(u,v,t);
    const x=P[0]-receiver[0],y=P[1]-receiver[1];
    u+=(x*dy[1]-y*dy[0])/J;
    v+=(y*dx[0]-x*dx[1])/J;
  }
  const {receiver,dx,dy,jacobian}=forward(u,v,t);
  const C=[[dy[1],-dy[0]],[-dx[1],dx[0]]];
  assert.ok(C[0][0]*C[1][1]-C[0][1]*C[1][0]>.6);
  const box=[u,v].map(x=>pad(x-1e-5,x+1e-5)),entry=entryAt(box,L);
  assert.ok(margin(box,pane)>0&&margin(box,search)>0&&entry[1][1]<pane[1][0]);
  const times=scale(1.4,pad(t));
  const sides=[];
  for(let i=0;i<2;i++)for(let j=0;j<2;j++){
    const [a,b]=box[1-i],at=k=>k===32?b:a+(b-a)*k/32;
    let gap=Infinity;
    for(let k=0;k<32;k++){
      const face=[];
      face[i]=pad(box[i][j]);
      face[1-i]=pad(at(k),at(k+1));
      const {delta}=displacement(L,wave(face,times));
      const r=face.map((q,m)=>sub(add(q,delta[m]),pad(P[m]-1e-12,P[m]+1e-12)));
      const h=add(scale(C[i][0],r[0]),scale(C[i][1],r[1]));
      gap=min(gap,j?h[0]:-h[1]);
    }
    assert.ok(gap>0,'Could not certify a sign on the whole face');
    sides.push(gap);
  }
  const residual=Math.hypot(receiver[0]-P[0],receiver[1]-P[1]);
  assert.ok(residual<1e-11);
  return {pixel,t,P,angle,box,entry,sides,residual,jacobian};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const forward=aperture({guard:4e-6}),negative=aperture({reverse:true});
  const narrow=aperture({reverse:true,lo:.48,guard:4e-6});
  assert.ok(forward.safe&&!negative.safe&&narrow.safe);
  console.log(JSON.stringify({forward,negative,narrow,witness:reverseCounterexample()},null,2));
}
