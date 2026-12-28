// A regular but ill-conditioned solar image. Every point has ONE direct
// root. An almost-correct outgoing direction can still correspond to a
// different input direction many apparent root widths away.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const base=readFileSync(new URL('../acceptance/07/mirror-focus.wl',import.meta.url),'utf8');
const epsilon=1/256,alpha=.5;
export const point=[162,22],crop=[162,20,163,26];
const pixel=13.996/450;
// At x=162, uv.x = 162.5/320 = 65/128 exactly in f32. Locate the
// stationary centre of the wave at that pixel's unfolded world position.
const center=Math.fround(2.5*pixel);

// The glass occupies y=[1.65,3.15]. The vertical solar rays through the
// measured strip cross it, while the reflected eye rays pass underneath.
// Light intensity scales with the minimum slope, keeping the peak in HDR.
export const source=base.slice(base.indexOf('use s from'))
  .replace('Folded sunlight','One compressed solar image')
  .replace('rayTriangles:18','rayTriangles:16,raySunPaths:9')
  .replace(/state k:[\s\S]*?(?=mesh Cell)/,'')
  .replace(/let slope=[^\n]+\n +n=normalize[^\n]+/,`let u=f.world.x-${center}
      let r=${epsilon}*u+${alpha}*u*u*u
      let outgoing=normalize(vec3(r-u,0.0,4.0))
      n=normalize(vec3(0.0,0.0,1.5)-outgoing)`)
  .replace('ior:f.tint.w,caustics:f.tint.z','ior:1.5,caustics:1.0')
  .replace(/  sun\{[^\n]+/,`  sun{dir:vec3(0.0,0.0,-1.0),color:vec3(${epsilon}),ambient:0.0}`)
  .replace(/  if glass \{[\s\S]*$/,`  draw Cell with Lens at transform(vec3(0.0,2.4,7.0),NO_ROTATION,vec3(1.2,0.75,1.0))
}
`);
export const single=source.replace('raySunPaths:9','raySunPaths:1');

// F(u) = epsilon*u + alpha*u³ has F'(u) >= epsilon. Invert it by the
// hyperbolic triple-angle identity rather than by tracing backwards.
const scale=Math.sqrt(epsilon/(3*alpha));
function inverse(r){
  return 2*scale*Math.sinh(Math.asinh(r/(2*alpha*scale**3))/3);
}
export function reference(x,y){
  const px=(x-159.5)*pixel,py=(89.5-y)*pixel;
  assert.ok(py>1.65&&py*9.996/13.996<1.65&&Math.abs(px)<.5,'Reference requires an unobstructed eye and a covered source');
  const r=px-center,u=inverse(r);
  assert.ok(Math.abs(center+u)<1.2);
  const jacobian=epsilon+3*alpha*u*u;
  const dir=Math.atan((r-u)/4);
  const tilt=Math.atan2(-Math.sin(dir),1.5-Math.cos(dir));
  const ci=Math.cos(tilt),ct=Math.cos(dir-tilt);
  const s=(1.5*ci-ct)/(1.5*ci+ct),p=(ci-1.5*ct)/(ci+1.5*ct);
  const pass=.96*(1-(s*s+p*p)/2);
  const eye=Math.hypot(px,py,13.996),nv=13.996/eye,nl=Math.cos(dir);
  const edge=.8*(1+(px*Math.sin(dir)+13.996*nl)/eye)-.5;
  const diffuse=(1+edge*(1-nv)**5)*(1+edge*(1-nl)**5);
  // The receiving cosine cancels the projected area correction. The
  // glass chord is two metres for all normally incident parallel rays.
  const flux=epsilon*diffuse*pass/jacobian;
  return [.04,.08,.16].map((loss,i)=>(.5+.1*i)*flux*Math.exp(-2*loss));
}

// Counterexample to accepting roots by outgoing angular residual alone.
// In the meridional plane trace back from the centre through both faces.
// Return the first such apparent solution from an off-axis search.
export function apparentRoot(){
  function residual(t){
    const u=4*Math.tan(t);
    const outgoing=Math.atan2((epsilon-1)*u+alpha*u**3,4);
    const tilt=Math.atan2(-Math.sin(outgoing),1.5-Math.cos(outgoing));
    const inside=tilt-Math.asin(Math.sin(t+tilt)/1.5);
    return -1.5*Math.sin(inside);
  }
  let angle=-Math.atan(.125);
  const h=1e-7;
  for(let i=0;i<12;i++){
    const r=residual(angle),slope=(residual(angle+h)-residual(angle-h))/(2*h);
    const correction=r/slope;
    if(Math.abs(r)<2e-6)return {i,angle,residual:r,correction};
    angle-=Math.atan(Math.max(-.03125,Math.min(.03125,correction)));
  }
  throw Error('Off-axis search missed the compressed region');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const {compile}=await import('../src/compile.mjs');
  const {validate}=await import('../verify/index.mjs');
  const {mem,src}=await import('./util.mjs');
  for(const [code,n] of [[single,1],[source,9]]){
    const c=compile(mem,{...src(code),portable:true,verify:validate});
    assert.deepEqual(c.diags.json(),[]);
    assert.equal(c.proof.ok,true);
    assert.equal(c.meta.cinema.raySunPaths,n);
    assert.ok(c.report.rayPlan.features.solarDifferentials);
  }
  for(let y=crop[1];y<crop[3];y++){
    const rgb=reference(point[0],y);
    assert.ok(rgb.every(v=>v>.4&&v<.5));
  }
  const candidate=apparentRoot();
  assert.ok(Math.abs(candidate.residual)<2e-6);
  assert.ok(Math.abs(candidate.angle)>.0002&&Math.abs(candidate.correction)>.0002);
  console.log({point,crop,center,rgb:reference(...point),candidate});
}
