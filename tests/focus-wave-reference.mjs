// Dynamic forward flux reference for examples/focusing/main.wl. Work in
// surface coordinates, independently of the renderer's angular probes.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {forward} from './focus-reference.mjs';

// Only the receiver changes. Preserve the actual mirror, camera, wave,
// clock, glass, Sun and grade. Compare the linear buffer before post.
export function plate(source){
  const a=source.indexOf('material Seabed {'),b=source.indexOf('material Silver {',a);
  assert.ok(a>=0&&b>a,'Missing NACRE receiver');
  return source.slice(0,a)+`material Seabed {
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.1),rough:0.8,ior:1.0}}
}
`+source.slice(b);
}

// The components of the unnormalized normal and their analytic partials.
// x and y are relative to (3,0) on the plane z=8.
function wave(x,y,{seconds:t=0,calm=false}){
  const {sin,cos}=Math;
  const u=6.2*y+2.1*x+.41*t,v=5.7*y-3.4*x-.64*t;
  const w=7.8*x-1.5*y-.25*t,z=7.9*x+3.25*y+.37*t;
  const a=16*x+2*y+1.25*sin(u)+.72*sin(v)+.81*t;
  const b=23*y-2.8*x+1.2*cos(w)+.59*sin(z)-.79*t;
  const scale=calm ? .42 : 1,s=.0074*scale,r=.0082*scale;
  const du=1.25*cos(u),dv=.72*cos(v),dw=-1.2*sin(w),dz=.59*cos(z);
  const da=s*cos(a),db=r*cos(b);
  return {
    slope:[s*sin(a),r*sin(b)],
    dx:[da*(16+2.1*du-3.4*dv),db*(-2.8+7.8*dw+7.9*dz)],
    dy:[da*(2+6.2*du+5.7*dv),db*(23-1.5*dw+3.25*dz)]
  };
}

export function waveForward(x,y,options={}){
  const {slope:[a,b],dx,dy}=wave(x,y,options);
  // A unit-slope lens at (3+a,b) has exactly this normal. Its derivative
  // minus the identity is the derivative of beam displacement with respect
  // to the two slope components. Compose with the actual wave derivatives.
  const lens=forward(3+a,b,{k:1});
  const translate=([u,v,z])=>[u+(x-a),v+(y-b),z];
  const column=([u,v],i)=>[
    (i===0?1:0)+(lens.dx[0]-1)*u+lens.dy[0]*v,
    (i===1?1:0)+lens.dx[1]*u+(lens.dy[1]-1)*v
  ];
  const du=column(dx,0),dv=column(dy,1);
  const jacobian=du[0]*dv[1]-du[1]*dv[0];
  const {normal,inside,outgoing,pass,distance}=lens;
  const gain=.8/(outgoing[2]*Math.abs(jacobian));
  return {entry:translate(lens.entry),exit:translate(lens.exit),receiver:translate(lens.receiver),
    normal,inside,outgoing,pass,distance,dx:du,dy:dv,jacobian,gain};
}

// At the unfolded eye z=-1.996 the vertical field of view is 0.10 radians.
// The time input is the value of swell.x on that frame, including any
// interpolation. The normal and calm waves both have a regular solution.
export function path(x,y,options={}){
  const {width=320}=options,height=width*9/16;
  const pixel=2*13.996*Math.tan(.05)/height;
  const px=(x+.5-width/2)*pixel,py=(height/2-y-.5)*pixel;
  let u=px,v=py;
  for(let i=0;i<24;i++){
    const p=waveForward(u,v,options);
    const {dx,dy,jacobian,receiver}=p;
    const a=px-receiver[0],b=py-receiver[1];
    if(!(jacobian>0))break;
    if(Math.hypot(a,b)<1e-12){
      for(const [tx,ty] of [p.entry,p.exit]){
        assert.ok(Math.abs(tx-3.6)<2.3&&Math.abs(ty)<2,'Outside NACRE aperture');
      }
      return p;
    }
    u+=(a*dy[1]-b*dy[0])/jacobian;
    v+=(b*dx[0]-a*dx[1])/jacobian;
  }
  throw Error('No regular wave reference at pixel '+[x,y]);
}

// Unit-index, non-metallic plate. The response has zero specular power.
// Incoming projected area (.8) and the spatial Jacobian give irradiance
// directly, before the two diffuse angular factors and the RGB losses.
export function reference(x,y,options={}){
  const {receiver:[px,py],outgoing:[a,b,c],pass,distance,jacobian}=path(x,y,options);
  const eye=Math.hypot(px,py,13.996),nv=13.996/eye;
  const edge=.8*(1+(px*a+py*b+13.996*c)/eye)-.5;
  const diffuse=(1+edge*(1-nv)**5)*(1+edge*(1-c)**5);
  const light=.1*.8*pass*diffuse/jacobian;
  const loss=[.105,.041,.012];
  return [1.54,1.49,1.34].map((s,i)=>s*light*Math.exp(-loss[i]*distance));
}

// Run node tests/focus-wave-reference.mjs. Verify the spatial derivatives
// by moving the incident beam. Also estimate the effect of angular probe
// spacing in double precision, with an exact central ray. The latter is
// a truncation diagnostic only, independent of GPU convergence/rounding.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  function unit(v){
    const length=Math.hypot(...v);
    return v.map(t=>t/length);
  }
  function difference(a,b,h){
    return a.map((t,i)=>(t-b[i])/(2*h));
  }
  function reverseGain(p,options,h){
    const {outgoing:r,inside:t,normal:n,receiver:[x,y]}=p;
    const u=unit([-r[1],r[0],0]),v=cross(r,u);
    // Trace back from the fixed receiver, refracting through the animated
    // normal at z=8 and then the unperturbed entrance face at z=6.
    function sun(axis,delta){
      const d=unit(r.map((s,i)=>s+delta*axis[i]));
      const q=wave(x-4*d[0]/d[2]-3,y-4*d[1]/d[2],options);
      const normal=unit([...q.slope,1]);
      const ct=dot(normal,d),bend=Math.sqrt(1.5**2-1+ct*ct)-ct;
      const a=d[0]+bend*normal[0],b=d[1]+bend*normal[1];
      return [a,b,Math.sqrt(1-a*a-b*b)];
    }
    const column=axis=>difference(sun(axis,h),sun(axis,-h),h);
    const area=dot([-.6,0,.8],cross(column(u),column(v)));
    return t[2]*dot(r,n)/(r[2]*dot(t,n)*area);
  }
  const steps=[1/512,1/1024,1/2048,1/4096,1e-6].map(step=>({step,max:0,mean:0}));
  let count=0,partialError=0,minArea=Infinity,maxArea=0;
  for(const ticks of [0,7,20,37,47])for(const calm of [false,true]){
    const options={seconds:ticks/60,calm};
    for(let x=0;x<320;x+=3)for(let y=0;y<180;y+=3){
      const p=path(x,y,options),h=1e-6;
      const at=(u,v)=>waveForward(p.exit[0]-3+u,p.exit[1]+v,options).receiver;
      const dx=difference(at(h,0),at(-h,0),h),dy=difference(at(0,h),at(0,-h),h);
      for(let j=0;j<2;j++)partialError=Math.max(partialError,Math.abs(dx[j]-p.dx[j]),Math.abs(dy[j]-p.dy[j]));
      minArea=Math.min(minArea,p.jacobian);
      maxArea=Math.max(maxArea,p.jacobian);
      const green=reference(x,y,options)[1];
      for(const s of steps){
        const error=green*Math.abs(reverseGain(p,options,s.step)/p.gain-1);
        s.max=Math.max(s.max,error);
        s.mean+=error;
      }
      count++;
    }
  }
  for(const s of steps)s.mean/=count;
  console.log({count,partialError,minArea,maxArea,greenTruncation:steps});
  assert.ok(minArea>0&&partialError<1e-8&&steps.at(-1).max<1e-7);
}
