// Parameter mesh. A signed instance coordinate selects the hoop and
// whether to place it in front of or behind the reflecting plane.
attribute position:vec3f;
attribute world0:vec4f;
attribute world1:vec4f;
attribute world2:vec4f;
attribute world3:vec4f;
uniform control:vec4f;
uniform projectionX:vec4f;
uniform projectionY:vec4f;
uniform projectionZ:vec4f;
uniform projectionW:vec4f;
varying point:vec3f;
varying localPoint:vec3f;
varying frameAndID:vec4f;
@vertex fn main(input:VertexInputs)->FragmentInputs {
  let uv=input.position.xy;
  let id=input.world3.x;
  let a=uv.x*6.283185307179586;
  let b=uv.y*6.283185307179586;
  let slot=(abs(id)-13.)/12.;
  let drive=uniforms.control;
  let u=slot*4.9-drive.x*.83;
  let center=vec3f(slot*4.33,.55+.24*sin(u),.38*cos(u));
  let angle=.88+drive.y+1.46*slot+drive.z*sin(1.4*u+drive.x*.22);
  let horizontal=vec3f(cos(angle),0.,sin(angle));
  let axis=vec3f(-sin(angle),0.,cos(angle));
  let major=1.17+.31*cos(u*1.31);
  let minor=.058+.013*sin(slot*11.);
  let radial=horizontal*cos(a)+vec3f(0.,1.,0.)*sin(a);
  let normal=radial*cos(b)+axis*sin(b);
  var actual=center+radial*major+normal*minor;
  if(id<0.){actual.y=2.*-1.24-actual.y;}
  let offset=actual-input.position;
  let base=input.position*vec3f(input.world0.x,input.world1.y,input.world2.z);
  let point=base+offset;
  vertexOutputs.point=point;
  vertexOutputs.localPoint=input.position;
  vertexOutputs.frameAndID=vec4f(normal,id);
  let p=vec4f(point,1.);
  vertexOutputs.position=vec4f(dot(uniforms.projectionX,p),-dot(uniforms.projectionY,p),
                               dot(uniforms.projectionZ,p),dot(uniforms.projectionW,p));
}
