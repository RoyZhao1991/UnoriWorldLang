struct OpticalRay { ng:vec3f,n:vec3f,dir:vec3f,eta:f32,rough:f32,width2:f32,wave:f32 }
fn optical_ray(o:VOut,s:S_core_Medium,v:vec3f)->OpticalRay {
  let ng=normalize(o.normal)*select(-1.0,1.0,dot(o.normal,v)>=0.0);
  // At grazing angles a shading normal can reflect into its own surface.
  // Restrict only the offending component, continuously in the view angle.
  let inputN=select(ng,safe_normalize3(s.normal_),dot(s.normal_,s.normal_)>1e-9);
  let deflection=inputN-ng;
  let nv0=dot(ng,v);
  let scale=min(1.0,0.48*nv0/max(0.0001,-dot(v,deflection)));
  let n=safe_normalize3(ng+deflection*scale);
  let eta=1.0/max(1.0,s.ior_);
  let travel=refract(-v,n,eta);
  let a=clamp(s.rough_,0.06,1.0);
  let wave=2.0*max(0.0,s.slope_variance_);
  let footprint=select(normal_variance(n),s.pixel_variance_,s.pixel_variance_>=0.);
  let total=a*a*a*a+footprint+wave;
  let width2=min(1.0,total);
  return OpticalRay(ng,n,travel,eta,sqrt(sqrt(width2)),width2,wave/(a*a*a*a+wave));
}
// Unpolarized reflectance at the microfacet. Both sides have the same
// index at eta=1, including at grazing incidence.
fn dielectric(c:f32,eta:f32)->f32 {
  let ct=sqrt(max(0.0,1.0-eta*eta*(1.0-c*c)));
  let a=vec2f(c,eta*c);let b=vec2f(eta*ct,ct);
  let r=(a-b)/max(a+b,vec2f(1e-6));
  return 0.5*dot(r,r);
}
// Project a finite emitter onto the half-vector distribution. A disk of
// angular radius R has variance R²/4 per axis, compressed in half-angle
// space by 1/2 along the incidence plane and 1/(2 V.H) across it.
fn glint(ray:OpticalRay,v:vec3f,l:vec3f,nv:f32,nl:f32,radius2:f32)->f32 {
  let halfDir=v+l;
  let inv=inverseSqrt(max(dot(halfDir,halfDir),1e-37));
  let vh=saturate(dot(v,halfDir)*inv);
  let width2=min(1.0,ray.width2+radius2*0.125/max(0.001,vh));
  let nh=saturate(dot(ray.n,halfDir)*inv);
  let nh2=max(nh*nh,0.001);
  // Independent wave slopes have a Gaussian core (Beckmann). Retain
  // the long GGX tails in proportion to the intrinsic finish. Both NDFs
  // use the same width and integrate to one in projected solid angle.
  let denom=fma(nh*nh,width2-1.0,1.0);
  let ggx=width2/(3.14159265*denom*denom);
  let wave=exp((nh2-1.0)/(width2*nh2))/(3.14159265*width2*nh2*nh2);
  let distribution=mix(ggx,wave,ray.wave);
  let g=vec2f(nv,nl);
  let projected=sqrt(g*g*(1.0-width2)+width2);
  return dielectric(vh,ray.eta)*distribution*nl/(2.0*max(1e-5,dot(g.yx,projected)));
}
struct OpticalFlux { light:vec3f,weight:vec3f,visibility:f32 }
fn incident(o:VOut,s:S_core_Medium,v:vec3f,d:f32,ray:OpticalRay,distance:f32,reflected:vec3f)->OpticalFlux {
  let ng=ray.ng;let n=ray.n;let travel=ray.dir;let eta=ray.eta;
  let rough=ray.rough;let nv=saturate(dot(n,v));
  let scatter=max(s.scattering_,vec3f(0.0));
  let loss=scatter+max(s.absorption_,vec3f(0.0));
  let tau=loss*max(0.0,distance);
  let tr=select(exp(-tau),vec3f(0.0),distance<0.0);
  let albedo=scatter/max(loss,vec3f(1e-7));
  let sun=F[8].xyz;
  let nl=saturate(dot(n,sun));
  let coverage=saturate(s.foam_);
  var visibility=0.0;
  // A backlit crest can receive sunlight through the far face.
  if((nl>0.0 || coverage>0.0 || s.crest_path_>0.0) && any(F[9].xyz!=vec3f(0.0))){
    visibility=shadow_at(o.world,ng,ign(o.pos.xy));
  }
  let key=F[9].xyz*visibility;
  let g=clamp(s.phase_,-0.95,0.95);
  let k=phase_k(g);
  let phase=phase_gain(k,dot(travel,sun));
  let fill=env(probe_uv(ng),5.0)*F[8].w+irradiance(o.world,ng).rgb;
  // Single-scattering source with the incident leg attenuated as well.
  let mu=max(0.01,-dot(travel,ng));
  let path=1.0+mu/max(0.1,nl);
  let irradianceWeight=select((1.0-exp(-tau*path))/path,vec3f(1.0/path),distance<0.0);
  // A grazing sun lengthens its own path, not the path of the whole
  // sky. Use the cosine-weighted hemisphere mean for the diffuse term.
  let diffusePath=1.0+1.5*mu;
  let skyWeight=select((1.0-exp(-tau*diffusePath))/diffusePath,vec3f(1.0/diffusePath),distance<0.0);
  var volume=albedo*(skyWeight*fill+irradianceWeight*key*(0.25*nl*phase));
  // Extra forward-scattered sunlight crossing a finite wave crest.
  // Keep its colour tied to extinction, and its intensity to shadowing.
  if(s.crest_path_>0.0){
    let across=select(min(distance,s.crest_path_),s.crest_path_,distance<0.0);
    let beamTau=loss*across;
    let forward=smoothstep(0.56,0.96,dot(-v,sun));
    volume+=key*albedo*(1.0-exp(-beamTau))*exp(-beamTau)*(0.19*forward);
  }
  let amplitude=(1.0-eta)/(1.0+eta);
  let f0=amplitude*amplitude;
  let fresnel=integrated(vec3f(f0),rough,nv).x;
  let reflectance=fresnel*horizon_visibility(reflect(-v,n),ng,rough);
  var shine=0.0;
  if(visibility*nl>0.0){shine=glint(ray,v,sun,nv,nl,F[25].x*F[25].x);}
  // A thin cloud of bubbles scatters illumination from both sides.
  // Redistribute a portion of the incident energy over the sphere.
  let wrap=0.36*coverage;
  // A finite membrane admits light through the opposing face. Split the
  // diffuse budget between the two sides, attenuating the transmitted ray.
  var diffuse=fill+key*mix(nl,0.25,wrap);
  if(s.thickness_>0.0 && coverage>0.0){
    let back=saturate(-dot(n,sun));
    let through=0.46*exp(-tau*0.5);
    diffuse+=key*through*(1.0-wrap)*(back-nl);
  }
  var local=mix(volume*(1.0-fresnel)+reflected*reflectance+key*(3.14159265*shine),
                0.81*diffuse,coverage);
  /*emitters*/
  // Single scattering from local emitters, integrated along a short homogeneous
  // segment. Both legs attenuate, giving integral (1-exp(-2*tau))/2. The
  // isotropic 1/4 factor matches the direct-light normalization above.
  let scatterWeight=albedo*(vec3f(1.0)-tr*tr)*(0.125*(1.0-k*k)*(1.0-coverage));
  // Finite lights obey the same bounds, falloff and source radius as
  // opaque surfaces. Broaden the distribution before evaluating the glint.
  for(var mask=local_lights(o.world,u32(F[9].w));mask!=0u;mask=mask&(mask-1u)){
    let lamp=lamps.items[firstTrailingBit(mask)];
    let delta=lamp.p.xyz-o.world;
    let r2=lamp.p.w*lamp.p.w;
    let dist2=dot(delta,delta);
    if(dist2>=r2){continue;}
    let dir=delta*inverseSqrt(max(dist2,1e-7));
    let falloff=1.0-(dist2/r2)*(dist2/r2);
    let intensity=lamp.c.rgb/*spot*/*cone_gain(firstTrailingBit(mask),dir)/*end-spot*/*(falloff*falloff/(dist2+0.35));
    let denom=max(0.001,1.0-k*dot(travel,dir));
    local+=intensity*scatterWeight/(denom*denom);
    let facing=saturate(dot(n,dir));
    if(dot(ng,dir)<=0.0 || facing<=0.0){continue;}
    let size=max(0.0,lamp.c.w);
    let spec=glint(ray,v,dir,nv,facing,size*size/(dist2+size*size+1e-6));
    local+=intensity*mix(3.14159265*spec,0.81*facing,coverage);
  }
  /*end-emitters*/
  var weight=(1.0-fresnel)*(1.0-coverage)*tr;
  // The backdrop already travelled through the eye segment. Factor its
  // in-scattering out once, including the case of a transparent boundary.
  if(HEIGHT_FOG && F[10].w>0.0 && F[26].w<=0.0){
    let air=air_color(-v);
    let eye=air_fraction(F[4].y,-v.y,d);
    var veil=0.0;
    // Unresolved waves overlap at grazing angles. Their additional
    // optical path vanishes at the eye, on flat water and in clear air.
    if(s.slope_variance_>0.0){
      let elevation=dot(ng,v);
      let extra=d*s.slope_variance_/max(1e-6,elevation*elevation);
      veil=air_fraction(o.world.y,0.0,min(SKY_DISTANCE,extra));
    }
    weight*=1.0-veil;
    local=mix(local,air,eye+(1.0-eye)*veil)-weight*eye*air;
  }
  return OpticalFlux(local,weight,visibility);
}
// A valid planar view covers the sky too. Coverage of its geometry
// (sample alpha) and validity of the capture (p.z) are independent.
// Keep screen reads out of the deep entry point's static resource set,
// including when finite and deep surfaces coexist in one shader module.
struct ReflectionField { color:vec3f, sky:vec3f, confidence:f32 }
fn reflection_field(o:VOut,v:vec3f,r:vec3f,ray:OpticalRay)->ReflectionField {
  var plane=vec4f(0.0);
  var confidence=0.0;
  /*planar*/
  if(abs(o.plane)<0.0001 && abs(dot(ray.ng,F[24].xyz))>0.999){
    let p=plane_uv(v,r);
    if(p.z>0.0){
      let radius=0.5*f32(textureDimensions(mirrorMap).y)*length(F[1].xyz)*ray.rough*ray.rough;
      let lod=0.5*log2(1.0+radius*radius);
      plane=textureSampleLevel(mirrorMap,mirrorSmp,p.xy,lod);
      confidence=p.z;
    }
  }
  /*end-planar*/
  if(confidence*plane.a>=1.0){return ReflectionField(plane.rgb,vec3f(0.0),1.0);}
  var sky=env(probe_uv(r),spec_band(ray.rough))*F[8].w;
  // Captured geometry already contains aerial perspective. Only the
  // missing background travels from the distant sky to this contact.
  if(HEIGHT_FOG && F[10].w>0.0 && F[26].w<=0.0){
    sky=mix(sky,air_color(r),air_fraction(o.world.y,r.y,SKY_DISTANCE));
  }
  return ReflectionField(plane.rgb+sky*(1.0-plane.a),sky,confidence);
}
// In the optically deep limit the transmitted background is exactly zero.
// No colour or depth copy and no screen-space walk are needed.
fn infinite_medium(o:VOut,s:S_core_Medium,v:vec3f,d:f32)->vec3f {
  let ray=optical_ray(o,s,v);
  let field=reflection_field(o,v,reflect(-v,ray.n),ray);
  let reflected=mix(field.sky,field.color,field.confidence);
  return incident(o,s,v,d,ray,-1.0,reflected).light;
}
/*background*/
// One optical stratum. Read only the preceding resolved frame, never a
// texture being rendered to. All transport happens before tone mapping.
@group(2) @binding(1) var backdrop:texture_2d<f32>;
@group(2) @binding(2) var behindZ:texture_2d<f32>;
@group(2) @binding(3) var behindSmp:sampler;
/*display*/
@group(2) @binding(4) var behindDisplay:texture_2d<f32>;
var<private> passedDisplay:vec4f;
/*end-display*/
fn background_z(uv:vec2f)->f32 {
  let extent=textureDimensions(behindZ);
  let p=clamp(vec2i(uv*vec2f(extent)),vec2i(0),vec2i(extent)-1);
  let z=textureLoad(behindZ,p,0);
  return select(z.x+z.y,z.x,SCREEN_RAYS);
}
// Check the entire colour filter, including depth discontinuities at the
// silhouette of a surface piercing the interface.
fn footprint_z(uv:vec2f)->vec4f {
  var z=textureGather(0,behindZ,behindSmp,uv);
  if(!SCREEN_RAYS){z+=textureGather(1,behindZ,behindSmp,uv);}
  return z;
}
fn nearest_z(q:vec4f)->f32 {
  let near=min(q.xy,q.zw);
  return min(near.x,near.y);
}
fn image_delta(dir:vec3f,uv:vec2f)->vec3f {
  let f=dot(dir,F[3].xyz);
  return vec3f(vec2f(dot(dir,F[0].xyz),-dot(dir,F[1].xyz))*0.5-f*(uv-0.5),f);
}
fn border(uv:vec2f)->f32 {
  return 0.5-max(abs(uv.x-0.5),abs(uv.y-0.5));
}
// Project a reflected ray into the undistorted depth image. Sky, missing
// intersections and the viewport fringe smoothly return to the probe.
// Sum of .06 * 1.85^i at the twelve existing probes.
const REFLECTION_STEPS=array<f32,12>(0.06, 0.171, 0.37635, 0.7562475, 1.45905788, 2.75925707, 5.16462558, 9.61455732, 17.846931, 33.0768224, 61.2521215, 113.376425);
fn reflected_light(uv:vec2f,z:f32,r:vec3f,rough:f32,world:vec3f)->vec3f {
  if(rough>=0.5){return world;}
  let dir=image_delta(r,uv);
  // Parametrise by view depth. All primary probes are independent of
  // texture results and use the same geometric series at any distance.
  var t=0.0;
  for(var j=0;j<12;j++){
    var hi=REFLECTION_STEPS[j];
    let w=1.0+hi*dir.z;
    if(w<=0.0){break;}
    var p=uv+dir.xy*(hi/w);
    if(border(p)<=0.0){break;}
    let depth=z*w;
    var d=background_z(p);
    if(d<=depth){
      for(var k=0;k<3;k++){
        let m=(t+hi)*0.5;
        let dz=1.0+m*dir.z;
        let q=uv+dir.xy*(m/dz);
        let zq=background_z(q);
        if(zq>z*dz){t=m;}else{hi=m;p=q;d=zq;}
      }
      let confidence=1.0-smoothstep(0.04,0.22,abs(z*(1.0+hi*dir.z)-d)/max(d,0.001));
      let a=confidence*smoothstep(0.0,0.045,border(p))*(1.0-smoothstep(0.11,0.50,rough));
      return mix(world,textureSampleLevel(backdrop,behindSmp,p,0.0).rgb,a);
    }
    t=hi;
  }
  return world;
}
fn transmit(o:VOut,s:S_core_Medium,v:vec3f,d:f32,z:f32)->vec3f {
  let uv=o.pos.xy/vec2f(textureDimensions(backdrop));
  let ray=optical_ray(o,s,v);
  let n=ray.n;let ng=ray.ng;let eta=ray.eta;let travel=ray.dir;
  let sun=F[8].xyz;
  let lens=select(n,safe_normalize3(s.focus_normal_),dot(s.focus_normal_,s.focus_normal_)>1e-9);
  let beam=refract(-sun,lens,eta);
  let x=dpdx(o.world);let y=dpdy(o.world);
  let beamX=dpdx(beam);let beamY=dpdy(beam);
  // The four-sample mask is zero below its first quantisation step.
  // Evaluate derivatives first, then skip all texture walks for open holes.
  if(s.coverage_<0.125){return vec3f(0.0);}
  // The eye is inside the medium. Trace the exit cone and use the
  // reflected ray alone beyond the critical angle (total internal reflection).
  if(s.boundary_ && F[26].w>0.0){
    let inward=-safe_normalize3(s.normal_);
    let face=select(ng,inward,dot(inward,v)>0.0);
    let outgoing=refract(-v,face,max(1.0,s.ior_));
    let r=reflect(-v,face);
    let fill=F[27].xyz*F[8].w*0.32;
    let back=reflected_light(uv,z,r,ray.rough,fill);
    if(dot(outgoing,outgoing)<0.5){return back;}
    let sky=env(probe_uv(outgoing),spec_band(ray.rough))*F[8].w;
    let beyond=reflected_light(uv,z,outgoing,ray.rough,sky);
    return mix(beyond,back,dielectric(saturate(-dot(face,outgoing)),eta));
  }
  let through=max(0.001,-dot(travel,ng));
  let delta=image_delta(travel,uv);
  // For a fixed receiving plane its signed depth is affine in screen UV.
  // Project once, instead of rebuilding a world ray for every correction.
  let planeXY=vec2f(dot(F[5].xyz,ng),-dot(F[6].xyz,ng))*2.0;
  let origin=d*dot(v,ng);
  let base=origin/z;
  let cap=select(62000.0,s.thickness_,s.thickness_>0.0);
  let initial=background_z(uv);
  // Intersect a local plane through the background, then correct the
  // estimate using the depth at the refracted coordinate. A foreground
  // silhouette must never be pulled into the transmitted image.
  var h=clamp((initial-z)*base,0.0,cap);
  var q=uv;
  var bottom=initial;
  // For a free surface, a floating object can end before the ray
  // reaches the depth of the receiver. A miss sees the liquid, not a
  // repeated copy of the last texel on the solid. Estimate the zero of
  // background depth minus ray depth with a bounded secant step.
  if (initial>=61999.0){
    // Sky has no finite receiver. No need to walk the backdrop.
  }else if(s.boundary_ && s.thickness_<=0.0 && delta.z>0.06){
    var previous=0.0;
    var gap=max(0.0,initial-z);
    var len=min(h/through,gap/delta.z);
    let extent=vec2f(textureDimensions(behindZ));
    h=cap;
    for(var k=0;k<3;k++){
      let depth=z+delta.z*len;
      let p=uv+delta.xy*(len/depth);
      if(border(p)<=0.0){break;}
      let hits=footprint_z(p);
      let near=nearest_z(hits);
      let far=-nearest_z(-hits);
      let f=fract(p*extent-0.5);
      let hit=mix(mix(hits.w,hits.z,f.x),mix(hits.x,hits.y,f.x),f.y);
      let residual=hit-depth;
      let tol=max(0.003*z,0.04*len);
      if(hit>=61999.0 || far-near>4.0*tol){break;}
      if(hit<=z){
        if(gap<tol){h=0.0;}
        break;
      }
      if(abs(residual)<tol || (len<tol && abs(residual)<2.0*tol)){
        q=p;bottom=hit;h=len*through;break;
      }
      let slope=(gap-residual)/max(abs(len-previous),0.00001)*sign(len-previous);
      let step=residual/max(slope,delta.z);
      previous=len; gap=residual;
      len=max(0.0,len+step);
    }
  }else{
    // A steep depth step behind the waterline may be a nearer immersed
    // object, not an occluder. Probe close to the entry point before using
    // a distant bed as the first estimate. Reject in-front samples.
    if(h>0.06*z){
      let probe=0.06*z/through;
      let dz=z+delta.z*probe;
      let p=uv+delta.xy*(probe/max(0.0001,dz));
      if(dz>0.0 && border(p)>0.0){
        let candidate=background_z(p);
        let depth=(base-dot(planeXY,p-uv))*candidate-origin;
        if(candidate>z && depth>0.0 && candidate<initial){h=min(h,depth);}
      }
    }
    for(var k=0;k<2;k++){
      let len=h/through;
      let screenZ=z+delta.z*len;
      if(screenZ<=0.0){break;}
      let offset=delta.xy*len/screenZ;
      var p=uv+offset;
      let depths=footprint_z(p);
      var hit=nearest_z(depths);
      var below=(base-dot(planeXY,p-uv))*hit-origin;
      if(border(p)<=0.0 || hit<=z || below<=0.0 || hit>=61999.0 || (below<0.5*h && k>0)){
        // The refracted sample is hidden. Contract toward the last valid
        // point rather than snapping the entire offset back to zero.
        let start=q;
        let remaining=p-q;
        var fraction=0.5;
        for(var j=0;j<4;j++){
          p=q+fraction*remaining;
          hit=nearest_z(footprint_z(p));
          below=(base-dot(planeXY,p-uv))*hit-origin;
          if(border(p)>0.001 && hit>z && hit<61999.0 && below>=0.65*h){
            q=p;bottom=hit;
          }
          fraction*=0.5;
        }
        // A partially covered MSAA pixel can still contain a foreground tint.
        let span=length((q-start)*vec2f(textureDimensions(backdrop)));
        q=mix(start,q,max(0.0,1.0-1.5/max(0.01,span)));
        break;
      }
      // Gather order is bottom-left, bottom-right, top-right, top-left.
      // The same sample as a nearest lookup is already in the footprint.
      let upper=fract(p*vec2f(textureDimensions(behindZ)))>=vec2f(0.5);
      let pair=select(depths.xy,depths.wz,upper.y);
      let center=select(pair.y,pair.x,upper.x);
      // Correct by the local screen-depth slope. A diverging lookup at a
      // silhouette must not pull an entire object into the background.
      let next=min(cap,(base-dot(planeXY,p-uv))*center-origin);
      q=p;bottom=hit;
      // Thickness-limited paths often hit the same point twice. A second
      // footprint cannot move it unless the silhouette guard would run.
      if(next==h && below>=0.5*h){break;}
      h=next;
    }
  }
  let distance=h/through;
  let r=reflect(-v,n);
  var reflected=vec3f(0.0);
  if(dot(r,ng)>-max(0.02,ray.rough*ray.rough) && s.foam_<1.0){
    let field=reflection_field(o,v,r,ray);
    reflected=field.color;
    if(field.confidence<1.0){
      reflected=mix(reflected_light(uv,z,r,ray.rough,field.sky),field.color,field.confidence);
    }
  }
  let flux=incident(o,s,v,d,ray,distance,reflected);
  // Fully extinguished paths need no backdrop or caustic sample.
  if(all(flux.weight==vec3f(0.0))){return max(vec3f(0.0),flux.light);}
  let visibility=flux.visibility;let nl=saturate(dot(n,sun));
  // Receiver-plane focusing from the Jacobian of the transmitted solar
  // direction. Hold the path length fixed across silhouettes.
  let span=h/max(0.15,-dot(ng,beam));
  let dx=x+span*beamX;let dy=y+span*beamY;
  let area=abs(dot(cross(x,y),ng));
  let ratio=area/max(1e-9,abs(dot(cross(dx,dy),ng)));
  let focusing=1.0+saturate(s.caustics_)*(clamp(ratio,0.4,2.25)-1.0)*nl*visibility*
    saturate(dot(F[9].xyz,vec3f(0.33333)))*select(0.0,1.0,bottom<61999.0);
  let beamWeight=flux.weight;
  var ground=textureSampleLevel(backdrop,behindSmp,q,0.0).rgb;
  // Reuse the validated central depth. Dispersion is evaluated at the
  // six wavelengths used by the conductor tables. Reject foreground taps.
  if(s.abbe_>=1.0 && distance>0.00001 && bottom<61999.0 && ray.rough<0.68){
    let lambda=array<f32,6>(0.44,0.48,0.52,0.56,0.61,0.66);
    let bias=array<f32,6>(0.54,0.46,0.43,0.57,0.55,0.45);
    let nD=max(1.0,s.ior_);
    let B=(nD-1.0)/(s.abbe_*(1.0/(0.48613*0.48613)-1.0/(0.65627*0.65627)));
    var resolved=vec3f(0.0);
    let path=min(distance,18.0);
    let centerOffset=delta.xy*path/max(0.01,z+path*delta.z);
    for(var i=0u;i<6u;i++){
      let etaI=1.0/max(1.0,nD+B*(1.0/(lambda[i]*lambda[i])-1.0/(0.58756*0.58756)));
      let deltaI=image_delta(refract(-v,n,etaI),uv);
      let change=deltaI.xy*path/max(0.01,z+path*deltaI.z)-centerOffset;
      let sampleUV=q+clamp(change,vec2f(-0.014),vec2f(0.014));
      let channel=2u-i/2u;
      var amount=ground[channel];
      if(border(sampleUV)>0.0 && background_z(sampleUV)>z){
        amount=textureSampleLevel(backdrop,behindSmp,sampleUV,0.0)[channel];
      }
      let fi=dielectric(saturate(dot(n,v)),etaI);
      let original=dielectric(saturate(dot(n,v)),eta);
      let ft=clamp((1.0-fi)/max(0.001,1.0-original),0.92,1.08);
      resolved[channel]+=bias[i]*(amount*ft+reflected[channel]*(1.0-ft));
    }
    ground=mix(ground,resolved,1.0-smoothstep(0.16,0.68,ray.rough));
  }
  /*display*/
  let display=textureSampleLevel(behindDisplay,behindSmp,q,0.0);
  passedDisplay=vec4f(display.rgb*beamWeight,display.a*max(beamWeight.r,max(beamWeight.g,beamWeight.b)));
  /*end-display*/
  return max(vec3f(0.0),flux.light+beamWeight*(ground*focusing));
}
/*end-background*/
