// A reverse view probe classifies each closed placement by its nearest
// crossing. Only back-facing exits contain the point. A solid may be
// concave: counting *all* exits as containing solids would misclassify it.
// The same BVH, watertight edge test, tie rule and placement parity as
// normal transport apply, but frontmost opaque hits never end the probe.
export function originWGSL(capacity,ids,depth,gradients,scatter,porous){
  if(!capacity)return '';
  // A scene with only thin media has no candidate owners.
  if(!ids.length)return `
fn rayOriginEligible(id:u32)->bool{return false;}
fn rayOriginKeep(h:vec4f,owner:u32,rank:f32)->bool{return true;}
`;
  const canContain=ids.map(i=>'id=='+i+'u').join('||');
  return `
fn rayOriginEligible(id:u32)->bool{return ${canContain};}
var<private> rayOwnerHits:array<vec4f,${capacity}>;
var<private> rayOwnerCount:u32;
var<private> raySeeded:RayStack;
fn rayOriginKeep(h:vec4f,owner:u32,rank:f32)->bool{
  for(var i=0u;i<rayOwnerCount;i++){
    let prev=rayOwnerHits[i];
    let old=rayScene[u32(prev.x)];
    if(u32(abs(old.color.z))==owner){
      if(h.w<prev.w||(h.w==prev.w&&rank<old.a.w)){rayOwnerHits[i]=h;}
      return true;
    }
  }
  if(rayOwnerCount>=${capacity}u){return false;}
  rayOwnerHits[rayOwnerCount]=h;
  rayOwnerCount++;
  return true;
}
fn rayOriginSeed(p:vec3f)->bool{
  raySeeded.level=0u;
  rayOwnerCount=0u;
  var d=unit(F[4].xyz-p);
  // Extend past the eye when the camera is itself inside a closed solid.
  let status=rayMeshQuery(p,d,1e12,false,.0001,true,0u,true);
  if(status.w<0.){return false;}
  // A silhouette edge can yield one entry and one exit at the same
  // distance. Authored face order cannot determine containment there.
  // Retry once off the edge, without changing the actual transport ray.
  for(var i=0u;i<rayOwnerCount;i++){
    let uv=rayOwnerHits[i].yz;
    if(min(min(uv.x,uv.y),1.-uv.x-uv.y)<.000002){
      let axis=select(vec3f(0.,0.,1.),vec3f(0.,1.,0.),abs(d.z)>.8);
      let u=unit(cross(d,axis));
      d=unit(d+.000031*u+.000019*cross(d,u));
      rayOwnerCount=0u;
      if(rayMeshQuery(p,d,1e12,false,.0001,true,0u,true).w<0.){return false;}
      break;
    }
  }
  var distance:array<f32,${depth+1}>;
  for(var j=0u;j<rayOwnerCount;j++){
    let h=rayOwnerHits[j];
    let node=rayScene[u32(h.x)];
    let face=cross(node.b.xyz-node.a.xyz,node.c.xyz-node.a.xyz);
    if(dot(d,face)*sign(node.color.z)<=0.){continue;}
    // Read the actual material at the view-side face. Use a one-pixel
    // cone here, independent of the rough reflected direction.
    ${gradients?'let savedTravel=rayTravel;rayTravel=0.;':''}
    let state=rayInterfaceAt(h,p+h.w*d,-d,node.color);
    ${gradients?'rayTravel=savedTravel;':''}
    if(state.change==0${porous?'||!rayAccept(state.coverage)':''}){continue;}
    if(raySeeded.level>=${depth}u){return false;}
    // Far to near corresponds to the entering order along the view.
    raySeeded.level++;
    var i=raySeeded.level;
    while(i>1u&&distance[i-1u]<h.w){
      distance[i]=distance[i-1u];
      raySeeded.values[i]=raySeeded.values[i-1u];
      i--;
    }
    distance[i]=h.w;
    raySeeded.values[i]=RayInterior(state.loss,state.index,u32(abs(node.color.z))${scatter?',state.haze':''});
  }
  return true;
}
`;
}
