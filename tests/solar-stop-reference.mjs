// Independent forward reference for the stops in mirror-edge and mirror-pole.
// No compiler, view buffer, shader or GPU capture is used. All positions are
// in the unturned apparatus, except the returned world-space solar axis.
import assert from 'node:assert/strict';

const deg=Math.PI/180,cosEdge=Math.cos(.53*deg/2);
const az=30*deg,c=Math.cos(az),s=Math.sin(az);
const latitudes=[.9,.899999,.900001,.89999,.90001,.85,.875,.925,.95,.8875,.9125];
const tilts=[[0,0],[-1,0],[1,0],[0,-1],[0,1],[c,s]];
const unit=v=>v.map(t=>t/Math.hypot(...v));
const cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d];
function blend(z){
  const t=Math.max(0,Math.min(1,(z-.875)/(.925-.875)));
  return t*t*(3-2*t);
}

// The moving stop uses a 2.8 mm offset. Pass 0.0082 to reproduce the
// 8.2 mm control, whose two complete charts both transmit 7 of 16 rays.
export function expectedStop(name,x,glass,reverse,i,follow=false,offset=.0028){
  const edge=name==='edge';
  assert.ok(edge||name==='pole');
  assert.ok(Number.isInteger(i)&&i>=0&&i<(edge?latitudes:tilts).length);
  const sign=reverse?-1:1;
  const z=edge?latitudes[i]:1,r=Math.sqrt(1-z*z);
  const sun=edge?[sign*r*c,r*s,-sign*z]:unit([sign*tilts[i][0]*1e-6,tilts[i][1]*1e-6,-sign]);
  // Unfold the mirror to find the receiver at the centre of pixel (x,90)
  // on a 320 x 180 canvas. The reflected camera has a 0.004 m origin offset.
  const X=(x+.5-160)*13.996/450,Y=-.5*13.996/450;
  const eye=Math.hypot(X,Y,13.996),nv=13.996/eye;
  const nx=edge?Math.cos(14*deg):1,ny=edge?Math.sin(14*deg):0;
  const shift=glass?4.5/z+2/Math.sqrt(2.25-r*r):6.5/z;
  const cut=!edge?1.14171:follow?shift*r*Math.cos(16*deg)+offset:3.028;
  const gx=edge?2.25*c:1.135,gy=edge?2.25*s:0,rx=edge?1:.16;
  assert.ok(Math.abs(X*1.996/13.996)<1&&Math.abs(X)<5);
  assert.ok((nx*X+ny*Y)*(5.5+1.996)/13.996<cut,'stop obscures the receiver');
  if(glass)assert.ok(X*(8+1.996)/13.996<gx-rx,'glass obscures the receiver');

  // Project one incoming beam onto the plane of the stop at z=5.5.
  // Snell's law preserves the tangential optical momentum. Parallel faces
  // restore the original direction and translate the footprint without gain.
  const ior=1.5,albedo=[.5,.6,.7],loss=[.04,.08,.16];
  // Conservative interval proof for the entire disk, including directions
  // between sample nodes. A direction component changes by at most the chord
  // to the angular rim. Snell's lateral travel factor decreases with nl.
  const chord=2*Math.sin(.53*deg/4);
  function bounds(plane){
    const inside=glass?Math.min(2,Math.max(0,8-plane)):0;
    const reach=t=>(12-plane-inside)/t+inside/Math.sqrt(ior*ior-1+t*t);
    const near=reach(Math.min(1,Math.abs(sun[2])+chord)),far=reach(Math.abs(sun[2])-chord);
    const range=(x,d)=>[x+Math.min(near*d,far*d)-chord*far,x+Math.max(near*d,far*d)+chord*far];
    return [range(X,sign*sun[0]),range(Y,sun[1])];
  }
  if(glass)for(const plane of [8,6]){
    const [[left,right],[bottom,top]]=bounds(plane);
    assert.ok(left>gx-rx&&right<gx+rx&&bottom>gy-.8&&top<gy+.8,'glass aperture clipped');
  }
  assert.ok(bounds(0)[0][0]>1,'mirror occludes the incoming light');
  const [xs,ys]=bounds(5.5);
  for(const px of xs)for(const py of ys)
    assert.ok(Math.abs(py*nx-px*ny)<2&&px*nx+py*ny<cut+2,'past far edges of the stop');

  let margin=Infinity;
  function accumulate(result,weight,dx,dy,nl,discrete){
    const ct=Math.sqrt(1-(1-nl*nl)/(ior*ior));
    const horizontal=glass?4.5/nl+2/(ior*ct):6.5/nl;
    const px=X+horizontal*dx,py=Y+horizontal*dy;
    const distance=px*nx+py*ny-cut;
    if(discrete)margin=Math.min(margin,Math.abs(distance));
    if(distance>=0)return;
    result.visible+=weight;
    const cosVL=(13.996*nl-X*dx-Y*dy)/eye;
    const grazing=.8*(1+cosVL)-.5;
    const diffuse=(1+grazing*(1-nv)**5)*(1+grazing*(1-nl)**5);
    // Unpolarized Fresnel power at the two parallel faces. The path has
    // no geometric concentration, and the receiver has no specular term.
    const rs=(nl-ior*ct)/(nl+ior*ct),rp=(ior*nl-ct)/(ior*nl+ct);
    const pass=glass?(1-.5*(rs*rs+rp*rp))**2:1;
    const flux=.45*nl*diffuse*pass*weight*2/(1+cosEdge);
    for(let j=0;j<3;j++)
      result.rgb[j]+=flux*albedo[j]*(glass?Math.exp(-loss[j]*2/ct):1);
  }

  // Independently integrate a complete disk in each coordinate chart.
  // The same chart weight applies to both Gaussian radii. The dense
  // control uses equal-solid-angle midpoint cells and only Y.
  function chart(axis,dense=false){
    const e=unit(cross(axis,sun)),n=cross(sun,e);
    return (u,phase,count)=>{
      const result={rgb:[0,0,0],visible:0};
      const a=1-u*(1-cosEdge),b=Math.sqrt(1-a*a);
      for(let j=0;j<count;j++){
        const theta=(j+phase)*2*Math.PI/count;
        const l=b*Math.cos(theta),m=b*Math.sin(theta);
        const dx=sign*(a*sun[0]+l*e[0]+m*n[0]);
        const dy=a*sun[1]+l*e[1]+m*n[1];
        const nl=-sign*(a*sun[2]+l*e[2]+m*n[2]);
        accumulate(result,1/count,dx,dy,nl,!dense);
      }
      return result;
    };
  }
  const axisY=[0,1,0];
  const yRing=chart(axisY),zRing=edge&&chart([0,0,1]),fine=chart(axisY,true);
  const legacy=[0,0,0],current=[0,0,0],dense=[0,0,0];
  const f=blend(z);
  let oldVisible=0,newVisible=0;
  for(const side of [-1,1]){
    const u=.5+side/(2*Math.sqrt(3));
    const y=yRing(u,side/4,8),p=edge?zRing(u,side/4,8):y;
    const prior=z>.9?y:p;
    oldVisible+=8*prior.visible;
    newVisible+=8*((1-f)*p.visible+f*y.visible);
    for(let j=0;j<3;j++){
      legacy[j]+=prior.rgb[j]/2;
      current[j]+=((1-f)*p.rgb[j]+f*y.rgb[j])/2;
    }
  }
  const rings=128;
  for(let k=0;k<rings;k++){
    const row=fine((k+.5)/rings,.5,512);
    for(let j=0;j<3;j++)dense[j]+=row.rgb[j]/rings;
  }
  return {sun,legacy,current,dense,oldVisible,newVisible,margin};
}
