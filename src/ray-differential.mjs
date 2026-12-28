// Differentiate the *accepted* optical connection, including the change of
// intercept at each physical face. No second implementation of Snell's law.
// Unsupported closures and nonsmooth events keep the full probe path.
export function solarDifferentials(normals,spacing,guided=false){
  return `
struct NormalGradient { n:vec3f, dx:vec3f, dy:vec3f }
struct BeamGradient { x:vec3f, y:vec3f, u:vec3f, v:vec3f, valid:bool }
${guided?`fn solarBend(eta:f32,ci:f32,ct:f32)->f32{
  if(eta==1.){return 0.;}
  return (eta-1.)*(eta+1.)/(eta*ci+ct);
}
`:''}${normals.map(([id,fn])=>fn).join('\n')}
fn solarSlope(id:u32,p:vec3f,face:vec3f,tint:vec4f,u:vec3f,v:vec3f)->NormalGradient{
  switch id {
    ${normals.map(([id])=>`case ${id}u:{return solarSlope${id}(p,face,tint,u,v);}`).join('\n    ')}
    default:{return NormalGradient();}
  }
}
// A differential normal discards changes of length. The sign follows the
// *actual* side selected at the crossing, including transmission back to air.
fn solarNormalDelta(n:vec3f,dn:vec3f,inv:f32)->vec3f{
  return (dn-n*dot(dn,n))*inv;
}
fn solarTurn(s:BeamGradient,p:vec3f,d:vec3f,t:f32,m:RayInterface,tag:vec4f,face:vec3f)->BeamGradient{
  let g=m.ng;
  let incidence=-dot(d,g);
  let pad=${spacing};
  if(incidence<=pad*max(abs(dot(g,s.u)),abs(dot(g,s.v)))+1e-5){return BeamGradient();}
  let a=s.x+t*s.u;
  let b=s.y+t*s.v;
  let x=a+d*(dot(g,a)/incidence);
  let y=b+d*(dot(g,b)/incidence);
  if(m.eta==1.){return BeamGradient(x,y,s.u,s.v,true);}
  let corners=rayFaces[u32(tag.y)];
  if(any(corners.na.xyz!=corners.nb.xyz)||any(corners.na.xyz!=corners.nc.xyz)){
    return BeamGradient();
  }
  let raw=solarSlope(u32(tag.x),p,face,corners.tint,x,y);
  let n=m.n;
  let len2=dot(raw.n,raw.n);
  if(!(len2>1e-9)){return BeamGradient();}
  let inv=sign(dot(raw.n,n))*inverseSqrt(len2);
  let mismatch=raw.n*inv-n;
  // The grazing limiter or a face fallback has intervened. Do not
  // extrapolate a smooth material derivative through that decision.
  if(dot(mismatch,mismatch)>1e-10){return BeamGradient();}
  let nx=solarNormalDelta(n,raw.dx,inv);
  let ny=solarNormalDelta(n,raw.dy,inv);
  let ci=-dot(n,d);
  let o=m.inside;
  let ct=-dot(n,o);
  let dc=max(abs(dot(nx,d)+dot(s.u,n)),abs(dot(ny,d)+dot(s.v,n)));
  let eta=m.eta;
  if(ci<=pad*dc+1e-5||ct<=1e-5||ct*ct<=2.*pad*eta*eta*ci*dc+1e-6){return BeamGradient();}
  // For o = eta*d + beta*n, o.do = 0 determines the normal component
  // of do. Recover beta without subtracting two nearly equal cosines.
  let beta=${guided?'solarBend(eta,ci,ct)':'(eta-1.)*(eta+1.)/(eta*ci+ct)'};
  let du=eta*s.u+beta*nx;
  let dv=eta*s.v+beta*ny;
  return BeamGradient(x,y,du+n*(dot(o,du)/ct),dv+n*(dot(o,dv)/ct),true);
}
`;
}
