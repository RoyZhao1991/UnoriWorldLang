// All direct two-interface solar paths in acceptance/07/mirror-fold.wl. The
// one-dimensional receiver map is exact, including its reversing branch.
// No shader, mesh traversal or camera-side iteration enters this reference.
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';

export const entry=fileURLToPath(new URL('../acceptance/07/mirror-fold.wl',import.meta.url));
// The same 320x180 crops stay clear of the folds at every orientation.
export const crop=[157,87,163,93],singleCrop=[169,77,171,81];
export const rotations={KeyH:0,KeyD:30,KeyV:90};
const stops=[0,3.648,4.248,4.848];
const ior=1.5,tx=-.6/ior,tz=Math.sqrt(1-tx*tx);
const distance=2/tz,move=-tx*distance;

// At exit z=8 put u=q.x-3. Four metres later the chosen outgoing slope
// gives r=u(u²-a²)/(u²+a²). F'(u) has numerator u⁴+4a²u²-a⁴ so the
// two turning points split the finite aperture into monotone intervals.
const a=.6,a2=a*a,turn=a*Math.sqrt(Math.sqrt(5)-2);
const map=u=>u*(u*u-a2)/(u*u+a2);
const derivative=u=>1+2*a2*(u*u-a2)/(u*u+a2)**2;
const bounds=[1.7-3,-turn,turn,5.5-move-3];

// In the glass frame the incoming direction has no y component. A ray entering the right
// side has interior z cosine .8/1.5. For all u, |u|/(u²+a²)<=1/(2a),
// hence the outgoing x/z slope is in [-.9,-.6] and |normal.x|<.167.
// The side ray's incidence cosine at z=8 is < .8/1.5+.167, below
// sqrt(1-1/1.5²). A ray entering at z=6 and leaving on the left would
// likewise have cosine .4. Both undergo total internal reflection.
// The side ray cannot cross the 3.8-m width within the 2-m depth.
export function roots(px){
  const roots=[];
  for(let i=1;i<bounds.length;i++){
    let lo=bounds[i-1],hi=bounds[i],a=map(lo)-px,b=map(hi)-px;
    if(Math.min(Math.abs(a),Math.abs(b))<1e-12)throw Error('Singular fold or aperture boundary');
    if(a*b>0)continue;
    for(let j=0;j<56;j++){
      const u=(lo+hi)/2;
      if((map(u)-px)*a>0)lo=u;
      else hi=u;
    }
    roots.push((lo+hi)/2);
  }
  return roots;
}

function transmit(n,m,ci,ct){
  const s=(n*ci-m*ct)/(n*ci+m*ct),p=(n*ct-m*ci)/(n*ct+m*ci);
  return 1-(s*s+p*p)/2;
}

// Angles measured from +z. The entry plane just translates the parallel
// bundle. At z=8 the normalized index-weighted direction difference gives
// the exit normal, whose angle is measured independently of the cubic.
function angles(u){
  const w=u*u+.36;
  const outgoing=Math.atan2(-3*w-.72*u,4*w);
  const tilt=Math.atan2(ior*tx-Math.sin(outgoing),ior*tz-Math.cos(outgoing));
  return {outgoing,tilt};
}

// stop=0..3 corresponds to Digit0..Digit3. Angle is in degrees. Solve
// in the glass frame and return world-space rays in order of increasing u.
// rgb is the contribution before the stop, to isolate one path at a time.
export function paths(x,y,{width=320,stop=0,angle=0}={}){
  assert.ok(Number.isInteger(stop)&&stop>=0&&stop<=3);
  const pixel=13.996/(450*width/320);
  const sx=(x+.5-width/2)*pixel,sy=(width*9/32-y-.5)*pixel;
  const c=Math.cos(angle*Math.PI/180),s=Math.sin(angle*Math.PI/180);
  const px=c*sx+s*sy,py=c*sy-s*sx;
  const world=(u,v,z)=>[c*u-s*v,s*u+c*v,z];
  // Here the eye clears the glass, the direct Sun crosses the aperture
  // and all solutions are interior to the receiver and the stop height.
  assert.ok(Math.abs(px)<.5&&Math.abs(py)<.5,'Outside three-path test region');
  const eye=Math.hypot(px,py,13.996),nv=13.996/eye;
  return roots(px).map(u=>{
    const {outgoing,tilt}=angles(u);
    const rx=Math.sin(outgoing),rz=Math.cos(outgoing);
    const ci=Math.cos(Math.asin(tx)-tilt),ct=Math.cos(outgoing-tilt);
    const pass=transmit(1,ior,.8,tz)*transmit(ior,1,ci,ct);
    const jacobian=derivative(u);
    const gain=.8/(rz*Math.abs(jacobian));
    const edge=.8*(1+(px*rx+13.996*rz)/eye)-.5;
    const diffuse=(1+edge*(1-nv)**5)*(1+edge*(1-rz)**5);
    const flux=.45*pass*gain*rz*diffuse;
    const rgb=[.04,.08,.16].map((loss,i)=>(.5+.1*i)*flux*Math.exp(-loss*distance));
    const q=3+u,stopX=q+move+.375;
    return {u,jacobian,gain,pass,rgb,stopX,blocked:stop!==0&&Math.abs(stopX-stops[stop])<.18,
      localX:px,stop:world(stopX,py,5.5),entry:world(q+move,py,6),exit:world(q,py,8),
      normal:world(Math.sin(tilt),0,Math.cos(tilt)),inside:world(tx,0,tz),
      outgoing:world(rx,0,rz),receiver:[sx,sy,12]};
  });
}
export function reference(x,y,options){
  const sum=[0,0,0];
  for(const p of paths(x,y,options))if(!p.blocked)for(let i=0;i<3;i++)sum[i]+=p.rgb[i];
  return sum;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {compile}=await import('../src/compile.mjs');
  const {validate}=await import('../verify/index.mjs');
  const c=compile(entry,{portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  assert.equal(c.proof.ok,true);
  assert.equal(c.report.rayPlan.features.solarCaustics,true);
  assert.equal(c.meta.cinema.raySunPaths,9);
  const {instantiate}=await import('../wl.mjs');
  const program=instantiate(c),uniform=c.meta.layout.uniforms.addr>>2;
  program.init();
  for(const [key,degrees] of Object.entries(rotations))for(let stop=0;stop<4;stop++){
    for(const code of [key,'Digit'+stop]){program.key(code,1);program.key(code,0);}
    program.tick();
    program.view(0,320,180);
    const angle=degrees*Math.PI/180;
    assert.ok(Math.abs(program.state('mirror-fold.angle')-angle)<1e-6);
    assert.equal(program.state('mirror-fold.stopX'),Math.fround(stops[stop]));
    assert.ok(Math.abs(program.f32[uniform]-Math.cos(angle))<1e-6);
    assert.ok(Math.abs(program.f32[uniform+1]-Math.sin(angle))<1e-6);
  }
  // Refract by angles and differentiate the resulting intercept, without
  // using the derivative of the rational map.
  function intercept(u){
    const {tilt}=angles(u);
    const r=tilt+Math.asin(ior*Math.sin(Math.asin(tx)-tilt));
    return 3+u+4*Math.tan(r);
  }
  const [x0,y0,x1,y1]=crop;
  let pixels=0,worstSlope=0,leastMissing=1,leastUnblocked=Infinity;
  for(const angle of Object.values(rotations))for(let x=x0;x<x1;x++)for(let y=y0;y<y1;y++){
    const rays=paths(x,y,{angle}),full=reference(x,y,{angle});
    const [a,b,c]=rays.map(p=>p.u),r=rays[0].localX;
    // Vieta's relations certify all three distinct roots of the cubic.
    assert.deepEqual(rays.map(p=>Math.sign(p.jacobian)),[1,-1,1]);
    assert.ok(a<b&&b<c&&Math.abs(a+b+c-r)<1e-12);
    assert.ok(Math.abs(a*b+b*c+a*c+a2)<1e-12&&Math.abs(a*b*c-r*a2)<1e-12);
    const stopped=[0,0,0];
    for(const [i,p] of rays.entries()){
      const h=1e-5;
      assert.ok(Math.abs(intercept(p.u)-r)<1e-12);
      const slope=(intercept(p.u+h)-intercept(p.u-h))/(2*h);
      worstSlope=Math.max(worstSlope,Math.abs(slope-p.jacobian));
      // Check the world-space connection and the exit normal from Snell.
      const diff=p.inside.map((t,j)=>ior*t-p.outgoing[j]),len=Math.hypot(...diff);
      for(let j=0;j<3;j++){
        assert.ok(Math.abs(diff[j]/len-p.normal[j])<1e-12);
        assert.ok(Math.abs(p.exit[j]+4*p.outgoing[j]/p.outgoing[2]-p.receiver[j])<1e-12);
      }
      const settings={stop:i+1,angle};
      const blocked=paths(x,y,settings).filter(q=>q.blocked);
      assert.deepEqual(blocked.map(q=>q.u),[p.u]);
      const left=reference(x,y,settings);
      for(let j=0;j<3;j++){
        assert.ok(Math.abs(left[j]+p.rgb[j]-full[j])<1e-12);
        stopped[j]+=left[j];
        leastMissing=Math.min(leastMissing,1-p.rgb[j]/full[j]);
        leastUnblocked=Math.min(leastUnblocked,left[j]);
      }
    }
    for(let j=0;j<3;j++)assert.ok(Math.abs(stopped[j]-2*full[j])<1e-12&&full[j]<1);
    pixels++;
  }
  assert.ok(worstSlope<1e-8&&leastMissing>.45&&leastUnblocked>.1);
  let singles=0;
  const [x2,y2,x3,y3]=singleCrop;
  for(const angle of Object.values(rotations))for(let x=x2;x<x3;x++)for(let y=y2;y<y3;y++){
    const rays=paths(x,y,{angle});
    assert.equal(rays.length,1);
    const [p]=rays;
    assert.ok(p.localX>map(-turn)+.07&&p.jacobian>0);
    assert.ok(Math.abs(intercept(p.u)-p.localX)<1e-12);
    assert.deepEqual(reference(x,y,{angle}),p.rgb);
    singles++;
  }
  assert.throws(()=>roots(map(turn)),/Singular/);
  // Flux per unit y crossing a receiver strip equals the incident flux
  // over its three preimages. Compare in air after both Fresnel losses.
  // The glass chord and its RGB absorption are constant across this beam.
  const {forward}=await import('./focus-reference.mjs');
  function integrate(f,a,b){
    const n=256,h=(b-a)/n;
    let sum=f(a)+f(b);
    for(let i=1;i<n;i++)sum+=(i%2?4:2)*f(a+i*h);
    return sum*h/3;
  }
  const received=integrate(r=>paths(159.5+r*450/13.996,89.5)
    .reduce((sum,p)=>sum+p.pass*p.gain*p.outgoing[2],0),-.1,.1);
  const right=roots(.1);
  const sent=roots(-.1).reduce((sum,left,i)=>sum+Math.abs(integrate(u=>{
    const slope=Math.tan(angles(u).tilt);
    return .8*forward(3+slope,0,{k:1}).pass;
  },left,right[i])),0);
  assert.ok(Math.abs(received-sent)<1e-9);
  console.log({pixels,singles,worstSlope,leastMissing,leastUnblocked,received,sent,
    axis:[0,1,2,3].map(stop=>reference(159.5,89.5,{stop}))});
}
