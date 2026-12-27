// Compile a finite, front-to-back specular path. Opaque hits reflect one
// direction. Thin sheets attenuate that same segment, never fork the path.
// The single-bounce opaque default needs none of these functions or fields.
export function reflectionPath(cinema,materials,roots,gradients){
  const bounces=cinema.reflectionBounces??1,layers=cinema.reflectionLayers??0;
  if(bounces===1&&!layers)return '';
  const sheets=[...roots.keys()].filter(id=>materials[id].blend);
  const classify=layers?`
fn rayLayerMode(id:u32)->u32{
  switch id {
    ${sheets.map(id=>'case '+id+'u:{return '+(materials[id].twoSided?'2u':'1u')+';}').join('\n    ')}
    default:{return 0u;}
  }
}
// Shadow rays need the authored opacity only. Never call the recursive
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
}`:'';
  const query=layers?'rayHitSegment(p,d,1e12,false,after,true,previous)':'rayReflectedHit(p,d,1e12,false,previous)';
  return classify+`
fn rayResponse(s:S_core_Surface,n:vec3f,d:vec3f)->vec3f{
  let rough=saturate(s.rough_);
  if(rough>=.85||s.scene_reflection_>0.0||dot(n,n)<.5){return vec3f(0.0);}
  let f0=mix(vec3f(.04),saturate(s.albedo_),saturate(s.metal_));
  let fr=mix(f0,vec3f(1.0),pow(1.0-saturate(-dot(n,d)),5.0));
  return Q.light.y*(1.0-smoothstep(.15,.85,rough))*fr;
}
fn reflectedPath(origin:vec3f,direction:vec3f,original:vec3f)->vec4f{
  var p=origin;
  var d=direction;
  var sum=vec3f(0.0);
  var scale=vec3f(1.0);
  var fallback=original;
  var segment=1u;
  var previous=0u;
  ${layers?'var after=0.0001; var sheets=0u;':''}
  // An extra intersection per segment admits the opaque backing after
  // exactly the permitted number of sheets. Further sheets truncate here.
  for(var i=0u;i<${bounces*(layers+1)}u;i++){
    let h=${query};
    if(h.w<=0.0){
      if(i==0u){return vec4f(0.0);}
      break;
    }
    let x=p+h.w*d;
    ${layers?`if(sheets==${layers}u){
      let tag=rayScene[u32(h.x)].color;
      if(tag.w>=2.0&&rayLayerMode(u32(tag.x))!=0u){break;}
    }`:''}
    let a=sampleRay(h,x,d);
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
    segment++;
  }
  // If a reflection missed or exhausted its budget, the remaining weight
  // returns to the last opaque surface. No HDR subtraction or black holes.
  return vec4f(sum+scale*fallback,1.0);
}
`;
}
