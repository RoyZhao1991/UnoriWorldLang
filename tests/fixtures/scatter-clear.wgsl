// The triangle containing the lamp and all quadrature points encloses
// every direct connection between them. If its *box* is disjoint from
// all triangles, each connection stays in the current homogeneous medium.
// Include an error margin for cancellation when translating far from zero.
fn rayClearBeam(x0:vec3f,d:vec3f,interval:vec2f,dt:f32,lamp:vec3f)->bool{
  let a=x0+d*(interval.x+.5*dt);
  let b=x0+d*(interval.y-.5*dt);
  let margin=.000008*(vec3f(1.+interval.y)+abs(x0)+abs(lamp));
  let lo=min(min(a,b),lamp)-margin;
  let hi=max(max(a,b),lamp)+margin;
  let end=u32(rayScene[0].a.x);
  var j=1u;
  while(j<end){
    let node=rayScene[j];
    j++;
    if(node.color.w==0.){
      if(any(hi<node.a.xyz)||any(lo>node.b.xyz)){j=u32(node.a.w);}
    }else{
      let lower=min(node.a.xyz,min(node.b.xyz,node.c.xyz));
      let upper=max(node.a.xyz,max(node.b.xyz,node.c.xyz));
      if(!any(hi<lower)&&!any(lo>upper)){return false;}
    }
  }
  return true;
}
