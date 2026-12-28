// Solve each smooth solar connection through closed boundaries. The camera,
// shadow and differential paths use the same WL closure and rayCross.
// Never multiply a completed pixel by this gain. Only the solar lobe
// receives the new direction, transmission and solid-angle density.

// Internal differential-test switch. It cannot be set by a WL program.
import {guidedSearch} from './solar-search.mjs';
import {diskFootprint} from './solar-disk.mjs';
import {solarDifferentials} from './ray-differential.mjs';
import {solarCrossing} from './ray-volumes.mjs';
export const solarLowering=Symbol('solar compiler options');
export const generalSolarPath=Symbol('general solar path');

function tangentFrame(d,pad){
  return `${pad}let axis=select(vec3f(0.,0.,1.),vec3f(0.,1.,0.),abs(${d}.z)>.9);
${pad}let u=unit(cross(axis,${d}));
${pad}let v=cross(${d},u);
`;
}

// Each seed starts the same physical connection solve. Only the centre
// may contribute straight light. Outer rings search for additional roots.
function solarSeeds(count){
  // Preserve the unrestricted central solve. With room for a pair of
  // off-axis directions, also try a local solve at the centre. A fold may
  // have reversed its orientation without changing its starting direction.
  const first=count>=4?2:1;
  const disk=[];
  for(let i=first;i<count;i++){
    const j=i-first,ring=Math.floor(j/8),n=Math.min(8,count-first-ring*8);
    const angle=2*Math.PI*(j%8+.5*ring)/n;
    const r=ring?1/3:1/8;
    const x=(r*Math.cos(angle)).toFixed(10),y=(r*Math.sin(angle)).toFixed(10);
    disk.push(`vec2f(${x},${y})`);
  }
  return `fn solarSeed(sun:vec3f,trial:u32)->vec3f{
  if(trial<${first}u){return sun;}
${tangentFrame('sun','  ')}  let disk=array<vec2f,${disk.length}>(${disk.join(',')});
  let offset=disk[trial-${first}u];
  return unit(sun+offset.x*u+offset.y*v);
}
`;
}

export function solarFocus({cinema,layers,gradients,rough,deep,porous,overlap,focusPair,solarScalar,slopes,sunDisk,sunCharts,guided=false}){
  const attempts=cinema?.raySunPaths??1;
  const multi=attempts>1;
  const trial=guided?',trial:u32,search:ptr<function,SolarSearch>':multi?',trial:u32':'';
  const step=512;
  const noRoot=multi?',false':'';
  const correction=`    let du=dot(cross(r,g[1]),sun)/area;
    let dv=dot(cross(g[0],r),sun)/area;
`;
  const event=rough?',0u':'';
  const state=solarScalar?'var medium:RayInterior;':'var stack:RayStack;';
  const cross=i=>solarScalar?`rayCrossSun(medium,${i}`:'rayCross(&stack';
  const commit=id=>solarScalar?`medium=RayInterior(m.loss,m.index,${id});`:`rayCommit(&stack,m,${id});`;
  // The general walk classifies the next hit on every iteration. A
  // bounded pair can defer this last query until the direction is final.
  // Overflow is a property of the final light path, not a Newton guess.
  const extra='tag.w>=2.&&rayLayerMode(u32(tag.x))!=0u';
  const basis=tangentFrame('d','    ');
  const probes=`    for(var j=0u;j<2u;j++){
      let off=step*select(u,v,j!=0u);
      let a=rayProbe(x,unit(d+off),&path);
      let b=rayProbe(x,unit(d-off),&path);
      if(dot(a,b)<.9){return missing;}
      g[j]=(a-b)*${step/2}.;
    }
`;
  return `${solarScalar?solarCrossing():''}${slopes?solarDifferentials(slopes,1/step,guided):''}
struct SolarBeam { dir:vec3f, power:vec3f, mixIn:f32${multi?', root:bool':''} }
struct SolarPath {
  ${guided?'entryN:vec4f, exitN:vec3f, ':''}leaf:array<u32,${layers}>, count:u32, outDir:vec3f, power:vec3f, weight:f32, ${focusPair?'exitPos:vec3f':'overflow:bool'}${slopes?', slope:BeamGradient':''}
}
// Only the central path decides visibility. Follow the smooth extension
// of each hit face for the four probes. Testing visibility at those offsets
// would turn an occluder edge into a false change of optical density.
fn rayProbe(x:vec3f,dir:vec3f,path:ptr<function,SolarPath>)->vec3f{
  ${state}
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
    let m=${cross('i')},rayInterfaceAt(h,p,d,node.color),d,h${event});
    if(m.change==0||m.eta==0.||m.internal${rough?'||m.alpha>0.':''}${overlap?'||m.hidden!=0u':''}){return vec3f(0.);}
    ${focusPair?'if(i==1u){return select(vec3f(0.),m.inside,m.change<0);}\n    ':''}${commit('u32(abs(node.color.z))')}
    d=m.inside;
  }
  ${solarScalar?'return vec3f(0.);':'return select(vec3f(0.),d,stack.level==0u);'}
}
${sunDisk?diskFootprint(sunCharts):''}fn rayConnect(x:vec3f,dir:vec3f,path:ptr<function,SolarPath>)->bool{
  var p=x+dir*.0002;
  var d=dir;
  ${state}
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
    ${slopes?'let surface=rayInterfaceAt(h,p,d,tag);\n    ':''}let m=${cross('count')},${slopes?'surface':'rayInterfaceAt(h,p,d,tag)'},d,h${event});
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
    ${guided?`if(count==0u){
      let beta=solarBend(m.eta,-dot(m.n,d),-dot(m.n,m.inside));
      (*path).entryN=vec4f(m.n,beta/m.eta);
    }else{(*path).exitN=m.n;}
    `:''}let correction=dot(m.n,d)*dot(m.ng,m.inside)/den;
    power*=exp(-${solarScalar?'medium':'stack.values[stack.level]'}.loss*h.w)*((1.-m.reflectance)*correction);
    ${commit('u32(abs(tag.z))')}
    previous=u32(h.x);
    (*path).leaf[count]=previous;
    count++;${slopes?`
    if((*path).slope.valid){
      // A geometric override can agree with the material normal at one
      // point and yet have a different derivative in its neighbourhood.
      if(surface.change!=m.change||any(surface.n!=m.n)){
        (*path).slope.valid=false;
      }else{
        (*path).slope=solarTurn((*path).slope,p,d,h.w,m,tag,surface.ng*f32(surface.change));
      }
    }`:''}
    d=m.inside;${focusPair?`\n    if(count==${layers}u){break;}`:''}
    after=.0001;
  }
  if(${solarScalar?'count!=2u':'stack.level!=0u'}||weight<=0.){return false;}
  (*path).count=count;
  ${focusPair?'(*path).exitPos=p;':''}
  (*path).outDir=d;
  (*path).power=power;
  (*path).weight=weight;
  return true;
}
${multi?solarSeeds(attempts):''}${guided?guidedSearch(attempts):''}fn raySolveSun(x:vec3f,sun:vec3f${trial})->SolarBeam{
  var d=${guided?'solarGuess(sun,trial,*search)':multi?'solarSeed(sun,trial)':'sun'};
  var path:SolarPath;
  var missing=SolarBeam();
  for(var i=0u;i<${multi?12:6}u;i++){
${slopes?`${basis}    path.slope=BeamGradient(.0002*u,.0002*v,u,v,true);
`:''}    if(!rayConnect(x,d,&path)){
      if(i==0u&&path.weight>0.){return SolarBeam(sun,vec3f(0.),path.weight${noRoot});}
      break;
    }${focusPair?`
    if(path.count==0u){
      if(i==0u${multi?'&&trial==0u':''}){return SolarBeam(sun,path.power,1.${noRoot});}
      break;
    }`:''}
    // A regular closed branch has replaced straight transmission. If
    // the solve leaves its aperture, no collimated beam was found there.
    // Reinstating straight light would count the focused energy twice.
    if(i==0u){missing=SolarBeam(sun,vec3f(0.),path.weight${noRoot});}
    if(dot(sun,path.outDir)<=0.){break;}
${slopes?'':basis}    let step=${String(1/step).slice(1)};
    var g:array<vec3f,2>;
${slopes?`    if(path.slope.valid){
      g[0]=path.slope.u;
      g[1]=path.slope.v;
    }else{
${probes}    }
`:probes}    let area=dot(cross(g[0],g[1]),sun);
    ${guided?`// A locally unchanged map gives no guide (e.g. a flat central
    // plate with a second small prism off axis). Keep the angular ring.
    if(trial==0u&&i==0u&&path.slope.valid&&
      dot(g[0]-u,g[0]-u)+dot(g[1]-v,g[1]-v)>1e-10){
      (*search).weak=solarAxis(u,v,g[0],g[1],true);
      (*search).axis=solarAxis(u,v,g[0]-u,g[1]-v,false);
      (*search).direct=unit(sun-(path.outDir-sun));
    }
    `:''}if(!(abs(area)>1e-5)){break;}
    ${guided?`let rawError=path.outDir-sun;
    let r=solarResidual(d,sun,path.outDir,path.entryN,path.exitN);`:'let r=path.outDir-sun;'}
${multi?`${correction}    // A small output residual need not imply a localized input root.
    // Bound the full angular correction before counting any solution.
    let localized=du*du+dv*dv<2.5e-11;
    `:'    '}if(${guided?'dot(rawError,rawError)<4e-12&&':''}dot(r,r)<4e-12${multi?'&&localized&&(abs(area)>.5||dot(r,r)<2.25e-14||i==11u)':''}){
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
      ${guided?`if((*search).a==0.){(*search).first=d;(*search).a=area;}
      else if((*search).b==0.){
        let delta=d-(*search).first;
        if(dot(delta,delta)>=4e-10){(*search).second=d;(*search).b=area;}
      }
      `:''}return SolarBeam(d,path.power/abs(area)${sunDisk?'*solarCell(x,d,u,v,g,area,&path)':''},path.weight${multi?',true':''});
    }
${multi?'':correction}    ${multi?`// A near-fold Newton step can cross both neighbouring basins.
    // Constrain the angular correction to a quarter of the inner cone.
    let change=du*u+dv*v;
    let scale=min(1.,.03125*inverseSqrt(max(1e-20,dot(change,change))));
    if(trial==0u){d=unit(d-du*u-dv*v);}
    ${guided?`else if(trial==1u&&dot(r,r)>4e-12&&any((*search).direct!=vec3f(0.))){
      let oriented=select(-change,change,dot(change,r)>0.);
      d=unit(d-min(1.,.0078125*inverseSqrt(max(1e-20,dot(change,change))))*oriented);
    }
    `:''}else{d=unit(d-scale*change);}`:'d=unit(d-du*u-dv*v);'}
  }
  return missing;
}
fn raySunlight(x:vec3f,sun:vec3f${trial})->SolarBeam{
  if(rayOccupants.level!=0u){return SolarBeam();}
  ${gradients?'let saved=rayTravel;rayTravel=0.;':''}
  let result=raySolveSun(x,sun${guided?',trial,search':multi?',trial':''});
  ${gradients?'rayTravel=saved;':''}
  return result;
}
`;
}
