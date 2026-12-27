// The four nested coverage masks are shared by raster and reflected
// surfaces. Sample rank follows the bit insertion order 0,3,2,1.
// Prefixes with the same optical history are traced once per pixel.
export const coverage='array<u32,5>(0u,1u,9u,13u,15u)[u32(round(4.0*saturate(a)))]';

export function maskWGSL(ids,gradients,media,rough,single){
  const match=ids.map(id=>'id=='+id+'u').join('||');
  const entry=rough?'reflectedSample':'reflectedPath';
  const common=`
fn rayCutout(id:u32)->bool{return ${match};}
fn rayCount(a:f32)->u32{return countOneBits(${coverage});}

// Shadow queries have their own stack. Each mask only absorbs the
// additional fraction of the still uncovered light. Blend remains linear.
fn rayOpacity(id:u32,a:f32,used:ptr<function,u32>)->f32{
  if(!rayCutout(id)){return saturate(a);}
  let before=*used;
  let after=max(before,rayCount(a));
  *used=after;
  return f32(after-before)/f32(max(1u,4u-before));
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
    if(rayRank==0u&&rayEnd==4u){return hit;}
    result+=hit*(.25*f32(rayEnd-rayRank));
    if(rayEnd==4u){break;}
    rayRank=rayEnd;
  }
  return result;
}
`;
}
