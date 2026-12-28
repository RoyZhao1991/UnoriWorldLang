// The four nested coverage masks are shared by raster and reflected
// surfaces. Sample rank follows the bit insertion order 0,3,2,1.
// Prefixes with the same optical history are traced once per pixel.
export const coverage='array<u32,5>(0u,1u,9u,13u,15u)[u32(round(4.0*saturate(a)))]';

export function maskWGSL(ids,gradients,media,rough,single,porous){
  const match=ids.map(id=>'id=='+id+'u').join('||');
  const entry=rough?'reflectedSample':'reflectedPath';
  const common=`
fn rayCutout(id:u32)->bool{return ${match};}
fn rayCount(a:f32)->u32{return countOneBits(${coverage});}

// Shadow queries have their own stack. Each mask only absorbs the
// additional fraction of the still uncovered light. Blend remains linear.
fn rayOpacity(id:u32,a:f32,used:ptr<function,u32>)->f32{
  if(!rayCutout(id)){return saturate(a);}
  ${porous?'return select(0.,1.,rayAccept(a));':`let before=*used;
  let after=max(before,rayCount(a));
  *used=after;
  return f32(after-before)/f32(max(1u,4u-before));`}
}

`;
  if(single)return common;
  return common+`var<private> rayRank:u32;
var<private> rayEnd:u32;
fn rayAccept(a:f32)->bool{
  let n=rayCount(a);
  if(rayRank>=n){return false;}
  rayEnd=min(rayEnd,n);
  return true;
}

fn ${entry}(origin:vec3f,direction:vec3f,original:vec3f)->vec4f{
  ${gradients?`let travel=rayTravel;
  let sx=raySpreadX;let sy=raySpreadY;
  ${media?'let ux=rayShiftX;let uy=rayShiftY;':''}`:''}
  var result=vec4f(0.);
  rayRank=0u;
  for(var i=0u;i<4u;i++){
    rayEnd=4u;
    ${gradients?`rayTravel=travel;
    raySpreadX=sx;raySpreadY=sy;
    ${media?'rayShiftX=ux;rayShiftY=uy;':''}`:''}
    let hit=reflectedRank(origin,direction,original);
    if(rayRank==0u&&rayEnd==4u){${porous?'rayEnd=0u;':''}return hit;}
    ${porous?`// Accumulate the four ranks in the original order even when their
    // radiance was evaluated together. A weighted product rounds differently.
    for(var j=rayRank;j<rayEnd;j++){result+=.25*hit;}`:'result+=hit*(.25*f32(rayEnd-rayRank));'}
    if(rayEnd==4u){break;}
    rayRank=rayEnd;
  }
  ${porous?'rayEnd=0u;\n  ':''}return result;
}
`;
}

// Never evaluate incident light from a shadow query. It needs only
// the coverage field, otherwise the shader would recurse into itself.
export function deepBlocker(porous){
  return `if(rayIsDeep(u32(tag.x))){
      ${porous?'if(rayAccept(rayDeepAt(h,p+d*h.w,d,tag).s.coverage_)){trans=vec3f(0.);}':'trans=vec3f(0.);'}
    }else `;
}

// A shadow cast inside a reflected sample must use its current rank,
// including any surface cutouts. GI can request lighting with no active
// reflection. In that case integrate disjoint rank intervals locally.
// Zero rayEnd means the caller does not already own a rank interval.
export const rankedTransmission=`fn rayTransmission(p:vec3f,d:vec3f,limit:f32)->vec3f{
  if(rayEnd!=0u){return rayTransmissionRank(p,d,limit);}
  var total=vec3f(0.);
  rayRank=0u;
  for(var i=0u;i<4u;i++){
    rayEnd=4u;
    let visibility=rayTransmissionRank(p,d,limit);
    for(var j=rayRank;j<rayEnd;j++){total+=.25*visibility;}
    if(rayEnd==4u){break;}
    rayRank=rayEnd;
  }
  rayEnd=0u;
  return total;
}
fn rayTransmissionRank`;
