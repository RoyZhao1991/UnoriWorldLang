// Closed-form forward solution of the two-interface caustic. The math has
// no renderer, shader, finite-seed search or dependence on captured pixels.
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';

export const entry=fileURLToPath(new URL('../../acceptance/07/refraction/caustic.wl',import.meta.url));
export const radii={KeyN:.04,KeyW:.64,KeyT:.012,KeyF:.004};
export const rotations={KeyH:0,KeyD:30,KeyV:90,KeyQ:-45};
export const pixel=(width=320)=>[width/2,width*9/32-1];
const cut=[0,-1,.2,.8],eta=1.5,tx=-.6/eta,tz=Math.sqrt(1-tx*tx);
const distance=2/tz,move=-tx*distance;
export function source(budget=9){
  assert.ok(budget===9||budget===16);
  return readFileSync(entry,'utf8').replace('raySunPaths:9','raySunPaths:'+budget);
}

// At z=8, t=(q-3)/a. At z=12 the local x coordinate divided by a is
//   f(t) = (t+1)(t-.2)(t-.8)/(t²+.48).
// f(t)=p reduces to t³-p t²-.84t+.16-.48p=0. Solve the depressed
// cubic in double precision. The separated brackets certify all roots.
export function roots(p){
  assert.ok(Math.abs(p)<=.135,'Use Q for the two tightest spans at the standard probe pixel');
  const h=Math.sqrt((.84+p*p/3)/3),theta=Math.acos((.76*p+2*p**3/27-.16)/(2*h**3))/3;
  const t=[0,1,2].map(i=>2*h*Math.cos(theta-i*2*Math.PI/3)+p/3).sort((a,b)=>a-b);
  assert.ok(t[0]>-1.2&&t[0]<-.8&&t[1]>0&&t[1]<.4&&t[2]>.52&&t[2]<1);
  return t;
}
function transmit(n,m,ci,ct){
  const s=(n*ci-m*ct)/(n*ci+m*ct),p=(n*ct-m*ci)/(n*ct+m*ci);
  return 1-(s*s+p*p)/2;
}
// For each branch the exit direction is fixed by the receiver, not by
// evaluating the authored normal. The required surface normal conserves
// tangential optical momentum. Air and glass absorption are not conflated.
export function paths(x,y,{width=320,radius=.04,angle=0,stop=0}={}){
  assert.ok(radius>=.00399&&radius<.641&&Number.isInteger(stop)&&stop>=0&&stop<=3);
  const height=width*9/16,pitch=2*13.996*Math.tan(.05)/height;
  const sx=(x+.5-width/2)*pitch,sy=(height/2-y-.5)*pitch;
  const a=angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const localX=c*sx+s*sy,localY=c*sy-s*sx;
  assert.ok(Math.abs(localY)<.25);
  const xyz=(q,v,z)=>[c*q-s*v,s*q+c*v,z];
  const eye=Math.hypot(sx,sy,13.996),nv=13.996/eye;
  const ts=roots(localX/radius);
  return ts.map((t,i)=>{
    const u=radius*t,q=3+u,dx=localX-q;
    const length=Math.hypot(dx,4),rx=dx/length,rz=4/length;
    const nx=eta*tx-rx,nz=eta*tz-rz,len=Math.hypot(nx,nz);
    const ci=(tx*nx+tz*nz)/len,ct=(rx*nx+rz*nz)/len;
    const pass=transmit(1,eta,.8,tz)*transmit(eta,1,ci,ct);
    // At a zero, the cubic derivative is the product of the other two
    // root distances. Transverse magnification is one on every branch.
    const jacobian=(t-ts[(i+1)%3])*(t-ts[(i+2)%3])/(t*t+.48);
    const gain=.8/(rz*Math.abs(jacobian)),flux=.45*pass*gain*rz;
    const edge=.8*(1+(localX*rx+13.996*rz)/eye)-.5;
    const diffuse=(1+edge*(1-nv)**5)*(1+edge*(1-rz)**5);
    const rgb=[.04,.08,.16].map((loss,j)=>(.5+.1*j)*flux*diffuse*Math.exp(-loss*distance));
    const stopX=q+move+.375,stopCenter=3+move+.375+radius*cut[stop];
    const clearance=Math.abs(stopX-stopCenter)-.2*radius;
    assert.ok(q>1.7&&q+move<5.5&&ci>Math.sqrt(1-1/eta**2)&&ct>0);
    return {u,t,localX,jacobian,gain,pass,flux,rgb,stopX,clearance:stop?clearance:null,
      blocked:!!stop&&clearance<0,stop:xyz(stopX,localY,5.5),entry:xyz(q+move,localY,6),
      exit:xyz(q,localY,8),normal:xyz(nx/len,0,nz/len),inside:xyz(tx,0,tz),
      outgoing:xyz(rx,0,rz),receiver:[sx,sy,12]};
  });
}
export function reference(x,y,options){
  const rgb=[0,0,0];
  for(const ray of paths(x,y,options))if(!ray.blocked)
    for(let j=0;j<3;j++)rgb[j]+=ray.rgb[j];
  return rgb;
}
export function probe(options={}){
  const [x,y]=pixel(options.width),rays=paths(x,y,options);
  const gap=(a,b)=>Math.hypot(...a.outgoing.map((d,i)=>d-b.outgoing[i]));
  return {x,y,rays,gap:Math.min(gap(rays[0],rays[1]),gap(rays[1],rays[2])),
    rgb:reference(x,y,options)};
}
