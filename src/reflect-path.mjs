import {terminalPath} from './ray-terminal.mjs';
import {maskWGSL} from './ray-mask.mjs';
import {originWGSL} from './ray-origin.mjs';
import {roughWGSL,roughPath} from './ray-rough.mjs';
import {volumeSteps} from './ray-volumes.mjs';
import {branchSteps} from './ray-branches.mjs';
import {rayMediaWGSL,mediumSteps} from './ray-media.mjs';

// Compile a finite, front-to-back specular path. Opaque hits reflect one
// direction. Thin sheets attenuate that same segment, never fork the path.
// The single-bounce opaque default needs none of these functions or fields.
export function reflectionPath(cinema,materials,roots,gradients,media,lazy,solids=[],scatter=false,terminalDeep=true){
  const volumes=solids.length!==0;
  const seeded=volumes&&cinema.rayOriginSolids;
  const bounces=cinema.reflectionBounces??1,layers=cinema.reflectionLayers??0;
  const cloud=!!cinema.rayCloud;
  if(bounces===1&&!layers&&!cloud)return '';
  const rough=cinema.rayRoughSamples;

  const sky=media&&cinema.rayEnvironment;
  const masks=[...roots.keys()].filter(id=>materials[id].mask);
  const porous=masks.some(id=>materials[id].medium);
  const water=[...roots.keys()].filter(id=>materials[id].medium==='deep');
  const deep=media&&water.length>0;
  const masked=masks.length>0;
  // With one segment and no refraction all open ranks share the same
  // continuation. Resolve the covered ones now and walk the BVH only once.
  const single=masked&&bounces===1&&!media;
  const sheets=[...roots.keys()].filter(id=>materials[id].blend||masks.includes(id)||(media&&materials[id].medium));
  // All transmitting layers must be absent. A blend, a finite medium,
  // a cutout Surface or a second reflection needs the general path.
  const terminal=terminalDeep&&deep&&bounces===1&&!rough&&!cloud&&sheets.length===water.length;
  // A thin layer can lie exactly on the virtual exit plane of a slab.
  // Its triangle intersection and the analytic exit can differ by ULPs.
  const slab=media&&sheets.some(id=>materials[id].medium==='layer'&&!solids.includes(id));
  const junction=slab&&(layers>1||deep);
  const contact=slab&&(junction||sheets.some(id=>!materials[id].medium));
  const nested=(volumes||rough&&media)?volumeSteps(cinema,gradients,volumes&&cinema.rayOverlap,seeded,scatter,contact,porous,junction):null;
  const tree=!nested&&media&&cinema.reflectionBranches?branchSteps(cinema.reflectionBranches,bounces,gradients,cinema.rayEnvironment,cloud):null;
  const split=media&&bounces>1&&!tree&&!nested;
  const mode=m=>(m.medium?2:0)+(m.twoSided?2:1);
  const classify=layers?`
fn rayLayerMode(id:u32)->u32{
  switch id {
    ${sheets.map(id=>'case '+id+'u:{return '+mode(materials[id])+'u;}').join('\n    ')}
    default:{return 0u;}
  }
}
${deep?`fn rayIsDeep(id:u32)->bool{return ${water.map(id=>'id=='+id+'u').join('||')};}
`:''}${masked?maskWGSL(masks,gradients,media,rough,single,porous):''}${media?rayMediaWGSL(layers,gradients,volumes?cinema.rayMediumDepth:0,rough,volumes&&cinema.rayOverlap,scatter,masked,porous,deep,terminal):`// Shadow rays need the authored opacity only. Never call the recursive
// lighting path here. Beyond the sheet budget retain all opaque blockers.
fn rayTransmission(p:vec3f,d:vec3f,limit:f32)->f32{
  var after=.0001;
  var trans=1.0;${masked?' var covered=0u;':''}
  for(var i=0u;i<${layers}u;i++){
    let h=rayHitSegment(p,d,limit,false,after,true,0u);
    if(h.w==0.0){return trans;}
    let tag=rayScene[u32(h.x)].color;
    if(tag.w<2.0||rayLayerMode(u32(tag.x))==0u){return 0.0;}
    ${gradients?'let savedTravel=rayTravel; rayTravel=0.0;':''}
    let s=raySurfaceAt(h,p+d*h.w,d,tag);
    ${gradients?'rayTravel=savedTravel;':''}
    trans*=1.0-${masked?'rayOpacity(u32(tag.x),s.opacity_,&covered)':'saturate(s.opacity_)'};
    if(trans==0.0){return 0.0;}
    after=h.w;
  }
  return select(trans,0.0,rayHitSegment(p,d,limit,true,after,false,0u).w>0.0);
}`}`:'';
  const query=layers?'rayHitSegment(p,d,1e12,false,after,true,previous)':'rayReflectedHit(p,d,1e12,false,previous)';
  const response=`
fn rayResponse(s:S_core_Surface,n:vec3f,d:vec3f)->vec3f{
  let rough=saturate(s.rough_);${rough?'rayGloss=rough;':''}
  if(rough>=.85||s.scene_reflection_>0.0||dot(n,n)<.5){return vec3f(0.0);}
  let f0=mix(vec3f(.04),saturate(s.albedo_),saturate(s.metal_));
  let fr=mix(f0,vec3f(1.0),pow(1.0-saturate(-dot(n,d)),5.0));
  return Q.light.y*(1.0-smoothstep(.15,.85,rough))*fr;
}
`;
  // The original sheet model without an explicit branching budget keeps
  // the stack-free path. Its reflected child cannot split again.
  const trace=child=>{
    const steps=nested??(media?mediumSteps(gradients,child?0:bounces,tree,sky,contact,cloud,porous,junction):{});
    const retain=deep&&bounces>1;
    const signature=child?'rayRebound(origin:vec3f,direction:vec3f,start:u32,skip:u32'+(cloud?',childEye:CloudLens':'')+')':
      (masked&&!single?'reflectedRank':rough?'reflectedSample':'reflectedPath')+'(origin:vec3f,direction:vec3f,original:vec3f)';
    return `fn ${signature}->vec4f{
  var p=origin;
  var d=direction;${cloud?(child?' var lens=childEye;':' var lens=cloudFirst;'):''}
  var sum=vec3f(0.0);${single?' var resolved=vec3f(0.); var covered=0u;':''}
  var scale=vec3f(1.0);
  var fallback=${child?'vec3f(0.)':'original'};
  ${lazy?'var delayed=vec4f(0.0);var at=vec3f(0.0);var incident=vec3f(0.0);':''}
  var segment=${child?'start':'1u'};
  var previous=${child?'skip':'0u'};
  ${layers?'var after=0.0001; var sheets=0u;':''}
  ${sky?'var throughGlass='+child+';':''}
  ${steps.setup??''}${nested?.begin??tree?.begin??''}${retain?`
  var probeMiss=vec4f(0.);`:''}
  // An extra intersection per segment admits the opaque backing after
  // exactly the permitted number of sheets. Further sheets truncate here.
  for(var i=0u;i<${bounces*((media?2:1)*layers+1)}u;i++){
    ${rough?`var h=rayFirst;
    if(i!=0u||${nested?.branching?'leaf!=0u||':''}h.x<0.){h=${query};}`:`${junction?'var':'let'} h=${query};`}
    ${cloud?`var cloudStop=select(1e12,h.w,h.w>0.);${media?'if(exitAt>0.){cloudStop=min(cloudStop,exitAt);}':''}
    let fogHit=cloudSegment(p,d,${layers?'after':'.0001'},cloudStop,lens${media?',loss,travelled':''});
    `:''}${retain?`// Preserve the integrated response verbatim when a sampled direction
    // escapes. Recombining a visibility split can change the last bits.
    if(probeMiss.w>0.){
      if(h.w==0.${cloud?'&&fogHit.w<0.':''}${nested?'&&stack.level==0u':''}){
        sum=probeMiss.rgb;scale=vec3f(0.);break;
      }
      probeMiss.w=0.;
    }
    `:''}${cloud?`if(fogHit.w>=0.){
      sum+=scale*fogHit.rgb;
      scale*=fogHit.w;
    }
    `:''}${contact?`let eps=0.000000954*max(1.,max(exitAt,max(abs(p.x),max(abs(p.y),abs(p.z)))));
    let atExit=exitAt>0.&&h.w>0.&&abs(h.w-exitAt)<=eps;
    `:''}${junction?`var joining=false;
    if(atExit){
      // Reuse the exact hit and barycentrics at the next interface,
      // but cross the virtual exit before evaluating its incident ray.
      let facing=rayScene[u32(h.x)].color;
      joining=facing.w>=2.&&rayLayerMode(u32(facing.x))>=3u;
    }
    `:''}${steps.advance??''}
    if(h.w<=0.0${junction?'&&!joining':''}){
      ${sky?`if(throughGlass){
        // A finite slab has already resumed its exterior direction.
        // An unbounded absorbing channel has zero transmission at infinity.
        fallback=select(env(probe_uv(d),0.)*F[8].w,vec3f(0.),loss>vec3f(0.));
      }else `:''}if(i==0u${cloud?'&&fogHit.w<0.':''}${tree||nested?.branching?'&&leaf==0u':''}){return vec4f(0.0);}
      break;
    }
    let x=p+h.w*d;
    ${layers?`if(sheets==${layers}u){
      let tag=rayScene[u32(h.x)].color;
      ${nested?`let mode=rayLayerMode(u32(tag.x));
      if(tag.w>=2.0&&mode>0u&&mode<3u){scale=vec3f(0.);break;}`:
      `if(tag.w>=2.0&&rayLayerMode(u32(tag.x))!=0u${deep?'&&!rayIsDeep(u32(tag.x))':''}){break;}`}
    }`:''}
    ${deep?`let waterTag=rayScene[u32(h.x)].color;
    let deepHit=waterTag.w>=2.&&rayIsDeep(u32(waterTag.x));
    var deepLocal:vec3f;
    var a:RaySample;
    if(deepHit){
      // The covered part of deep water is opaque even at zero extinction.
      // Only holes may expose more geometry on this segment.
      let water=rayDeepAt(h,x,d,waterTag);${porous?`
      if(!rayAccept(water.s.coverage_)){
        if(sheets==${layers}u){scale=vec3f(0.);break;}
        after=${junction?'select(h.w,eps,joining)':'h.w'};sheets++;continue;
      }`:''}
      ${nested?'rayOccupants=stack;':''}
      let body=rayDeep(water.s,water.normal,x,d,water.variance);
      ${rough?'rayGloss=body.rough;':''}
      let base=deepSky(reflect(d,body.normal),body.rough);
      let specular=body.weight*base;
      deepLocal=body.local+(1.-Q.light.y)*specular;
      a=RaySample(body.local+specular,base,body.normal,vec4f(body.weight*Q.light.y,-1.));
    }else{
    `:''}${steps.enter??''}
    ${deep?'':'let '}a=sampleRay(h,x,d${lazy?',segment<'+bounces+'u':''});${deep?'\n    }':''}
    ${layers?`${single?`if(a.optics.w>=0.&&rayCutout(u32(rayScene[u32(h.x)].color.x))){
      let next=max(covered,rayCount(a.optics.w));
      if(next>covered){
        resolved+=(sum+scale*a.radiance)*(.25*f32(next-covered));
        if(next==4u){return vec4f(resolved,1.);}
        covered=next;
      }
      after=h.w;
      sheets++;
      continue;
    }
    `:masked?`var opacity=a.optics.w;
    if(opacity>=0.0&&rayCutout(u32(rayScene[u32(h.x)].color.x))){
      // A covered sample keeps the full surface response, including
      // later reflections. An uncovered sample walks through the hole.
      opacity=select(0.,-1.,rayAccept(opacity));
    }
    `:''}if(${masked&&!single?'opacity':'a.optics.w'}>=0.0){
      let alpha=${masked&&!single?'opacity':'a.optics.w'};
      sum+=scale*alpha*a.radiance;
      scale*=1.0-alpha;
      if(!any(scale>vec3f(0.0))){break;}
      // Keep the origin and derivatives unchanged across straight layers.
      // An open lower bound skips both faces at an exact shared edge.
      after=h.w;
      sheets++;
      continue;
    }`:''}
    ${lazy?`delayed=select(vec4f(0.0),h,a.optics.w==-2.0);
    at=x;incident=d;`:''}
    ${sky?'throughGlass=false;':''}
    fallback=a.radiance;
    if(segment>=${bounces}u||!any(a.optics.xyz>vec3f(0.0))){break;}
    ${deep?`if(deepHit){
      // Replace only the reflected probe component. Direct glints, foam
      // and in-scattering must retain their full incident radiance.
      ${retain?'probeMiss=vec4f(sum+scale*fallback,1.);':''}
      sum+=scale*deepLocal;
      fallback=a.diffuse;
    }else`:''}${deep?'{':''}sum+=scale*(1.0-a.optics.xyz)*fallback;${deep?'}':''}
    scale*=a.optics.xyz;
    if(!any(scale>vec3f(0.0))){break;}
    // A straight outgoing segment cannot hit its own planar triangle.
    // At large coordinates the offset below may round to zero in f32.
    // Do not exclude the instance or any face from earlier segments.
    previous=u32(h.x);
    ${rough?`var mirrorNormal=a.normal;
    if(rayGloss>0.){
      let alpha=rayGloss*rayGloss;
      mirrorNormal=rayFacet(d,a.normal,alpha,${layers?'segment*17u+sheets':'segment*17u'});
      let visibility=raySmith(-dot(d,a.normal),dot(reflect(d,mirrorNormal),a.normal),alpha);
      ${deep?`// Unresolved rough directions retain the prefiltered probe.
      if(deepHit){${retain?`
        if(visibility<=0.){sum=probeMiss.rgb;scale=vec3f(0.);break;}
        `:''}sum+=scale*(1.-visibility)*fallback;}
      `:''}scale*=visibility;
      if(visibility<=0.){break;}
    }
    `:''}${cloud?`lens=cloudFold(lens,${rough?'mirrorNormal':'a.normal'},lens.depth+dot(lens.z,d)*(h.w+.0002));
    `:''}d=reflect(d,${rough?'mirrorNormal':'a.normal'});
    p=x+d*.0002;
    ${gradients?`rayTravel+=h.w+.0002;
    raySpreadX=reflect(raySpreadX,${rough?'mirrorNormal':'a.normal'});
    raySpreadY=reflect(raySpreadY,${rough?'mirrorNormal':'a.normal'});`:''}
    ${layers?'after=.0001; sheets=0u;':''}
    ${media?nested?.turn??`exitAt=0.;loss=vec3f(0.);travelled=0.;
    ${gradients?'rayShiftX=reflect(rayShiftX,a.normal);rayShiftY=reflect(rayShiftY,a.normal);':''}`:''}
    segment++;
  }
  // If a reflection missed or exhausted its budget, the remaining weight
  // returns to the last opaque surface. No HDR subtraction or black holes.
  ${lazy?`if(delayed.w>0.0&&any(scale>vec3f(0.0))){
    fallback=sampleRay(delayed,at,incident,false).radiance;
  }`:''}
  ${single?'return vec4f(resolved+(sum+scale*fallback)*(.25*f32(4u-covered)),1.);':nested?.finish??tree?.finish??'return vec4f(sum+scale*fallback,1.0);'}
}
`;
  };
  const locate=media?originWGSL(cinema.rayOriginSolids,solids,cinema.rayMediumDepth,gradients,scatter,porous):'';
  if(terminal)return classify+locate+response+terminalPath(layers,masked);
  return (rough?roughWGSL(rough):'')+classify+locate+response+(nested?.fields??tree?.fields??'')+(split?trace(true):'')+trace(false)+(rough?roughPath(rough,gradients,media,layers,seeded&&!porous,cloud):'');
}
