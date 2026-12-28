import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

// Independent forward flux reference for the two parallel faces at z=6,8.
// The crop must see only the receiver, and both crossings must lie inside
// the aperture. Directions here point FROM the Sun toward the receiver.
const incident=[-.6,0,.8];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

// Mean transmitted power of the two linear polarizations at a lossless
// interface. This form works directly with normal admittances.
function transmit(a,b,ci,ct){
  const flux=4*a*b*ci*ct;
  return .5*flux*((a*ci+b*ct)**-2+(a*ct+b*ci)**-2);
}

// Parameterize the collimated beam by its EXIT location on z=8. Entry
// differs by a constant shift, so the two planes have equal beam area.
// Return null on total internal reflection or backward transmission.
export function forward(qx,qy,{ior=1.5,k=0,shift=0}={}){
  const tx=incident[0]/ior,tz=Math.sqrt(1-tx*tx);
  const inside=[tx,0,tz],distance=2/tz;
  const exit=[qx,qy,8],entry=[qx-distance*tx,qy,6];
  const nx=k*(qx-3-shift),ny=k*qy,length=Math.hypot(nx,ny,1);
  const normal=[nx/length,ny/length,1/length];
  const ci=dot(inside,normal),ct2=1-ior*ior*(1-ci*ci);
  if(ci<=0||ct2<=0)return null;
  const ct=Math.sqrt(ct2),bend=ct-ior*ci;
  const outgoing=inside.map((d,i)=>ior*d+bend*normal[i]);
  if(outgoing[2]<=0)return null;
  const reach=4/outgoing[2];
  const receiver=[qx+reach*outgoing[0],qy+reach*outgoing[1],12];

  // Differentiate the normal, Snell direction and perspective divide
  // analytically. Columns are d(receiver.xy)/d(exit.x or exit.y).
  function column(j){
    const dn=normal.map((n,i)=>k*((i===j?1:0)-n*normal[j])/length);
    const db=(ior*ior*ci/ct-ior)*dot(inside,dn);
    const dr=normal.map((n,i)=>bend*dn[i]+db*n);
    return [0,1].map(i=>(i===j?1:0)+reach*(dr[i]-outgoing[i]*dr[2]/outgoing[2]));
  }
  const dx=column(0),dy=column(1);
  const jacobian=dx[0]*dy[1]-dx[1]*dy[0];
  const pass=transmit(1,ior,incident[2],tz)*transmit(ior,1,ci,ct);
  // Flux conservation across projected areas, independent of any inverse
  // direction solve. The BRDF below will supply the receiver cosine.
  const gain=incident[2]/(outgoing[2]*Math.abs(jacobian));
  // For comparison only. At fixed q the angular expansion from the two
  // Snell crossings is (Sz/Tz)*(ci/ct). Holding the receiver fixed instead
  // gives the inverse angular ratio |J| divided by that expansion. The
  // geometric and shading normals differ at the exit, so gain != 1/angular.
  const angular=Math.abs(jacobian)*tz*ct/(incident[2]*ci);
  const correction=tz*ct/(outgoing[2]*ci);
  return {entry,exit,receiver,normal,inside,outgoing,dx,dy,jacobian,distance,pass,gain,angular,correction};
}

// Follow the regular branch connected to the optical axis. An unmapped
// pixel or singular focus is a reference failure, never a skipped sample.
export function path(x,y,options={}){
  const {width=320,shift=0}=options;
  const pixel=13.996/(450*width/320);
  const targetX=(x+.5-width/2)*pixel,targetY=(width*9/32-y-.5)*pixel;
  let p=forward(3+shift,0,options);
  const error=q=>Math.hypot(q.receiver[0]-targetX,q.receiver[1]-targetY);
  for(let i=0;i<24;i++){
    if(!p||Math.abs(p.jacobian)<1e-12)break;
    const residual=error(p);
    if(residual<1e-12)return p;
    const {dx,dy,jacobian,receiver,exit}=p;
    const a=targetX-receiver[0],b=targetY-receiver[1];
    const u=(a*dy[1]-b*dy[0])/jacobian,v=(b*dx[0]-a*dx[1])/jacobian;
    let next;
    for(let step=1;step>=1/1024;step/=2){
      next=forward(exit[0]+step*u,exit[1]+step*v,options);
      if(next&&error(next)<residual)break;
      next=null;
    }
    p=next;
  }
  throw Error('No regular forward focus reference at pixel '+[x,y]);
}

// For sizing an independent blocker against the actual refracted path.
export function atZ({entry,exit,inside,outgoing},z){
  const point=z<8?entry:exit;
  const direction=z<6?incident:z<8?inside:outgoing;
  const t=(z-point[2])/direction[2];
  return [point[0]+direction[0]*t,point[1]+direction[1]*t,z];
}

// The unfolded eye is at (0,0,-1.996). Receiver ior=1 suppresses both
// normal and grazing specular response. Keep the rough diffuse correction
// and both angular factors; pi from the Sun cancels the diffuse 1/pi.
export function reference(x,y,options={}){
  const {absorption=[.04,.08,.16],color=.45}=options;
  const {receiver:[px,py],outgoing,distance,gain,pass}=path(x,y,options);
  const eye=Math.hypot(px,py,13.996),nv=13.996/eye,nl=outgoing[2];
  const cosVL=dot([px,py,13.996],outgoing)/eye;
  const edge=.8*(1+cosVL)-.5;
  const diffuse=(1+edge*(1-nv)**5)*(1+edge*(1-nl)**5);
  const flux=color*nl*diffuse*gain*pass;
  return [.5,.6,.7].map((a,i)=>a*flux*Math.exp(-absorption[i]*distance));
}

// Run with node tests/focus-reference.mjs. Cross-check the analytic area
// derivative and the two angular factors by perturbing independent incident
// positions and receiver slopes. This check is never used to shade pixels.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const det=(a,b)=>a[0]*b[1]-a[1]*b[0];
  const unit=v=>v.map(t=>t/Math.hypot(...v));
  function determinant(f,x,y){
    const h=1e-5;
    const difference=(a,b)=>a.map((t,i)=>(t-b[i])/(2*h));
    return det(difference(f(x+h,y),f(x-h,y)),difference(f(x,y+h),f(x,y-h)));
  }
  const pass=(a,b,n)=>1-.5*(((a-n*b)/(a+n*b))**2+((n*a-b)/(n*a+b))**2);
  let count=0,areaError=0,angularError=0,gainError=0,powerError=0;
  for(const ior of [1,1.3,1.5])for(const k of [-.12,0,.05,.09])for(const shift of [-.15,0,.15]){
    const options={ior,k,shift};
    for(let x=152;x<168;x++)for(let y=82;y<98;y++){
      const p=path(x,y,options);
      const area=determinant((u,v)=>forward(u,v,options).receiver,p.exit[0],p.exit[1]);
      // Map local direction slopes to the Sun's transverse unit components
      // by reverse Snell. dOmega = Rz^3 du dv locally, dSx dSy/Sz at Sun.
      function reverse(u,v){
        const dx=p.receiver[0]-4*u-3-shift,dy=p.receiver[1]-4*v;
        const n=unit([k*dx,k*dy,1]),r=unit([u,v,1]);
        const a=dot(n,r),b=Math.sqrt(ior*ior-1+a*a)-a;
        return [r[0]+b*n[0],r[1]+b*n[1]];
      }
      const [a,b,c]=p.outgoing;
      const [sx,sy]=reverse(a/c,b/c);
      assert.ok(Math.hypot(sx-incident[0],sy)<1e-12);
      const angular=Math.abs(determinant(reverse,a/c,b/c))/(incident[2]*c**3);
      const power=pass(incident[2],p.inside[2],ior)*pass(dot(p.normal,p.outgoing),dot(p.normal,p.inside),ior);
      areaError=Math.max(areaError,Math.abs(area-p.jacobian));
      angularError=Math.max(angularError,Math.abs(angular-p.angular));
      gainError=Math.max(gainError,Math.abs(p.correction/angular-p.gain));
      powerError=Math.max(powerError,Math.abs(power-p.pass));
      count++;
    }
  }
  console.log({count,areaError,angularError,gainError,powerError});
  assert.ok(areaError<1e-8&&angularError<1e-8&&gainError<1e-8&&powerError<1e-12);
}
