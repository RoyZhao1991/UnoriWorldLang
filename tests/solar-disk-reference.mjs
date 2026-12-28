// Independent, double-precision reference for the glass in mirror-fold.wl.
// No GPU code, camera-side trial seeds or finite differences enter this
// integral. Work in the glass frame, travelling FROM the Sun towards +z.
import assert from 'node:assert/strict';

const index=1.5,stops=[0,3.648,4.248,4.848];
const deg=Math.PI/180;

function receiver(x,y,{width=320,stop=0,angle=0}){
  assert.ok(Number.isInteger(stop)&&stop>=0&&stop<=3&&width>0);
  const c=Math.cos(angle*deg),s=Math.sin(angle*deg),pixel=13.996/(450*width/320);
  const X=(x+.5-width/2)*pixel,Y=(width*9/32-y-.5)*pixel;
  const px=c*X+s*Y,py=c*Y-s*X;
  assert.ok(Math.abs(px)<.5&&Math.abs(py)<.5,'outside the checked glass aperture');
  return {px,py,c,s,stop:stops[stop],eye:Math.hypot(px,py,13.996)};
}

// At exit x=3+u, z=8 the normal lies in xz. Tangential wave number Y
// is conserved across both interfaces. Fix Y and the receiver coordinate r.
// The outgoing slope is then known. Invert Snell along the surface tangent
// to find the incident direction (X,Y,Z), with glass wave vector (X,Y,Gz).
function ray(r,u,Y){
  const w=u*u+.36,slope=-.75-.18*u/w;
  const b=1/Math.sqrt(1+slope*slope),a=b*slope;
  const dx=-.6-a,dz=1.374772708486752-b;
  const inv=1/(dx*dx+dz*dz),nx=dx*Math.sqrt(inv),nz=dz*Math.sqrt(inv);
  const tiltPrime=(1+.6*a-1.374772708486752*b)*inv*(-.18*(.36-u*u)/(w*w)*b*b);
  const t=(r-3-u)/4,cos2=1/(1+t*t);
  const z=Math.sqrt((1-Y*Y)*cos2),x=z*t;
  const ct=x*nx+z*nz,side=x*nz-z*nx;
  const ci=Math.sqrt(index*index-Y*Y-side*side); // index times glass cosine
  const X=ci*nx+side*nz,Gz=ci*nz-side*nx,Z=Math.sqrt(1-Y*Y-X*X);
  // A change in r rotates the exit direction by cos²(beta)/4 radians.
  // Across the interface d(alpha)/d(beta) = ct/ci. Include normal rotation
  // for the derivative with respect to u at fixed r, dXdu.
  const dXdr=.25*cos2*Gz*ct/ci;
  const dXdu=Gz*(1-ct/ci)*tiltPrime-dXdr;
  const entry=3+u-2*X/Gz;
  return {x,z,X,Z,Gz,ci,ct,dXdr,dXdu,entry,stop:entry-.5*X/Z};
}

function bisect(f,l,h){
  const a=f(l),b=f(h);
  if(a===0)return l;
  if(b===0)return h;
  assert.ok(a*b<0,'unbracketed branch');
  for(let i=0;i<52;i++){
    const m=.5*(l+h),v=f(m);
    if(v===0)return m;
    if(a*v>0)l=m;else h=m;
  }
  return .5*(l+h);
}

// Two turning points of X(u) on the checked patch. Outside |u|=.6
// the tilt derivative is nonpositive and dXdu is strictly negative.
function cuts(r,Y){
  const d=u=>ray(r,u,Y).dXdu;
  return [-1.3,bisect(d,-.6,0),bisect(d,0,.6),1.5];
}
function roots(r,Y,X,edges){
  const f=u=>ray(r,u,Y).X-X;
  const result=[];
  for(let i=1;i<edges.length;i++){
    const a=edges[i-1],b=edges[i];
    // Exact tangency contributes no area to a cap.
    if(f(a)*f(b)<0)result.push(bisect(f,a,b));
  }
  return result;
}

function transmission(n,m,ci,ct){
  const s=(n*ci-m*ct)/(n*ci+m*ct),p=(m*ci-n*ct)/(m*ci+n*ct);
  return 1-.5*(s*s+p*p);
}

function accumulate(rgb,v,q,Y,weight,symmetric){
  const {px,py,eye}=v,{x,z,Z,Gz,ci,ct,entry}=q;
  // Intersection coordinates with z=8,6,5.5. Crop stays inside the
  // aperture, including the finite width and height of the stop.
  const y=py-4*Y/z-2*Y/Gz;
  assert.ok(entry>1.7&&entry<5.5&&Math.abs(y)<2&&Math.abs(y-.5*Y/Z)<2);
  const pass=transmission(1,index,Z,Gz/index)*transmission(index,1,ci/index,ct);
  // Back and front halves of the solar disk differ only in diffuse
  // response. Evaluate both rather than assuming an even BRDF.
  const response=d=>{
    const edge=.8*(1+(px*x+py*d+13.996*z)/eye)-.5;
    return (1+edge*(1-13.996/eye)**5)*(1+edge*(1-z)**5);
  };
  const flux=.45*pass*weight*(response(Y)+(symmetric?response(-Y):0));
  const distance=2*index/Gz;
  rgb[0]+=.5*flux*Math.exp(-.04*distance);
  rgb[1]+=.6*flux*Math.exp(-.08*distance);
  rgb[2]+=.7*flux*Math.exp(-.16*distance);
}

// A single source direction in the WORLD convention of WL sun.dir.
// At fixed X,Y, the area Jacobian from entry to receiver is dr/du;
// translation in y has derivative one. Use the absolute area even for
// the reversing branch. At a true fold the directional response diverges.
export function direction(x,y,unitSun,options={}){
  const v=receiver(x,y,options),[a,b,z]=unitSun;
  assert.ok(Math.abs(Math.hypot(a,b,z)-1)<1e-6,'expected a unit Sun direction');
  const X=-v.c*a-v.s*b,Y=v.s*a-v.c*b;
  assert.ok(-.6*X-.8*z>=Math.cos(2*deg)-1e-7,'outside the checked Sun cone');
  const edges=cuts(v.px,Y),rgb=[0,0,0];
  for(const u of edges.slice(1,3))
    if(Math.abs(ray(v.px,u,Y).X-X)<1e-14)throw Error('singular directional fold');
  for(const u of roots(v.px,Y,X,edges)){
    const q=ray(v.px,u,Y);
    if(v.stop&&Math.abs(q.stop-v.stop)<.18)continue;
    accumulate(rgb,v,q,Y,q.Z*q.dXdr/Math.abs(q.dXdu),false);
  }
  return rgb;
}

// Gauss-Legendre on [0,1].
const rules=new Map();
function quadrature(n){
  if(rules.has(n))return rules.get(n);
  assert.ok(Number.isInteger(n)&&n>=2&&n<=128);
  const nodes=[];
  for(let i=1;i<=n;i++){
    let t=Math.cos(Math.PI*(i-.25)/(n+.5)),d;
    for(let k=0;k<15;k++){
      let a=0,b=1;
      for(let j=1;j<=n;j++)[a,b]=[b,((2*j-1)*t*b-(j-1)*a)/j];
      d=n*(a-t*b)/(1-t*t);
      const next=t-b/d;
      if(Math.abs(next-t)<2e-15){t=next;break;}
      t=next;
    }
    nodes.push([.5*(t+1),1/((1-t*t)*d*d)]);
  }
  rules.set(n,nodes);
  return nodes;
}

// The source cap projects to an ellipse in (X,Y) with axes (.8*rho,rho).
// Its boundary height is implicit because X depends on Y. On this patch
// the squared-height equation is contractive. Bracket the exact edge.
function heightAt(r,u,center,rho){
  const f=Y=>Y*Y+((ray(r,u,Y).X-center)/.8)**2-rho*rho;
  return f(0)>=0?0:bisect(f,0,rho);
}

function split(a,b,f){
  const l=f(a),h=f(b);
  if(l*h<0)return bisect(f,a,b);
  return null;
}

// Average a uniform radiance disk of angular DIAMETER in radians.
// For incoming flux Z dOmega = dX dY. At fixed r the factor
// |dX/du| cancels the potentially singular directional gain 1/|dr/du|,
// leaving dX/dr du dY. This stays regular through a pair of coalescing
// roots. Projected solid angle is pi*sin²(radius), so a plane normal
// to the axis has the same irradiance at every angular diameter.
export function disk(x,y,options={}){
  const v=receiver(x,y,options),{diameter=0,order=16}=options;
  assert.ok(diameter>=0&&diameter<=4*deg,'expected an angular diameter up to 4 degrees in radians');
  if(!diameter)return direction(x,y,[.6*v.c,.6*v.s,-.8],options);
  const rho=Math.sin(diameter/2),center=-.6*Math.cos(diameter/2);
  const unit=1/(Math.PI*rho*rho),r=v.px,edges=cuts(r,0),nodes=quadrature(order);
  const lo=center-.8*rho,hi=center+.8*rho;
  const boundaries=[...roots(r,0,lo,edges),...roots(r,0,hi,edges)].sort((a,b)=>a-b);
  assert.equal(boundaries.length%2,0);
  assert.ok(boundaries.length>=2);
  const height=u=>heightAt(r,u,center,rho),rgb=[0,0,0];
  const breaks=[...edges.slice(1,3),...roots(r,0,center,edges)];
  const stops=v.stop?[v.stop-.18,v.stop+.18]:[];
  for(let i=0;i<boundaries.length;i+=2){
    const a=boundaries[i],b=boundaries[i+1];
    const chunks=[a,b,...breaks.filter(u=>u>a&&u<b)];
    // Insert partial-shadow endpoints at Y=0 and Y=Ymax(u) separately.
    for(const edge of stops)for(const top of [false,true]){
      const u=split(a,b,u=>ray(r,u,top?height(u):0).stop-edge);
      if(u!==null)chunks.push(u);
    }
    chunks.sort((a,b)=>a-b);
    for(let j=1;j<chunks.length;j++){
      const left=chunks[j-1],span=chunks[j]-left;
      for(const [t,wt] of nodes){
        // Horizontal endpoint substitution removes the sqrt edge.
        const u=left+span*Math.sin(.5*Math.PI*t)**2,h=height(u);
        const du=span*.5*Math.PI*Math.sin(Math.PI*t)*wt;
        const rows=[0,h];
        for(const edge of stops){
          const Y=split(0,h,Y=>ray(r,u,Y).stop-edge);
          if(Y!==null)rows.push(Y);
        }
        rows.sort((a,b)=>a-b);
        for(let k=1;k<rows.length;k++){
          const base=rows[k-1],dy=rows[k]-base;
          if(!dy||v.stop&&Math.abs(ray(r,u,base+.5*dy).stop-v.stop)<.18)continue;
          for(const [p,wp] of nodes){
            const Y=base+dy*p,q=ray(r,u,Y);
            accumulate(rgb,v,q,Y,du*dy*wp*unit*q.dXdr,true);
          }
        }
      }
    }
  }
  return rgb;
}
