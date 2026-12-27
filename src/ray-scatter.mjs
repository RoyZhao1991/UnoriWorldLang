// Intersect [0, span] with the sphere and the forward half of a spot.
// Work around the closest approach to the lamp to avoid cancellation
// for a small source far from the segment origin. For near-degenerate
// cones keep the enclosing sphere. rayBeam always checks the real cutoff.
const clipping=`
  let cone=lamps.cones[i];
  if(cone.w>0.){
    let v=dot(cone.xyz,d);
    let z=dot(cone.xyz,nearby);
    let c=cone.w*cone.w;
    let a=v*v-c*dd;
    let b=z*v-c*dot(nearby,d);
    let q=z*z-c*dot(nearby,nearby);
    let det=b*b-a*q;
    if(abs(a)>.000002&&det>0.){
      let root=-b-select(-sqrt(det),sqrt(det),b>=0.);
      let t0=root/a;
      let t1=q/root;
      let first=mid+min(t0,t1);
      let last=mid+max(t0,t1);
      if(a<0.){
        lo=max(lo,first);
        hi=min(hi,last);
        if(z+v*((lo+hi)*.5-mid)<0.){return vec2f(0.);}
      }else if(v>0.){
        lo=max(lo,last);
      }else{
        hi=min(hi,first);
      }
    }else if(det==0.&&a>.000002&&all(nearby==vec3f(0.))){
      // A line through the tip has a double root and only one lit side.
      if(v>0.){lo=max(lo,mid);}else{hi=min(hi,mid);}
    }else if(a<0.&&det<-.000002*dot(nearby,nearby)){
      return vec2f(0.);
    }
  }`;

// Emitted only for an enabled, reachable closed scattering medium.
// Light paths reuse rayTransmission, so a shadow sees its own copy of the
// current owners but cannot recurse into another scattering integral.
export function scatterWGSL(steps,phase,spots,table){
  const extra=table?`
    // The cinema light table uses world-space bit sets. A screen tile
    // cannot classify a point anywhere along a reflected/refracted ray.
    let count=u32(Q.flags.z);
    let words=(count+31u)/32u;
    var cells=vec3u(0u);
    if(count>32u){
      let pos=(x-extra.origin.xyz)*extra.scale.xyz;
      cells=(vec3u(clamp(pos,vec3f(0.),vec3f(31.)))+vec3u(0u,32u,64u))*words;
    }
    for(var j=0u;j<words;j++){
      var mask=0xffffffffu>>(32u-min(32u,count-j*32u));
      if(count>32u){mask=extra.bits[cells.x+j]&extra.bits[cells.y+j]&extra.bits[cells.z+j];}
      while(mask!=0u){
        let lamp=extra.items[j*32u+firstTrailingBit(mask)];
        mask=mask&(mask-1u);
        incoming+=rayBeam(lamp,32u,x,d,k,vec2u(0u,1u),medium.loss);
      }
    }`:'';
  return `
${phase}
// The triangle containing the lamp and all quadrature points encloses
// every direct connection between them. If its *box* is disjoint from
// all triangles, each connection stays in the current homogeneous medium.
// Include an error margin for cancellation when translating far from zero.
fn rayCandidates(x0:vec3f,d:vec3f,interval:vec2f,dt:f32,lamp:vec3f)->vec2u{
  let a=x0+d*(interval.x+.5*dt);
  let b=x0+d*(interval.y-.5*dt);
  let margin=.000008*(vec3f(1.+interval.y)+abs(x0)+abs(lamp));
  let lo=min(min(a,b),lamp)-margin;
  let hi=max(max(a,b),lamp)+margin;
  // Project the lamp triangle and each intersecting box onto its
  // normal and the two inward edge normals. Using actual support
  // values (including both endpoints) also works for nearly collinear
  // points. Rescale before taking cross products to avoid overflow.
  let u=a-lamp;
  let v=b-lamp;
  let inv=1./max(1.,max(max(hi.x-lo.x,hi.y-lo.y),hi.z-lo.z));
  let r=u*inv;
  let s=v*inv;
  let n=cross(r,s);
  let p=cross(n,r);
  let q=cross(s,n);
  let eps=2.*margin;
  let p0=min(0.,min(dot(p,u),dot(p,v)))-dot(abs(p),eps);
  let q0=min(0.,min(dot(q,u),dot(q,v)))-dot(abs(q),eps);
  let e0=min(0.,min(dot(n,u),dot(n,v)))-dot(abs(n),eps);
  let e1=max(0.,max(dot(n,u),dot(n,v)))+dot(abs(n),eps);
  let end=u32(rayScene[0].a.x);
  var base=0u;
  var bits=0u;
  var j=1u;
  while(j<end){
    let node=rayScene[j];
    j++;
    if(node.color.w==0.){
      if(any(hi<node.a.xyz)||any(lo>node.b.xyz)){j=u32(node.a.w);}
    }else{
      let lower=min(node.a.xyz,min(node.b.xyz,node.c.xyz));
      let upper=max(node.a.xyz,max(node.b.xyz,node.c.xyz));
      if(!any(hi<lower)&&!any(lo>upper)){
        // Intersection with the beam box bounds the operands even
        // for a large face near a small beam. A zero axis keeps it.
        let first=max(lower,lo)-lamp;
        let last=min(upper,hi)-lamp;
        let center=(first+last)*.5;
        let radius=(last-first)*.5;
        if(dot(center,p)+dot(radius,abs(p))<p0||dot(center,q)+dot(radius,abs(q))<q0){continue;}
        let proj=dot(center,n);
        let tol=dot(radius,abs(n));
        if(proj+tol<e0||proj-tol>e1){continue;}
        let k=j-1u;
        if(bits==0u){base=k;}
        if(k-base>=32u||(node.color.w>=2.&&rayLayerMode(u32(node.color.x))!=0u)){return vec2u(0u,1u);}
        bits|=1u<<(k-base);
      }
    }
  }
  return vec2u(base,bits);
}
// Keep a compact list of opaque blockers when a beam crosses a few
// triangles. A possible material interface or index span over 32
// sends the whole beam through the original ordered traversal.
fn rayBeamOpaque(p:vec3f,d:vec3f,limit:f32,blockers:vec2u)->u32{
  let m=abs(d);
  let axis=select(select(2u,1u,m.y>m.z),0u,m.x>max(m.y,m.z));
  let localDir=rayAxes(d,axis);
  let shear=localDir.xy/localDir.z;
  for(var mask=blockers.y;mask!=0u;mask=mask&(mask-1u)){
    let node=rayScene[blockers.x+firstTrailingBit(mask)];
    let a=rayAxes(node.a.xyz-p,axis);
    let b=rayAxes(node.b.xyz-p,axis);
    let c=rayAxes(node.c.xyz-p,axis);
    let pa=a.xy-a.z*shear;let pb=b.xy-b.z*shear;let pc=c.xy-c.z*shear;
    let w=vec3f(rayEdge(pb,pc),rayEdge(pc,pa),rayEdge(pa,pb));
    if(any(w<vec3f(0.0))&&any(w>vec3f(0.0))){continue;}
    let den=w.x+w.y+w.z;
    let det=den*localDir.z;
    if(abs(det)<1e-10){continue;}
    let dist=dot(w,vec3f(a.z,b.z,c.z))/det;
    if(dist>.0001&&dist<limit){
      // A grazing edge may disagree with the original slab intersection
      // by one ulp. Delegate these hits to the ordered traversal.
      let edge=min(abs(w.x),min(abs(w.y),abs(w.z)));
      return select(1u,2u,edge<=.00001*abs(den));
    }
  }
  return 0u;
}
fn rayBeam(lamp:Light,i:u32,x:vec3f,d:vec3f,k:f32,blockers:vec2u,loss:vec3f)->vec3f{
  let delta=lamp.p.xyz-x;
  let r2=lamp.p.w*lamp.p.w;
  let d2=dot(delta,delta);
  if(d2>=r2||!any(lamp.c.rgb>vec3f(0.))){return vec3f(0.);}
  let dist=sqrt(d2);
  let l=delta/max(dist,1e-12);
  var gain=1.;
  ${spots?'if(i<32u){gain=cone_gain(i,l);if(gain<=0.){return vec3f(0.);}}':''}
  let q=d2/r2;
  let fall=1.-q*q;
  var visible=exp(-loss*dist);
  if(blockers.y!=0u&&dist>.0001){
    var hit=2u;
    if(blockers.x!=0u){hit=rayBeamOpaque(x,l,dist,blockers);}
    if(hit==1u){return vec3f(0.);}
    if(hit==2u){visible=rayTransmission(x,l,dist);}
  }
  return lamp.c.rgb*visible*(gain*fall*fall*phase_gain(k,dot(d,l))/(d2+.35));
}
fn rayLampRange(p:vec3f,d:vec3f,span:f32,i:u32)->vec2f{
  let lamp=lamps.items[i];
  let offset=p-lamp.p.xyz;
  let dd=dot(d,d);
  let mid=-dot(offset,d)/dd;
  let nearby=offset+d*mid;
  let r2=lamp.p.w*lamp.p.w;
  let extent2=(r2-dot(nearby,nearby))/dd;
  if(extent2<=0.){return vec2f(0.);}
  let halfSpan=sqrt(extent2);
  var lo=max(0.,mid-halfSpan);
  var hi=min(span,mid+halfSpan);
  if(lo>=hi){return vec2f(0.);}${spots?clipping:''}
  return vec2f(lo,hi);
}
fn rayCell(loss:vec3f,dt:f32,decay:vec3f)->vec3f{
  // Integral of exp(-loss*t) over one cell. The small-tau expansion
  // avoids cancellation and also covers a clear colour channel.
  let tau=dt*loss;
  return select((vec3f(1.)-decay)/max(loss,vec3f(1e-30)),
    dt*(vec3f(1.)-tau*(.5-tau*(1./6.))),tau<vec3f(.001));
}
fn rayScatter(x0:vec3f,d:vec3f,span:f32,medium:RayInterior)->vec3f{
  let sun=F[8].xyz;
  let k=medium.haze.w;
  let key=F[9].rgb*phase_gain(k,dot(d,sun));
  var total=vec3f(0.);
  if(any(key>vec3f(0.))${table?'||Q.flags.z>0.':''}){
    let dt=span/${steps}.;
    let decay=exp(-dt*medium.loss);
    var seen=vec3f(1.);
    var result=vec3f(0.);
    for(var step=0u;step<${steps}u;step++){
      let x=x0+d*((f32(step)+.5)*dt);
      var incoming=vec3f(0.);
      if(any(key>vec3f(0.))){incoming=key*rayTransmission(x,sun,1e12);}${extra}
      result+=seen*incoming;
      seen*=decay;
    }
    total=result*rayCell(medium.loss,dt,decay);
  }
  if(LOCAL_LIGHTS){
    for(var i=0u;i<u32(F[9].w);i++){
      let interval=rayLampRange(x0,d,span,i);
      if(interval.y<=interval.x){continue;}
      let dt=(interval.y-interval.x)/${steps}.;
      let decay=exp(-dt*medium.loss);
      let blockers=rayCandidates(x0,d,interval,dt,lamps.items[i].p.xyz);
      // Keep extinction between the eye-side entry and the start of
      // the illuminated chord, even when no light reaches that prefix.
      var seen=exp(-medium.loss*interval.x);
      var result=vec3f(0.);
      for(var step=0u;step<${steps}u;step++){
        let x=x0+d*(interval.x+(f32(step)+.5)*dt);
        result+=seen*rayBeam(lamps.items[i],i,x,d,k,blockers,medium.loss);
        seen*=decay;
      }
      total+=result*rayCell(medium.loss,dt,decay);
    }
  }
  return total*medium.haze.rgb*.25;
}
`;
}
