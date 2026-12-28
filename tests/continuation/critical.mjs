// Independent CPU certificate for nearly singular Triptych paths.
// Work in intervals of first-order jets in exit coordinates. No rendered
// positions, search seeds or flux estimates enter the isolation.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {forward,target} from '../triptych-reference.mjs';

const {min,max,abs,sqrt}=Math;
const mid=([lo,hi])=>(lo+hi)/2,span=([lo,hi])=>hi-lo,mag=([lo,hi])=>max(abs(lo),abs(hi));
const plus=([l,h],[a,b])=>guard(l+a,h+b);
const times=([l,h],[a,b])=>guard(min(l*a,l*b,h*a,h*b),max(l*a,l*b,h*a,h*b));
const neg=([l,h])=>[-h,-l];
const scalar=(s,a)=>times([s,s],a);
const width=box=>max(...box.map(span));
function guard(lo,hi=lo){
  const e=8*Number.EPSILON*(1+max(abs(lo),abs(hi)));
  return [lo-e,hi+e];
}
function reciprocal([l,h]){
  assert.ok(l>0);
  return guard(1/h,1/l);
}

// Each jet stores [value, d/dx, d/dy]. Unary chain rule for trig,
// reciprocal and square root. All three components are intervals.
const jet=(v,j)=>[v,[+(j===0),+(j===0)],[+(j===1),+(j===1)]];
const num=v=>jet(guard(v));
const scale=(s,u)=>u.map(a=>scalar(s,a));
const add=(...terms)=>terms.reduce((u,v)=>u.map((a,i)=>plus(a,v[i])));
const mul=(u,v)=>[times(u[0],v[0]),...[1,2].map(j=>plus(times(u[j],v[0]),times(u[0],v[j])))];
const square=u=>mul(u,u);
const chain=(v,s,u)=>[v,times(s,u[1]),times(s,u[2])];
function inv(u){
  const v=reciprocal(u[0]);
  return chain(v,neg(times(v,v)),u);
}
function root(u){
  const [l,h]=u[0],v=guard(sqrt(l),sqrt(h));
  return chain(v,scalar(.5,reciprocal(v)),u);
}
function trig(u){
  // Reduce the midpoint to ±pi/4. Taylor through degree 18 has
  // remainder <1e-17. Include reduction/rounding and slope <= 1.
  const x=mid(u[0]),k=Math.round(x/(Math.PI/2)),r=x-k*(Math.PI/2);
  assert.ok(abs(x)<128);
  let s=0,c=1,p=1;
  for(let j=1;j<=18;j++){
    p*=r/j;
    if(j%2)s+=j%4===1?p:-p;
    else c+=j%4===0?p:-p;
  }
  const a=(k%4+4)%4,f=[s,c,-s,-c,s],e=span(u[0])/2+2e-13;
  const [sn,cs]=[a,a+1].map(i=>[max(-1,f[i]-e),min(1,f[i]+e)]);
  return [chain(sn,cs,u),chain(cs,neg(sn),u)];
}

function slopes(box,t){
  const x=add(jet(box[0],0),num(-3.6)),y=add(jet(box[1],1),num(-.6));
  const arg=(a,b,c)=>add(scale(a,x),scale(b,y),scale(c,t));
  const sin=z=>trig(z)[0],cos=z=>trig(z)[1];
  const a=add(arg(16,2,.81),scale(1.25,sin(arg(2.1,6.2,.41))),scale(.72,sin(arg(-3.4,5.7,-.64))));
  const b=add(arg(-2.8,23,-.79),scale(1.2,cos(arg(7.8,-1.5,-.25))),scale(.59,sin(arg(7.9,3.25,.37))));
  return [scale(.01184,sin(a)),scale(.01312,sin(b))];
}
function trace([x,y,z],[u,v]){
  // Snell in unnormalized normal coordinates. Exclude total internal
  // reflection and parallel exit using the positive square root and inv.
  const d=add(z,mul(u,x),mul(v,y)),n=add(num(1),square(u),square(v));
  const t=root(add(square(d),scale(-1.25,n))),b=scale(-1.25,inv(add(d,t)));
  const ray=[add(x,mul(b,u)),add(y,mul(b,v)),add(z,b)],reach=scale(4,inv(ray[2]));
  return {delta:ray.slice(0,2).map(q=>mul(q,reach)),ray,d,n,t};
}

function isolate(initial,map,refine){
  let boxes=0;
  const roots=[];
  function visit(box,unique=false,depth=0){
    assert.ok(++boxes<4000&&depth<64,'incomplete isolation');
    const {delta}=map(box),m=box.map(mid);
    const J=delta.map((q,i)=>q.slice(1).map((r,j)=>plus(r,i===j?[1,1]:[0,0])));
    const [a,b,c,d]=J.flat().map(mid),det=a*d-b*c;
    if(abs(det)>1e-12){
      // The interval image of q -> q - C F(q) contains every root.
      // A strict interior contraction proves one root in the whole box.
      const f=map(m.map(v=>[v,v])).f;
      let norm=0;
      const K=[[d/det,-b/det],[-c/det,a/det]].map(([u,v],i)=>{
        const apply=(p,q)=>plus(scalar(u,p),scalar(v,q));
        let r=plus([m[i],m[i]],neg(apply(...f))),row=0;
        for(let j=0;j<2;j++){
          const g=plus(i===j?[1,1]:[0,0],neg(apply(J[0][j],J[1][j])));
          row+=mag(g);
          r=plus(r,times(g,plus(box[j],[-m[j],-m[j]])));
        }
        norm=max(norm,row);
        return r;
      });
      const next=K.map(([l,h],i)=>[max(l,box[i][0]),min(h,box[i][1])]);
      if(next.some(q=>span(q)<0)){assert.ok(!unique);return;}
      unique ||= norm<.95&&K.every(([l,h],i)=>l>box[i][0]&&h<box[i][1]);
      if(unique&&width(box)<1e-8){
        const determinant=plus(times(J[0][0],J[1][1]),neg(times(J[0][1],J[1][0])));
        if(refine&&span(determinant)>5e-5*abs(mid(determinant))&&width(next)<.9*width(box))
          return visit(next,unique,depth+1);
        assert.ok(determinant[0]*determinant[1]>0);
        roots.push({box,determinant});
        return;
      }
      if(unique||width(next)<.7*width(box))return visit(next,unique,depth+1);
      box=next;
    }
    assert.ok(!unique&&width(box)>1e-12,'singular root');
    const i=+(span(box[1])>span(box[0])),q=box[i];
    for(const half of [[q[0],mid(q)],[mid(q),q[1]]]){
      const child=box.slice();
      child[i]=half;
      visit(child,false,depth+1);
    }
  }
  visit(initial);
  return {boxes,roots};
}

// Unpolarized Fresnel power. Both orientations map positive energy.
// Evaluate the two surface losses, absorption and diffuse term on the
// entire certified root box, not just on the representative point.
function transmission(a,b,i,t){
  const ratio=(u,v)=>square(mul(add(u,scale(-1,v)),inv(add(u,v))));
  return add(num(1),scale(-.5,add(ratio(scale(a,i),scale(b,t)),ratio(scale(b,i),scale(a,t)))));
}
function beer(x){
  assert.ok(x[0][0]>-1.5&&x[0][1]<0);
  let sum=num(1);
  for(let i=22;i>=1;i--)sum=add(num(1),scale(1/i,mul(x,sum)));
  // exp on [-1.5,0]. The first omitted term is below 5e-19.
  return add(sum,jet([-5e-19,5e-19]));
}
function radiance({ray,d,n,t},screen,L,J){
  const unit=inv(root(n)),ci=scale(1/1.5,mul(d,unit)),ct=mul(t,unit);
  const tz=scale(1/1.5,L[2]);
  const pass=mul(transmission(1,1.5,num(.8),tz),transmission(1.5,1,ci,ct));
  const area=jet(J[0]>0?J:neg(J)),power=scale(1.65*.8*.82,mul(pass,inv(area)));
  const p=[...screen.map(q=>jet(q)),num(13.996)],eye=inv(root(add(...p.map(square))));
  const view=mul(eye,add(...p.map((q,i)=>mul(q,ray[i])))),edge=add(num(.3),scale(.8,view));
  function diffuse(u){
    const v=add(num(1),scale(-1,u));
    return add(num(1),mul(edge,mul(v,square(square(v)))));
  }
  const color=mul(power,mul(diffuse(mul(p[2],eye)),diffuse(ray[2])));
  return [.62,.23,.035].map(loss=>mul(color,beer(scale(-2*loss,inv(tz))))[0]);
}

export function probe(x,y,w,t){
  assert.ok(Number.isInteger(t)&&t>=0&&t<=360);
  assert.ok([x,y,w].every(Number.isInteger)&&x>=0&&x<w&&y>=0&&y<w*9/16);
  let seconds=0;
  for(let i=0;i<t;i++)seconds=Math.fround(seconds+Math.fround(1/60));
  const result=probeAt(x,y,w,seconds,t);
  assert.ok(result.rgbRange.every(q=>span(q)<1e-4*mid(q)));
  return result;
}
// A reversed simulation can reach a neighboring f32 phase at the same
// nominal tick. Use its exact represented value for the optical reference.
export function probeAt(x,y,w,seconds,t=null){
  assert.ok(Number.isFinite(seconds)&&seconds>=0&&seconds<=6.001);
  assert.ok([x,y,w].every(Number.isInteger)&&x>=0&&x<w&&y>=0&&y<w*9/16);
  const [px,py]=target(x,y,w),screen=[guard(px),guard(py)];
  const [s,c]=trig(scale(.033,trig(scale(.52,num(seconds)))[0]));
  const L=[scale(-.6,c),scale(-.6,s),root(num(1.89))],phase=scale(1.4,num(seconds));
  const map=box=>{
    const p=trace(L,slopes(box,phase));
    return {...p,f:p.delta.map(([v],i)=>plus(plus(box[i],v),neg(screen[i])))};
  };
  // Cobalt has the largest possible slopes of all three panes. The
  // global inverse image and its entrance projection must both lie
  // strictly inside its aperture. Since py > .31 and sunlight descends,
  // lower side exits cannot contribute and direct rays meet Cobalt.
  const global=trace(L,[jet([-.011841,.011841]),jet([-.013121,.013121])]);
  const initial=screen.map((q,i)=>plus(q,neg(global.delta[i][0])));
  const entry=initial.map((q,i)=>plus(q,scale(-2,mul(L[i],inv(L[2])))[0]));
  const margin=min(...[initial,entry].flatMap(([[a,b],[c,d]])=>[a-1.3,5.9-b,c-.31,.89-d]));
  assert.ok(py>.31&&seconds<=6.001&&margin>1e-6);
  const {boxes,roots}=isolate(initial,map,t===null);
  assert.equal(roots.reduce((d,r)=>d+Math.sign(r.determinant[0]),0),1);
  for(const [i,r] of roots.entries()){
    for(const prev of roots.slice(0,i)){
      assert.ok(r.box.some(([a,b],j)=>a>prev.box[j][1]||b<prev.box[j][0]));
    }
    const f=forward(...r.box.map(mid),seconds);
    r.exit=f.exit;
    r.residual=Math.hypot(f.receiver[0]-px,f.receiver[1]-py);
    assert.ok(r.residual<1e-10&&r.determinant[0]<=f.jacobian&&f.jacobian<=r.determinant[1]);
    r.rgbRange=radiance(map(r.box),screen,L,r.determinant);
  }
  const rgbRange=[0,1,2].map(i=>roots.map(r=>r.rgbRange[i]).reduce(plus));
  // Retain both endpoints even when the envelope is too wide to classify.
  // The original tick-based corpus additionally requires narrow intervals.
  assert.ok(rgbRange.every(([l,h])=>l>0&&Number.isFinite(h)&&l<=h));
  return {x,y,w,t,seconds,margin,boxes,roots,rgbRange,rgb:rgbRange.map(mid)};
}

export function critical(){
  return [probe(513,33,1280,63),probe(1473,202,1920,29)];
}
export function seams(){
  return [probe(791,135,960,30),probe(792,144,960,60),probe(777,147,960,60)];
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const rows=[...critical(),...seams()];
  assert.deepEqual(rows.map(q=>q.roots.length),[1,1,1,1,3]);
  for(const row of rows)console.log(JSON.stringify(row));
}
