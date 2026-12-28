import {rankedTransmission,deepBlocker} from './ray-mask.mjs';

// The same crossing law serves both the dynamically nested glass stack
// and a single live interior. Only the index and owner lookup differ.
export function solarCrossing(){
  return `
fn rayCrossSun(medium:RayInterior,level:u32,m:RayInterface,d:vec3f,h:vec4f)->RayInterface{
${crossingBody(1,false,false,false,false,true)}`;
}
function crossingBody(depth,gradients,rough,overlap,scatter,scalar){
  return `  var v=m;
  let node=rayScene[u32(h.x)];
  let id=u32(abs(node.color.z));
  if(m.change!=0){
    // The key's sign carries placement parity. Interpolated vertex normals
    // can even oppose their triangle under non-uniform scaling.
    let raw=unit(cross(node.b.xyz-node.a.xyz,node.c.xyz-node.a.xyz));
    let face=select(raw,-raw,node.color.z<0.);
    let entering=dot(face,d)<0.;
    v.change=select(-1,1,entering);
    v.ng=select(-face,face,entering);
    if(dot(v.ng,reflect(d,v.n))<=0.||m.change!=v.change){v.n=v.ng;}
  }
${scalar?`  let current=max(1.,medium.index);
  var nextIndex=m.index;
  if(v.change<0){
    if(level==0u||medium.owner!=id){return v;}
    nextIndex=1.;
  }
`:`  let level=(*stack).level;
  let current=max(1.,(*stack).values[level].index);
  var nextIndex=m.index;
  if(v.change<0){
    ${overlap?`if(level==0u){return v;}
    if((*stack).values[level].owner!=id){
      // The most recently entered live solid still occupies this segment.
      // Defer removal until commit, just like an ordinary transmission.
      for(var j=level-1u;j>0u;j--){
        if((*stack).values[j].owner==id){
          v.hidden=j;
          v.eta=1.;
          v.distance=0.;
          ${rough?'v.passWeight=1.;':''}
          break;
        }
      }
      return v;
    }`:'if(level==0u||(*stack).values[level].owner!=id){return v;}'}
    nextIndex=max(1.,(*stack).values[level-1u].index);
  }
`}  // Reciprocal lowering need not round a/a to one. At equal indices a
  // spurious nonzero Fresnel term could spend the only available fork.
  v.eta=select(current/nextIndex,1.,current==nextIndex);
  ${scatter&&!rough&&!gradients?`// Equal-index solid crossings leave the direction and throughput
  // intact. Keep owner and capacity checks before bypassing Fresnel.
  if(v.change!=0&&v.eta==1.){
    if(v.change>0&&level>=${depth}u){v.eta=0.;}
    v.inside=d;
    v.distance=0.;
    return v;
  }
  `:''}${rough?`let meanNormal=v.n;
  let varied=event!=0u&&v.alpha>0.&&v.eta!=1.;
  if(varied){v.n=rayFacet(d,meanNormal,v.alpha,event);}
  var reflectedMask=1.;
  if(varied){
    let outgoing=reflect(d,v.n);
    reflectedMask=select(0.,raySmith(-dot(meanNormal,d),dot(outgoing,meanNormal),v.alpha),dot(v.ng,outgoing)>0.);
  }
  `:''}var ci=saturate(-dot(v.n,d));
  var k=1.-v.eta*v.eta*(1.-ci*ci);
  // A perturbed normal can send a nominal transmission back across the
  // incident hemisphere near critical incidence. Re-evaluate both paths
  // on the actual face before deciding whether this is a stack transition.
  if(${rough?'!varied&&':''}v.change!=0&&k>0.&&dot(v.ng,v.eta*d+(v.eta*ci-sqrt(k))*v.n)>=0.){
    v.n=v.ng;
    ci=saturate(-dot(v.n,d));
    k=1.-v.eta*v.eta*(1.-ci*ci);
  }
  // A critical encounter has no propagating transmission. Do not
  // generate a zero-length refracted ray or modify the incident stack.
  if(k<=0.&&v.eta>1.){
    v.reflectance=${rough?'reflectedMask':'1.'};
    v.internal=true;
    return v;
  }
  // TIR on a lower-index inclusion never pushes, even at full depth.
  if(v.change>0&&level>=${depth}u){v.eta=0.;return v;}
  let ct=sqrt(max(k,0.));
  let a=vec2f(ci,v.eta*ci);
  let b=vec2f(v.eta*ct,ct);
  let ratio=(a-b)/max(a+b,vec2f(1e-7));
  v.reflectance=select(saturate(.5*dot(ratio,ratio)),0.,v.eta==1.);
  v.inside=select(unit(v.eta*d+(v.eta*ci-ct)*v.n),d,v.eta==1.);
  ${rough?`v.passWeight=1.-v.reflectance;
  if(varied){
    v.reflectance*=reflectedMask;
    v.passWeight*=select(0.,raySmith(-dot(meanNormal,d),-dot(v.inside,meanNormal),v.alpha),dot(v.ng,v.inside)<0.);
  }
  `:''}if(m.change==0){
    v.distance=max(0.,m.distance)/max(.001,-dot(m.ng,v.inside));
  }else{
    v.distance=0.;
  }
  return v;
}
`;
}

// Shared by nested solids and sampled glass. Depth zero keeps only the
// ambient entry for sheets. A continuation owns the transmitted state.
// The reflected side keeps the incident state, including on internal bounces.
export function volumeWGSL(depth,layers,gradients,rough,overlap,scatter,masked,porous,deep){
  return `
struct RayInterior { loss:vec3f, index:f32, owner:u32${scatter?', haze:vec4f':''} }
struct RayStack { values:array<RayInterior,${depth+1}>, level:u32 }
// Direct rays leaving a shaded point start in its incident medium.
var<private> rayOccupants:RayStack;${porous?`
// Admission belongs to the entrance. An exit closes this owner only
// for ranks that entered it, even if the exit uses different UVs.
fn rayAdmits(stack:ptr<function,RayStack>,m:RayInterface,d:vec3f,h:vec4f)->bool{
  let node=rayScene[u32(h.x)];
  if(!rayCutout(u32(node.color.x))){return true;}
  if(m.change!=0){
    let normal=cross(node.b.xyz-node.a.xyz,node.c.xyz-node.a.xyz);
    if(dot(normal,d)*sign(node.color.z)>=0.){
      let id=u32(abs(node.color.z));
      for(var i=(*stack).level;i>0u;i--){
        if((*stack).values[i].owner==id){return true;}
      }
      return false;
    }
  }
  return rayAccept(m.coverage);
}`:''}
fn rayCross(stack:ptr<function,RayStack>,m:RayInterface,d:vec3f,h:vec4f${rough?',event:u32':''})->RayInterface{
${crossingBody(depth,gradients,rough,overlap,scatter,false)}fn rayCommit(stack:ptr<function,RayStack>,m:RayInterface,id:u32){
  if(m.change>0){
    (*stack).level++;
    (*stack).values[(*stack).level]=RayInterior(m.loss,m.index,id${scatter?',m.haze':''});
  }else if(m.change<0){
    ${overlap?`if(m.hidden!=0u){
      for(var j=m.hidden;j<(*stack).level;j++){
        (*stack).values[j]=(*stack).values[j+1u];
      }
    }
    `:''}(*stack).level--;
  }
}
// Light visibility retains straight connections. Account for both sides
// of solids, the actual chord through each one, and finite source distance.
${porous?rankedTransmission:'fn rayTransmission'}(p:vec3f,d:vec3f,limit:f32)->vec3f{
  var stack=rayOccupants;
  var trans=vec3f(1.);${masked?' var covered=0u;':''}
  var after=.0001;
  var lastHit=0.;
  var until=0.;
  var film=vec3f(0.);
  for(var j=0u;j<=${layers}u;j++){
    let h=rayHitSegment(p,d,limit,false,after,true,0u);
    let end=select(h.w,limit,h.w==0.);
    let reach=clamp(until,lastHit,max(lastHit,end));
    let host=stack.values[stack.level].loss;
    trans*=exp(-film*(reach-lastHit)-host*max(0.,end-reach));
    if(h.w==0.){return trans;}
    if(j==${layers}u){return vec3f(0.);}
    let tag=rayScene[u32(h.x)].color;
    if(tag.w<2.){return vec3f(0.);}
    let id=u32(tag.x);
    let mode=rayLayerMode(id);
    if(mode==0u){return vec3f(0.);}
    ${gradients?'let saved=rayTravel; rayTravel=0.;':''}
    ${deep?deepBlocker(porous):''}if(mode>=3u){
      let surfaceHit=rayInterfaceAt(h,p+d*h.w,d,tag);${porous?`
      if(!rayAdmits(&stack,surfaceHit,d,h)){
        ${gradients?'rayTravel=saved;':''}
        lastHit=h.w;after=h.w;continue;
      }`:''}
      let m=rayCross(&stack,surfaceHit,d,h${rough?',0u':''});
      if(m.eta==0.||m.internal){trans=vec3f(0.);}
      else{
        trans*=1.-m.reflectance;
        rayCommit(&stack,m,u32(abs(tag.z)));
        film=m.loss;
        until=select(0.,select(limit,h.w+m.distance,m.distance>0.),m.change==0);
      }
    }else{
      let s=raySurfaceAt(h,p+d*h.w,d,tag);
      trans*=1.-${masked?'rayOpacity(id,s.opacity_,&covered)':'saturate(s.opacity_)'};
    }
    ${gradients?'rayTravel=saved;':''}
    if(!any(trans>vec3f(0.))){return vec3f(0.);}
    lastHit=h.w;after=h.w;
  }
  return vec3f(0.);
}
`;
}

// Pending glass transmissions carry the post-crossing stack. The bounded
// work list uses the legacy single-split rule if no branch count was set.
export function volumeSteps(cinema,gradients,overlap,seeded,scatter,contact,porous,junction){
  const cloud=cinema.rayCloud;
  const {reflectionBounces:B=1,reflectionLayers:L,reflectionBranches:K,rayEnvironment:sky}=cinema;
  const rough=cinema.rayRoughSamples;
  const limit=K??B*L;
  const branching=B>1;
  const capacity=K?Math.min(B-1,K):1;
  const fields=branching?`
struct RayVolumeResume {
  stack:RayStack, position:vec3f, stop:f32,
  direction:vec3f, segment:u32, incident:vec3f, previous:u32,
  loss:vec3f, sheets:u32, scale:vec3f, fallback:vec3f,${cloud?' lens:CloudLens,':''}${scatter?' film:bool,':''}
  ${gradients?`exitNormal:vec3f, travel:f32,
  incomingX:vec3f, incomingY:vec3f, spreadX:vec3f, spreadY:vec3f,
  shiftX:vec3f, shiftY:vec3f,`:''}
}
`:'';
  const setup=`
  ${seeded&&(!rough||porous)?'if(!rayOriginSeed(origin)){return vec4f(0.,0.,0.,1.);}'+'\n  ':''}var stack:RayStack${seeded?'=raySeeded':''};
  var exitAt=0.;
  var outside=d;
  var loss=${seeded?'stack.values[stack.level].loss':'vec3f(0.)'};
  var travelled=0.;${scatter?' var film=false;':''}
  ${gradients?`var exitNormal=vec3f(0.);
  var oldX=raySpreadX;var oldY=raySpreadY;`:''}`;
  const begin=branching?`
  var pending=0u;
  var savedPaths:array<RayVolumeResume,${capacity}>;
  var remaining=${limit}u;
  for(var leaf=0u;leaf<=${limit}u;leaf++){`:'';
  const advance=`
    let exiting=exitAt>0.&&(h.w==0.||h.w>exitAt)${contact?'&&!atExit':''};
    let reach=select(h.w,exitAt,exiting${contact?'||atExit':''});${scatter?`
    if(stack.level>0u&&!film&&reach>travelled){
      let medium=stack.values[stack.level];
      if(any(medium.haze.rgb>vec3f(0.))){
        rayOccupants=stack;
        sum+=scale*rayScatter(p+travelled*d,d,reach-travelled,medium);
      }
    }`:''}
    scale*=exp(-loss*max(0.,reach-travelled));
    travelled=reach;
    if(exiting${junction?'||joining':''}){
      ${gradients?'rayResume(d,exitNormal,exitAt,oldX,oldY);':''}
      ${cloud?'lens=cloudTurn(lens,d,outside,exitAt);':''}p+=exitAt*d;d=outside;
      loss=stack.values[stack.level].loss;
      ${contact?'after=select(0.,eps,abs(after-exitAt)<=eps);':''}exitAt=0.;travelled=0.;${contact?'':'after=0.;'}${scatter?' film=false;':''}
      ${junction?'if(!joining){continue;}h.w=0.;':'continue;'}
    }
    if(h.w<=0.&&stack.level>0u${junction?'&&!joining':''}){scale=vec3f(0.);break;}`;
  const enter=`
    let tag=rayScene[u32(h.x)].color;
    if(tag.w>=2.&&rayLayerMode(u32(tag.x))>=3u){
      let surfaceHit=rayInterfaceAt(h,x,d,tag);${porous?`
      if(!rayAdmits(&stack,surfaceHit,d,h)){
        if(sheets==${L}u){scale=vec3f(0.);break;}
        after=${junction?'select(h.w,eps,joining)':'h.w'};sheets++;continue;
      }`:''}
      let m=rayCross(&stack,surfaceHit,d,h${rough?',1u+(segment-1u)*17u+sheets':''});
      // Zero eta marks overflow, underflow or a non-LIFO owner exit.
      // A critical encounter remains inside the last admitted layer.
      if(m.eta==0.||(sheets==${L}u&&!m.internal)){scale=vec3f(0.);break;}
      let reflectWeight=scale*(m.reflectance*Q.light.y);
      ${sky?'throughGlass=true;':''}
      ${gradients?`let entryX=rayShiftX;let entryY=rayShiftY;
      oldX=raySpreadX;oldY=raySpreadY;exitNormal=m.ng;`:''}
      outside=d;p=x;previous=u32(h.x);
      after=.0001;travelled=0.;
      if(!m.internal){
        ${gradients?(overlap?'if(m.hidden!=0u){rayTravel+=h.w;}else{rayTurn(m,d,h.w);}':'rayTurn(m,d,h.w);'):''}
        let transmitted=scale*${rough?'m.passWeight':'(1.-m.reflectance)'};
        ${branching?`if(remaining>0u&&segment<${B}u&&${K?'':'pending==0u&&'}any(reflectWeight>vec3f(0.))){
          // Copy only at a real fork. The local stack is still incident.
          var next=stack;
          rayCommit(&next,m,u32(abs(tag.z)));
          let outLoss=select(next.values[next.level].loss,m.loss,m.change==0);
          savedPaths[pending]=RayVolumeResume(next,p,m.distance,m.inside,segment,
            outside,previous,outLoss,sheets+1u,transmitted,fallback${cloud?',cloudTurn(lens,d,m.inside,h.w)':''}${scatter?',m.change==0':''}${gradients?`,
            exitNormal,rayTravel,oldX,oldY,raySpreadX,raySpreadY,rayShiftX,rayShiftY`:''});
          pending++;remaining--;
        }else`:''}{
          if(!any(transmitted>vec3f(0.))){scale=vec3f(0.);break;}
          rayCommit(&stack,m,u32(abs(tag.z)));
          scale=transmitted;${cloud?'lens=cloudTurn(lens,d,m.inside,h.w);':''}d=m.inside;
          exitAt=m.distance;${scatter?' film=m.change==0;':''}
          loss=select(stack.values[stack.level].loss,m.loss,m.change==0);
          sheets++;continue;
        }
      }
      if(segment>=${B}u||!any(reflectWeight>vec3f(0.))){scale=vec3f(0.);break;}
      // Both an ordinary reflected child and TIR stay on the incident
      // side of the interface. TIR consumes no continuation or branch.
      ${cloud?'lens=cloudFold(lens,m.n,lens.depth+dot(lens.z,outside)*h.w);':''}d=reflect(outside,m.n);
      scale=reflectWeight;fallback=vec3f(0.);
      segment++;sheets=0u;exitAt=0.;${scatter?' film=false;':''}
      loss=stack.values[stack.level].loss;
      ${gradients?`if(m.internal){rayTravel+=h.w;}
      raySpreadX=reflect(oldX,m.n);raySpreadY=reflect(oldY,m.n);
      rayShiftX=reflect(entryX,m.n);rayShiftY=reflect(entryY,m.n);`:''}
      continue;
    }
    rayOccupants=stack;`;
  const turn=`exitAt=0.;loss=stack.values[stack.level].loss;travelled=-.0002;${scatter?' film=false;':''}
    ${gradients?`rayShiftX=reflect(rayShiftX,${rough?'mirrorNormal':'a.normal'});rayShiftY=reflect(rayShiftY,${rough?'mirrorNormal':'a.normal'});`:''}`;
  const finish=`
  sum+=scale*fallback;
  ${branching?`if(pending==0u){break;}
  pending--;
  let resume=savedPaths[pending];
  stack=resume.stack;
  p=resume.position;d=resume.direction;
  previous=resume.previous;segment=resume.segment;sheets=resume.sheets;
  outside=resume.incident;loss=resume.loss;exitAt=resume.stop;${scatter?' film=resume.film;':''}
  scale=resume.scale;fallback=resume.fallback;${cloud?'lens=resume.lens;':''}
  after=.0001;travelled=0.;
  ${sky?'throughGlass=true;':''}
  ${gradients?`exitNormal=resume.exitNormal;rayTravel=resume.travel;
  oldX=resume.incomingX;oldY=resume.incomingY;
  raySpreadX=resume.spreadX;raySpreadY=resume.spreadY;
  rayShiftX=resume.shiftX;rayShiftY=resume.shiftY;`:''}
  }`:''}
  rayOccupants.level=0u;
  return vec4f(sum,1.);`;
  return {fields,setup,advance,enter,turn,finish,begin,branching};
}
