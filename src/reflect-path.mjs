import {rayMediaWGSL,mediumSteps} from './ray-media.mjs';

// Compile a finite, front-to-back specular path. Opaque hits reflect one
// direction. Thin sheets attenuate that same segment, never fork the path.
// The single-bounce opaque default needs none of these functions or fields.
export function reflectionPath(cinema,materials,roots,gradients,media,lazy){
  const bounces=cinema.reflectionBounces??1,layers=cinema.reflectionLayers??0;
  if(bounces===1&&!layers)return '';
  // If every RGB channel reflects all incoming light, local lighting
  // can only contribute on a later miss. A gradient-dependent closure
  // cannot be replayed after changing its footprint.
  const split=media&&bounces>1;
  const sheets=[...roots.keys()].filter(id=>materials[id].blend||(media&&materials[id].medium));
  const mode=m=>(m.medium?2:0)+(m.twoSided?2:1);
  const classify=layers?`
fn rayLayerMode(id:u32)->u32{
  switch id {
    ${sheets.map(id=>'case '+id+'u:{return '+mode(materials[id])+'u;}').join('\n    ')}
    default:{return 0u;}
  }
}
${media?rayMediaWGSL(layers,gradients):`// Shadow rays need the authored opacity only. Never call the recursive
// lighting path here. Beyond the sheet budget retain all opaque blockers.
fn rayTransmission(p:vec3f,d:vec3f,limit:f32)->f32{
  var after=.0001;
  var trans=1.0;
  for(var i=0u;i<${layers}u;i++){
    let h=rayHitSegment(p,d,limit,false,after,true,0u);
    if(h.w==0.0){return trans;}
    let tag=rayScene[u32(h.x)].color;
    if(tag.w<2.0||rayLayerMode(u32(tag.x))==0u){return 0.0;}
    ${gradients?'let savedTravel=rayTravel; rayTravel=0.0;':''}
    let s=raySurfaceAt(h,p+d*h.w,d,tag);
    ${gradients?'rayTravel=savedTravel;':''}
    trans*=1.0-saturate(s.opacity_);
    if(trans==0.0){return 0.0;}
    after=h.w;
  }
  return select(trans,0.0,rayHitSegment(p,d,limit,true,after,false,0u).w>0.0);
}`}`:'';
  const query=layers?'rayHitSegment(p,d,1e12,false,after,true,previous)':'rayReflectedHit(p,d,1e12,false,previous)';
  const response=`
fn rayResponse(s:S_core_Surface,n:vec3f,d:vec3f)->vec3f{
  let rough=saturate(s.rough_);
  if(rough>=.85||s.scene_reflection_>0.0||dot(n,n)<.5){return vec3f(0.0);}
  let f0=mix(vec3f(.04),saturate(s.albedo_),saturate(s.metal_));
  let fr=mix(f0,vec3f(1.0),pow(1.0-saturate(-dot(n,d)),5.0));
  return Q.light.y*(1.0-smoothstep(.15,.85,rough))*fr;
}
`;
  // A transmitted path can split once per encountered interface. Each
  // reflected child may transmit and bounce, but cannot spawn more children.
  // No recursion or per-pixel path stack is required by the GPU.
  const trace=child=>{
    const steps=media?mediumSteps(gradients,child?0:bounces):{};
    const signature=child?'rayRebound(origin:vec3f,direction:vec3f,start:u32,skip:u32)':
      'reflectedPath(origin:vec3f,direction:vec3f,original:vec3f)';
    return `fn ${signature}->vec4f{
  var p=origin;
  var d=direction;
  var sum=vec3f(0.0);
  var scale=vec3f(1.0);
  var fallback=${child?'vec3f(0.)':'original'};
  ${lazy?'var delayed=vec4f(0.0);var at=vec3f(0.0);var incident=vec3f(0.0);':''}
  var segment=${child?'start':'1u'};
  var previous=${child?'skip':'0u'};
  ${layers?'var after=0.0001; var sheets=0u;':''}
  ${steps.setup??''}
  // An extra intersection per segment admits the opaque backing after
  // exactly the permitted number of sheets. Further sheets truncate here.
  for(var i=0u;i<${bounces*((media?2:1)*layers+1)}u;i++){
    let h=${query};
    ${steps.advance??''}
    if(h.w<=0.0){
      if(i==0u){return vec4f(0.0);}
      break;
    }
    let x=p+h.w*d;
    ${layers?`if(sheets==${layers}u){
      let tag=rayScene[u32(h.x)].color;
      if(tag.w>=2.0&&rayLayerMode(u32(tag.x))!=0u){break;}
    }`:''}
    ${steps.enter??''}
    let a=sampleRay(h,x,d${lazy?',segment<'+bounces+'u':''});
    ${layers?`if(a.optics.w>=0.0){
      let alpha=a.optics.w;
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
    fallback=a.radiance;
    if(segment>=${bounces}u||!any(a.optics.xyz>vec3f(0.0))){break;}
    sum+=scale*(1.0-a.optics.xyz)*fallback;
    scale*=a.optics.xyz;
    if(!any(scale>vec3f(0.0))){break;}
    // A straight outgoing segment cannot hit its own planar triangle.
    // At large coordinates the offset below may round to zero in f32.
    // Do not exclude the instance or any face from earlier segments.
    previous=u32(h.x);
    d=reflect(d,a.normal);
    p=x+d*.0002;
    ${gradients?`rayTravel+=h.w+.0002;
    raySpreadX=reflect(raySpreadX,a.normal);
    raySpreadY=reflect(raySpreadY,a.normal);`:''}
    ${layers?'after=.0001; sheets=0u;':''}
    ${media?`exitAt=0.;loss=vec3f(0.);travelled=0.;
    ${gradients?'rayShiftX=reflect(rayShiftX,a.normal);rayShiftY=reflect(rayShiftY,a.normal);':''}`:''}
    segment++;
  }
  // If a reflection missed or exhausted its budget, the remaining weight
  // returns to the last opaque surface. No HDR subtraction or black holes.
  ${lazy?`if(delayed.w>0.0&&any(scale>vec3f(0.0))){
    fallback=sampleRay(delayed,at,incident,false).radiance;
  }`:''}
  return vec4f(sum+scale*fallback,1.0);
}
`;
  };
  return classify+response+(split?trace(true):'')+trace(false);
}
