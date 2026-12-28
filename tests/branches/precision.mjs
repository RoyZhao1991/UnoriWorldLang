// Explicit f32 arithmetic experiments. Trig uses Math + final fround.
// These are CPU error probes, never GPU throughput or accuracy claims.
import {forward} from '../triptych-reference.mjs';
const {fround:f,abs,hypot}=Math;
const add=(a,b)=>f(f(a)+f(b)),mul=(a,b)=>f(f(a)*f(b)),div=(a,b)=>f(f(a)/f(b));
const sin=a=>f(Math.sin(f(a))),cos=a=>f(Math.cos(f(a)));
const linear=(i,j,k,x,y,z)=>add(add(mul(i,x),mul(j,y)),mul(k,z));
export function single(p,seconds,local){
  const phase=mul(1.4,seconds),a=.033*Math.sin(.52*seconds);
  const Lx=f(-.6*Math.cos(a)),Ly=f(-.6*Math.sin(a)),Lz=f(Math.sqrt(1.89));
  const bx=local?p[0]+3*Math.cos(a):0,by=local?p[1]+3*Math.sin(a):0;
  // Pre-split the flat-path origin. local uses a double CPU setup and
  // is an optimistic precision model for float domain reduction.
  const baseX=f(bx-3.6),baseY=f(by-.6);
  function field(s,t){
    const x=add(s,baseX),y=add(t,baseY);
    const arg=(i,j,k)=>linear(i,j,k,x,y,phase);
    const u=arg(2.1,6.2,.41),v=arg(-3.4,5.7,-.64),w=arg(7.8,-1.5,-.25),z=arg(7.9,3.25,.37);
    const a=add(add(arg(16,2,.81),mul(1.25,sin(u))),mul(.72,sin(v)));
    const b=add(add(arg(-2.8,23,-.79),mul(1.2,cos(w))),mul(.59,sin(z)));
    const U=mul(.01184,sin(a)),V=mul(.01312,sin(b));
    const grad=(i,j,k,r,s,l)=>mul(l,add(add(i,mul(j,r)),mul(k,s)));
    const ux=grad(16,1.25*2.1,-.72*3.4,cos(u),cos(v),mul(.01184,cos(a)));
    const uy=grad(2,1.25*6.2,.72*5.7,cos(u),cos(v),mul(.01184,cos(a)));
    const vx=grad(-2.8,-1.2*7.8,.59*7.9,sin(w),cos(z),mul(.01312,cos(b)));
    const vy=grad(23,1.2*1.5,.59*3.25,sin(w),cos(z),mul(.01312,cos(b)));
    const q=add(mul(Lx,U),mul(Ly,V)),l=add(mul(U,U),mul(V,V)),n=add(1,l);
    const d=add(Lz,q),h=f(Math.sqrt(add(mul(d,d),-mul(1.25,n)))),B=div(-1.25,add(d,h));
    const rx=add(Lx,mul(B,U)),ry=add(Ly,mul(B,V));
    let rz,X,Y;
    if(local){
      const B0=f(.8-Math.sqrt(1.89));
      // q(B0) = |slope|² B0² + 2 B0 Lxy.slope for q(B)=n B² +2 d B +1.25.
      // Use q(B0)/(2d+n(B+B0)) instead of subtracting two nearly equal terms.
      const delta=div(-mul(B0,add(mul(B0,l),mul(2,q))),add(mul(2,d),mul(n,add(B,B0))));
      rz=add(.8,delta);
      const residual=(r,m,L)=>add(r,mul(div(4,rz),add(mul(B,m),-mul(div(L,.8),delta))));
      X=residual(s,U,Lx);Y=residual(t,V,Ly);
    }else{
      rz=add(Lz,B);
      X=add(add(s,mul(div(4,rz),rx)),-p[0]);
      Y=add(add(t,mul(div(4,rz),ry)),-p[1]);
    }
    const reach=div(4,rz),factor=div(-B,h),fx=mul(factor,rx),fy=mul(factor,ry);
    const du=add(U,-div(rx,rz)),dv=add(V,-div(ry,rz));
    const a00=mul(reach,add(B,mul(du,fx))),a01=mul(reach,mul(du,fy));
    const a10=mul(reach,mul(dv,fx)),a11=mul(reach,add(B,mul(dv,fy)));
    const A=add(1,add(mul(a00,ux),mul(a01,vx))),C=add(mul(a00,uy),mul(a01,vy));
    const D=add(1,add(mul(a10,uy),mul(a11,vy))),B1=add(mul(a10,ux),mul(a11,vx));
    const J=add(mul(A,D),-mul(C,B1));
    return {X,Y,A,B:B1,C,D,J};
  }
  return function solve(seed){
    let u=f(seed[0]-bx),v=f(seed[1]-by),best;
    for(let j=0;j<=7;j++){
      const {X,Y,A,B,C,D,J}=field(u,v),e=hypot(X,Y);
      if(!best||e<best.e)best={u:bx+u,v:by+v,e,J};
      if(!J||!e)break;
      const a=add(u,-div(add(mul(X,D),-mul(Y,C)),J));
      const b=add(v,-div(add(mul(Y,A),-mul(X,B)),J));
      if(a===u&&b===v)break;
      u=a;v=b;
    }
    const p=forward(best.u,best.v,seconds);
    // Use exact transmission evaluated at the returned position, isolating
    // the error of the solve and determinant from the final shading.
    return {...p,u:best.u,v:best.v,jacobian:best.J};
  };
}
export function rgb(roots,[x,y]){
  const sum=[0,0,0],eye=hypot(x,y,13.996);
  for(const {outgoing:[a,b,c],jacobian,pass,distance} of roots){
    const e=.8*(1+(x*a+y*b+13.996*c)/eye)-.5;
    const power=.82*(1+e*(1-13.996/eye)**5)*(1+e*(1-c)**5)*1.65*.8*pass/abs(jacobian);
    for(const [k,loss] of [.62,.23,.035].entries())sum[k]+=power*Math.exp(-loss*distance);
  }
  return sum;
}
