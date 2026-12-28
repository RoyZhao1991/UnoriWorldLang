// CPU reference for the Cobalt strip in acceptance/07/functions/triptych.
// Directions follow light from the Sun to Plaster. The independent variables
// are the coordinates of the EXIT point on z=8, not the direction at z=12.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

const {sin,cos,sqrt,hypot,abs}=Math;
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const eta=1.5;
const tx=-.6/eta,tz=sqrt(1-tx*tx),distance=2/tz;
function transmit(n,ci,ct){
  const s=(ci-n*ct)/(ci+n*ct),p=(n*ci-ct)/(n*ci+ct);
  return 1-(s*s+p*p)/2;
}

export function target(x,y,width=320){
  const height=9*width/16,pixel=2*13.996*Math.tan(.05)/height;
  return [(x+.5-width/2)*pixel,(height/2-y-.5)*pixel,12];
}

// Track incident area through parallel faces. The entrance-to-exit shift
// is constant. Only refraction through the changing exit normal focuses it.
export function forward(qx,qy,seconds=0){
  const angle=.033*sin(.52*seconds),t=1.4*seconds;
  const inside=[tx*cos(angle),tx*sin(angle),tz];
  const exit=[qx,qy,8],entry=[qx-distance*inside[0],qy-distance*inside[1],6];
  const x=qx-3.6,y=qy-.6;
  const u=6.2*y+2.1*x+.41*t,v=5.7*y-3.4*x-.64*t;
  const w=7.8*x-1.5*y-.25*t,z=7.9*x+3.25*y+.37*t;
  const a=16*x+2*y+1.25*sin(u)+.72*sin(v)+.81*t;
  const b=23*y-2.8*x+1.2*cos(w)+.59*sin(z)-.79*t;
  const sx=.0074*1.6,sy=.0082*1.6;
  const raw=[sx*sin(a),sy*sin(b),1],length=hypot(...raw);
  const normal=raw.map(v=>v/length);
  const ci=dot(normal,inside),ct=sqrt(1-eta*eta*(1-ci*ci));
  const bend=ct-eta*ci;
  const outgoing=inside.map((v,i)=>eta*v+bend*normal[i]);
  const reach=4/outgoing[2];
  const receiver=[qx+reach*outgoing[0],qy+reach*outgoing[1],12];
  // Differentiate the exit normal, then the refracted ray and its intercept.
  function partial(i,da,db){
    const slope=[sx*cos(a)*da,sy*cos(b)*db,0];
    const along=dot(slope,normal);
    const dn=slope.map((v,j)=>(v-along*normal[j])/length);
    const k=(eta*eta*ci/ct-eta)*dot(dn,inside);
    const dr=dn.map((v,j)=>bend*v+k*normal[j]);
    return [0,1].map(j=>+(i===j)+reach*(dr[j]-outgoing[j]*dr[2]/outgoing[2]));
  }
  const du=1.25*cos(u),dv=.72*cos(v),dw=-1.2*sin(w),dz=.59*cos(z);
  const dx=partial(0,16+2.1*du-3.4*dv,-2.8+7.8*dw+7.9*dz);
  const dy=partial(1,2+6.2*du+5.7*dv,23-1.5*dw+3.25*dz);
  const jacobian=dx[0]*dy[1]-dy[0]*dx[1];
  const pass=transmit(eta,.8,tz)*transmit(1/eta,ci,ct);
  return {entry,exit,receiver,inside,outgoing,normal,distance,pass,dx,dy,jacobian};
}

function certify(p,target,seconds,residual){
  const {entry,exit,normal,pass,jacobian,outgoing}=p;
  // The entire in-glass segment is inside a convex pane iff both ends
  // are inside. A camera ray crossing z=8 must also miss the left wall.
  const margin=Math.min(...[entry,exit].flatMap(([x,y])=>[2.3-abs(x-3.6),.29-abs(y-.6)]));
  if(!(margin>0&&abs(jacobian)>1e-12))return null;
  const [x,y]=target;
  if(abs(x)>3.6||abs(y)>2.2||x*9.996/13.996>=1.3)return null;
  // Reverse Snell from the requested pixel, independently reconstructing
  // the direction incident at the flat face. It must miss the mirror at z=0.
  const leg=target.map((v,i)=>v-exit[i]),len=hypot(...leg),r=leg.map(v=>v/len);
  const c=dot(r,normal),k=sqrt(eta*eta-1+c*c)-c;
  const sx=r[0]+k*normal[0],sy=r[1]+k*normal[1],sz=sqrt(1-sx*sx-sy*sy);
  const angle=.033*sin(.52*seconds);
  const reverseError=hypot(sx+.6*cos(angle),sy+.6*sin(angle),sz-.8);
  const depth=r[2]+k*normal[2];
  const entryError=hypot(exit[0]-2*sx/depth-entry[0],exit[1]-2*sy/depth-entry[1]);
  if(!(reverseError<1e-10&&entryError<1e-10&&entry[0]-6*sx/sz>1))return null;
  const eye=hypot(x,y,13.996),nl=outgoing[2];
  const edge=.8*(1+dot([x,y,13.996],outgoing)/eye)-.5;
  const diffuse=(1+edge*(1-13.996/eye)**5)*(1+edge*(1-nl)**5);
  const gain=.8/(nl*abs(jacobian));
  const flux=1.65*.8*pass/abs(jacobian);
  const rgb=[.62,.23,.035].map(loss=>.82*diffuse*flux*Math.exp(-loss*distance));
  return {...p,target,residual,reverseError,entryError,margin,gain,flux,rgb};
}

function solve(target,seconds,u,v){
  const error=p=>hypot(target[0]-p.receiver[0],target[1]-p.receiver[1]);
  let p=forward(u,v,seconds);
  for(let iteration=0;iteration<40;iteration++){
    const {receiver,exit,dx,dy,jacobian}=p;
    const residual=error(p);
    if(residual<1e-12)return certify(p,target,seconds,residual);
    if(abs(jacobian)<1e-14)return null;
    const a=target[0]-receiver[0],b=target[1]-receiver[1];
    const du=(a*dy[1]-b*dy[0])/jacobian,dv=(b*dx[0]-a*dx[1])/jacobian;
    let next;
    for(let step=Math.min(1,.1/hypot(du,dv));step>=1e-6;step/=2){
      const trial=forward(exit[0]+step*du,exit[1]+step*dv,seconds);
      if(error(trial)<residual){next=trial;break;}
    }
    if(!next)return null;
    p=next;
  }
  return null;
}

// Return verified roots, not a proof of completeness. Any single positive
// contribution rules out total darkness. A failed search proves no absence.
function search(x,y,width,seconds,first){
  const screen=target(x,y,width),angle=.033*sin(.52*seconds);
  const u=screen[0]+3*cos(angle),v=screen[1]+3*sin(angle),found=[];
  for(const i of [0,-1,1,-2,2])for(const j of [0,-1,1,-2,2]){
    const p=solve(screen,seconds,u+i*.032,v+j*.024);
    if(!p||found.some(q=>hypot(q.exit[0]-p.exit[0],q.exit[1]-p.exit[1])<1e-8))continue;
    found.push(p);
    if(first)return found;
  }
  return found;
}
export function witnesses(x,y,width=320,seconds=0){
  return search(x,y,width,seconds,false);
}
export function witness(x,y,width=320,seconds=0){
  return search(x,y,width,seconds,true)[0]??null;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  let count=0,maxResidual=0,maxReverse=0,maxEntry=0,minMargin=Infinity,minBlue=Infinity,maxAreaError=0;
  for(let y=0;y<90;y++)for(let x=0;x<320;x++){
    const [,py]=target(x,y);
    if(py<.4||py>.66)continue;
    const p=witness(x,y);
    assert.ok(p,'No witness at '+[x,y]);
    if(x%5===0&&y%2===0){
      const [u,v]=p.exit,h=1e-6;
      const at=(a,b)=>forward(u+a,v+b).receiver;
      const col=(a,b)=>{
        const lo=at(-a,-b),hi=at(a,b);
        return hi.map((w,i)=>(w-lo[i])/(2*h));
      };
      const dx=col(h,0),dy=col(0,h);
      maxAreaError=Math.max(maxAreaError,abs(dx[0]*dy[1]-dx[1]*dy[0]-p.jacobian));
    }
    maxResidual=Math.max(maxResidual,p.residual);
    maxReverse=Math.max(maxReverse,p.reverseError);
    maxEntry=Math.max(maxEntry,p.entryError);
    minMargin=Math.min(minMargin,p.margin);
    minBlue=Math.min(minBlue,p.rgb[2]);
    count++;
  }
  const folded=witnesses(140,29);
  assert.ok(folded.length>=3&&folded.some(p=>p.jacobian<0)&&folded.some(p=>p.jacobian>0));
  assert.ok(count===10880&&minBlue>0&&maxAreaError<1e-8);
  console.log(JSON.stringify({count,maxResidual,maxReverse,maxEntry,minMargin,minBlue,maxAreaError,folded}));
}
