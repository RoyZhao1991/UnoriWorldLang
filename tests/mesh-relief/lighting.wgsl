fn studio(d:vec3f)->vec3f{
  let base=mix(vec3f(.018,.025,.046),vec3f(.21,.32,.37),smoothstep(-.6,.55,d.y));
  let cool=smoothstep(.92,.995,cos(7.8*d.x-2.9*d.z));
  let warm=smoothstep(.86,.99,cos(13.*d.y+1.1*d.x));
  return base+vec3f(4.2,5.8,7.4)*cool*smoothstep(.17,.56,d.y)+vec3f(3.4,1.3,.32)*warm*smoothstep(-.12,.62,d.z);
}
fn unitVector(v:vec3f)->vec3f{return v*inverseSqrt(max(dot(v,v),1e-37));}
fn lighting(point:vec3f,frameAndID:vec4f,localPoint:vec3f,control:vec4f,camera:vec4f)->vec4f{
  let n=unitVector(frameAndID.xyz);
  let ray=camera.xyz-point;
  let eye=ray/length(ray);
  let t=control.x;
  let delta=vec3f(4.5*sin(t*.69),3.2,2.1+1.3*cos(t))-point;
  let l=unitVector(delta);
  let heat=smoothstep(-.35,.6,sin(frameAndID.w*.13+point.y-3.*t));
  let paint=mix(vec3f(.03,.55,.81),vec3f(.96,.26,.049),heat);
  let r=reflect(-eye,n);
  let gain=control.w*17./(.6+dot(delta,delta));
  let fresnel=pow(max(1.-clamp(dot(n,eye),0.,1.),0.),5.);
  let spec=pow(max(0.,dot(r,l)),48.+132.*heat);
  let diffuse=paint*(.10+max(0.,dot(n,l))*gain*.58);
  let shine=studio(r)*mix(paint*.74,vec3f(1.),fresnel);
  let pulse=pow(max(.5+.5*cos(localPoint.x*18.849556+2.5*t+.31*frameAndID.w),0.),29.);
  return vec4f(diffuse+shine+vec3f(5.8,5.2,4.1)*spec*gain+paint*pulse*.52,1.);
}
