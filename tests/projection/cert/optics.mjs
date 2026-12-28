// Conservative intervals for the Cobalt two-crossing map and cubic control.
// Arithmetic guard and Taylor domains as in tests/fold-flux-reference.mjs.
import assert from 'node:assert/strict';
const {min,max,abs,sqrt}=Math;
export const mid=([a,b])=>(a+b)*.5;
export const mag=([a,b])=>max(abs(a),abs(b));
export function pad(a,b=a){
  const e=8*Number.EPSILON*(1+max(abs(a),abs(b)));
  return [a-e,b+e];
}
export const add=([a,b],[c,d])=>pad(a+c,b+d);
export const sub=([a,b],[c,d])=>pad(a-d,b-c);
export const scale=(n,[a,b])=>n<0?pad(n*b,n*a):pad(n*a,n*b);
export function mul([a,b],[c,d]){
  const p=a*c,q=b*d,r=a*d,s=b*c;
  return pad(min(p,q,r,s),max(p,q,r,s));
}
const inv=([a,b])=>{assert.ok(a>0);return pad(1/b,1/a);};
const root=([a,b])=>{assert.ok(a>0);return pad(sqrt(a),sqrt(b));};
const sq=a=>mul(a,a);
function trig([a,b]){
  const x=(a+b)*.5,k=Math.round(x/(Math.PI/2)),r=x-k*(Math.PI/2);
  assert.ok(abs(x)<128);
  let s=0,c=1,p=1;
  for(let j=1;j<=18;j++){
    p*=r/j;
    if(j%2)s+=j%4===1?p:-p;
    else c+=j%4===0?p:-p;
  }
  const q=(k%4+4)%4,f=[s,c,-s,-c,s],h=(b-a)*.5;
  function bound(x,dx){
    const e=min(h,h*(abs(dx)+h*.5+5e-13))+5e-13;
    return [max(-1,x-e),min(1,x+e)];
  }
  return [bound(f[q],f[q+1]),bound(f[q+1],f[q])];
}
export function cobalt(seconds){
  assert.ok(seconds>=0&&seconds<=6.001);
  const [s,c]=trig(scale(.033,trig(scale(.52,pad(seconds)))[0]));
  const lx=scale(-.6,c),ly=scale(-.6,s),lz=root(pad(1.89)),phase=scale(1.4,pad(seconds));
  const shift=[lx,ly].map(q=>scale(2,mul(q,inv(lz))));
  function optics(u,v){
    const d=add(lz,add(mul(lx,u),mul(ly,v))),n=add([1,1],add(sq(u),sq(v)));
    const t=root(sub(sq(d),scale(1.25,n))),b=scale(-1.25,inv(add(d,t)));
    const rx=add(lx,mul(b,u)),ry=add(ly,mul(b,v)),rz=add(lz,b),r=scale(4,inv(rz));
    return {dx:mul(r,rx),dy:mul(r,ry),rx,ry,t,b,r};
  }
  const envelope=optics([-.011841,.011841],[-.013121,.013121]);
  // Receiver ray is blocked by Cobalt, no neighboring pane or lower
  // side can reach py>.31. For every slope in the global envelope the
  // entire fixed-point image (p - delta) must stay inside our domain.
  const domain=[1.68,4.32,.31,.89+shift[1][0]-1e-9];
  const [u0,u1,v0,v1]=domain;
  const coverage=[u0+envelope.dx[1]+1e-8,u1+envelope.dx[0]-1e-8,
    max(.31,v0+envelope.dy[1]+1e-8),v1+envelope.dy[0]-1e-8];
  function image([u0,u1,v0,v1]){
    const U=pad(u0,u1),V=pad(v0,v1);
    const x=sub(U,pad(3.6)),y=sub(V,pad(.6));
    const arg=(i,j,k)=>add(add(scale(i,x),scale(j,y)),scale(k,phase));
    const [s1,c1]=trig(arg(2.1,6.2,.41)),[s2,c2]=trig(arg(-3.4,5.7,-.64));
    const [s3,c3]=trig(arg(7.8,-1.5,-.25)),[s4,c4]=trig(arg(7.9,3.25,.37));
    const [s5,c5]=trig(add(arg(16,2,.81),add(scale(1.25,s1),scale(.72,s2))));
    const [s6,c6]=trig(add(arg(-2.8,23,-.79),add(scale(1.2,c3),scale(.59,s4))));
    const u=scale(.01184,s5),v=scale(.01312,s6);
    const {dx,dy,rx,ry,t,b,r}=optics(u,v);
    const db=scale(-1,mul(b,inv(t)));
    const bx=mul(db,rx),by=mul(db,ry);
    const h=sub(u,scale(.25,dx)),k=sub(v,scale(.25,dy));
    const A=mul(r,add(b,mul(h,bx))),B=mul(r,mul(h,by));
    const C=mul(r,mul(k,bx)),D=mul(r,add(b,mul(k,by)));
    function grad(a,i,j,c,d,p){
      return scale(p,mul(d,add(pad(a),add(scale(i,c[0]),scale(j,c[1])))));
    }
    const ux=grad(16,1.25*2.1,-.72*3.4,[c1,c2],c5,.01184);
    const uy=grad(2,1.25*6.2,.72*5.7,[c1,c2],c5,.01184);
    const vx=grad(-2.8,-1.2*7.8,.59*7.9,[s3,c4],c6,.01312);
    const vy=grad(23,1.2*1.5,.59*3.25,[s3,c4],c6,.01312);
    const a=add([1,1],add(mul(A,ux),mul(B,vx))),d=add([1,1],add(mul(C,uy),mul(D,vy)));
    const b1=add(mul(A,uy),mul(B,vy)),c=add(mul(C,ux),mul(D,vx));
    return {J:[a,b1,c,d],X:add(U,dx),Y:add(V,dy)};
  }
  return {domain,coverage,image};
}
export function cubic(){
  const domain=[-2,2,-1,1],coverage=[-6,6,-1,1];
  function image([u0,u1,v0,v1]){
    const x=pad(u0,u1),y=pad(v0,v1);
    return {J:[sub(scale(3,sq(x)),[1,1]),[0,0],[0,0],[1,1]],X:sub(mul(sq(x),x),x),Y:y};
  }
  return {domain,coverage,image};
}
