// One smooth solar connection through closed boundaries. The camera,
// shadow and differential paths use the same WL closure and rayCross.
// Never multiply a completed pixel by this gain. Only the solar lobe
// receives the new direction, transmission and solid-angle density.

// Internal differential-test switch. It cannot be set by a WL program.
export const generalSolarPath=Symbol('general solar path');

export function solarFocus({layers,gradients,rough,deep,porous,overlap,focusPair}){
  const event=rough?',0u':'';
  // The general walk classifies the next hit on every iteration. A
  // bounded pair can defer this last query until the direction is final.
  // Overflow is a property of the final light path, not a Newton guess.
  const extra='tag.w>=2.&&rayLayerMode(u32(tag.x))!=0u';
  return `
struct SolarBeam { dir:vec3f, power:vec3f, mixIn:f32 }
struct SolarPath {
  leaf:array<u32,${layers}>, count:u32, outDir:vec3f, power:vec3f, weight:f32, ${focusPair?'exitPos:vec3f':'overflow:bool'}
}
// Only the central path decides visibility. Follow the smooth extension
// of each hit face for the four probes. Testing visibility at those offsets
// would turn an occluder edge into a false change of optical density.
fn rayProbe(x:vec3f,dir:vec3f,path:ptr<function,SolarPath>)->vec3f{
  var stack:RayStack;
  var p=x;
  var d=dir;
  for(var i=0u;i<${focusPair?'2u':'(*path).count'};i++){
    let id=(*path).leaf[i];
    let node=rayScene[id];
    let a=node.b.xyz-node.a.xyz;
    let b=node.c.xyz-node.a.xyz;
    let side=cross(d,b);
    let den=dot(a,side);
    if(abs(den)<1e-10){return vec3f(0.);}
    let delta=p-node.a.xyz;
    let c=cross(delta,a);
    let h=vec4f(f32(id),vec3f(dot(delta,side),dot(d,c),dot(b,c))/den);
    if(h.w<=.0001){return vec3f(0.);}
    p+=h.w*d;
    let m=rayCross(&stack,rayInterfaceAt(h,p,d,node.color),d,h${event});
    if(m.change==0||m.eta==0.||m.internal${rough?'||m.alpha>0.':''}${overlap?'||m.hidden!=0u':''}){return vec3f(0.);}
    ${focusPair?'if(i==1u){return select(vec3f(0.),m.inside,m.change<0);}\n    ':''}rayCommit(&stack,m,u32(abs(node.color.z)));
    d=m.inside;
  }
  return select(vec3f(0.),d,stack.level==0u);
}
fn rayConnect(x:vec3f,dir:vec3f,path:ptr<function,SolarPath>)->bool{
  var p=x+dir*.0002;
  var d=dir;
  var stack:RayStack;
  var previous=0u;
  var after=.0001;
  var power=vec3f(1.);
  var weight=0.;
  var count=0u;${focusPair?'':'\n  (*path).overflow=false;'}
  for(var j=0u;j<=${2*layers}u;j++){
    let h=rayHitSegment(p,d,1e12,false,after,true,previous);
    if(h.w==0.){${focusPair?`
      // The seed uses exactly the straight solar origin and threshold.
      // A miss before the first interface already answers visibility.
      if(count==0u){
        (*path).count=0u;
        (*path).power=power;
        return true;
      }`:''}
      break;
    }
    let tag=rayScene[u32(h.x)].color;${focusPair?'':`
    if(count==${layers}u){
      (*path).overflow=${extra};
      power=vec3f(0.);
      break;
    }`}
    if(tag.w<2.||rayLayerMode(u32(tag.x))==0u){
      // A stop may block the initial guess but miss the converged ray.
      power=vec3f(0.);
      after=h.w;
      continue;
    }
    if(rayLayerMode(u32(tag.x))<3u${deep?'||rayIsDeep(u32(tag.x))':''}${porous?'||rayCutout(u32(tag.x))':''}){return false;}
    p+=h.w*d;
    let m=rayCross(&stack,rayInterfaceAt(h,p,d,tag),d,h${event});
    if(m.change==0||m.eta==0.${rough?'||m.alpha>0.':''}${overlap?'||m.hidden!=0u':''}){return false;}
    weight=max(weight,m.focus);
    if(m.internal){
      // The bent incident direction can meet a side wall beyond the
      // critical angle even when a straight test would have transmitted.
      (*path).weight=weight;
      return false;
    }
    // Radiance is invariant up to the index squared (air at both ends).
    // Shading normals transform solid angle, geometric normals transform
    // area. Correct their projected cosines at each interface.
    let den=dot(m.ng,d)*dot(m.n,m.inside);
    if(den<=1e-7||dot(m.ng,m.inside)>=0.){return false;}
    let correction=dot(m.n,d)*dot(m.ng,m.inside)/den;
    power*=exp(-stack.values[stack.level].loss*h.w)*((1.-m.reflectance)*correction);
    rayCommit(&stack,m,u32(abs(tag.z)));
    previous=u32(h.x);
    (*path).leaf[count]=previous;
    count++;
    d=m.inside;${focusPair?`\n    if(count==${layers}u){break;}`:''}
    after=.0001;
  }
  if(stack.level!=0u||weight<=0.){return false;}
  (*path).count=count;
  ${focusPair?'(*path).exitPos=p;':''}
  (*path).outDir=d;
  (*path).power=power;
  (*path).weight=weight;
  return true;
}
fn raySolveSun(x:vec3f,sun:vec3f)->SolarBeam{
  var d=sun;
  var path:SolarPath;
  var missing=SolarBeam();
  for(var i=0u;i<6u;i++){
    if(!rayConnect(x,d,&path)){
      if(i==0u&&path.weight>0.){return SolarBeam(sun,vec3f(0.),path.weight);}
      break;
    }${focusPair?`
    if(path.count==0u){
      if(i==0u){return SolarBeam(sun,path.power,1.);}
      break;
    }`:''}
    // A regular closed branch has replaced straight transmission. If
    // the solve leaves its aperture, no collimated beam was found there.
    // Reinstating straight light would count the focused energy twice.
    if(i==0u){missing=SolarBeam(sun,vec3f(0.),path.weight);}
    if(dot(sun,path.outDir)<=0.){break;}
    let axis=select(vec3f(0.,0.,1.),vec3f(0.,1.,0.),abs(d.z)>.9);
    let u=unit(cross(axis,d));
    let v=cross(d,u);
    let step=.001953125;
    var g:array<vec3f,2>;
    for(var j=0u;j<2u;j++){
      let off=step*select(u,v,j!=0u);
      let a=rayProbe(x,unit(d+off),&path);
      let b=rayProbe(x,unit(d-off),&path);
      if(dot(a,b)<.9){return missing;}
      g[j]=(a-b)*256.;
    }
    let area=dot(cross(g[0],g[1]),sun);
    if(!(abs(area)>1e-5)){break;}
    let r=path.outDir-sun;
    if(dot(r,r)<4e-12){
      ${focusPair?`// The final segment cannot turn again. Query its actual visibility
      // only after convergence. An extra boundary exceeds the layer budget.
      if(path.count==${layers}u){
        let h=rayHitSegment(path.exitPos,path.outDir,1e12,false,.0001,true,path.leaf[${layers-1}]);
        if(h.w>0.){
          let tag=rayScene[u32(h.x)].color;
          if(${extra}){return SolarBeam();}
          path.power=vec3f(0.);
        }
      }`:'if(path.overflow){return SolarBeam();}'}
      return SolarBeam(d,path.power/abs(area),path.weight);
    }
    let du=dot(cross(r,g[1]),sun)/area;
    let dv=dot(cross(g[0],r),sun)/area;
    d=unit(d-du*u-dv*v);
  }
  return missing;
}
fn raySunlight(x:vec3f,sun:vec3f)->SolarBeam{
  if(rayOccupants.level!=0u){return SolarBeam();}
  ${gradients?'let saved=rayTravel;rayTravel=0.;':''}
  let result=raySolveSun(x,sun);
  ${gradients?'rayTravel=saved;':''}
  return result;
}
`;
}
