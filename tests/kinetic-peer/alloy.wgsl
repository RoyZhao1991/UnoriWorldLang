uniform control:vec4f;
uniform cameraAt:vec4f;
varying point:vec3f;
varying localPoint:vec3f;
varying frameAndID:vec4f;
fn normalized(v:vec3f)->vec3f{return v*inverseSqrt(max(dot(v,v),1e-37));}
@fragment fn main(input:FragmentInputs)->FragmentOutputs {
  let id=input.frameAndID.w;
  let signY=select(1.,-1.,id<0.);
  let point=input.point;
  let position=vec3f(point.x,-1.24+signY*(point.y+1.24),point.z);
  let normal=normalized(input.frameAndID.xyz);
  let ray=uniforms.cameraAt.xyz-point;
  let view=ray/length(ray);
  let eye=view*vec3f(1.,signY,1.);
  let slot=(abs(id)-13.)/12.;
  let t=uniforms.control.x;
  let delta=vec3f(4.5*sin(t*.69),3.2,2.1+1.3*cos(t))-position;
  let l=normalized(delta);
  let heat=smoothstep(-.27,.18,cos(4.8*slot+t*.3));
  let base=mix(vec3f(.035,.50,.75),vec3f(.96,.34,.068),heat);
  let grains=.79+.19*cos(input.localPoint.y*125.66);
  let reflected=reflect(-eye,normal);
  let intensity=uniforms.control.w*17./(.6+dot(delta,delta));
  let fresnel=pow(1.-clamp(dot(normal,eye),0.,1.),5.);
  let spec=pow(max(0.,dot(reflected,l)),48.+132.*heat);
  let diffuse=base*(.10+max(0.,dot(normal,l))*intensity*.58)*grains;
  let shine=studio(reflected)*mix(base*.74,vec3f(1.),fresnel);
  let emission=pow(.5+.5*cos(input.localPoint.x*18.849556+2.5*t+7.8*slot),29.);
  var result=diffuse+shine+vec3f(5.8,5.2,4.1)*spec*intensity+base*emission*.52;
  if(id<0.){
    let mirror=.12+.47*pow(1.-abs(eye.y),5.);
    result=floorTile(-view)+result*vec3f(.47,.68,.82)*mirror;
  }
  fragmentOutputs.fragData0=vec4f(result,1.);
  let distance=clamp(1./max(.000016,input.position.w),0.,62000.);
  fragmentOutputs.fragData1=vec4f(floor(distance),fract(distance),0.,0.);
}
