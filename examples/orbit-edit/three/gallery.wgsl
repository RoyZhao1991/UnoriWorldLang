// Handwritten Babylon ShaderMaterial counterpart of examples/orbital.
// One central body and twelve moving satellites. No WorldLang runtime.
fn ball(i:i32,m:vec4f)->vec4f {
  if (i==0) {return vec4f(0.,1.35,0.,.81);}
  let theta=f32(i)*.5235987756+m.x*.31;
  let orbit=2.01+.19*cos(3.*theta-1.4*m.x);
  let elevation=1.38+m.z*sin(2.*theta+m.x);
  let radius=.278+.077*sin(theta*5.-m.x);
  return vec4f(orbit*cos(theta),elevation,orbit*sin(theta),radius);
}

fn closest(origin:vec3f,ray:vec3f,m:vec4f)->vec2f {
  var best=vec2f(70.,-2.);
  if (ray.y < -.0001) {
    let t=-origin.y/ray.y;
    if (t>.001 && t<best.x) {best=vec2f(t,-1.);}
  }
  // Swept sphere across all legal spring settings, padded in f32.
  let v=origin-vec3f(0.,1.38,0.);
  let n=dot(ray,ray);
  if(n>=1e-20 && n<=1e20 && best.x>=0.){
    let k=clamp(-dot(v,ray)/n,0.,best.x);
    let d=v+k*ray;
    let r2=2.8f*2.8f;
    if(dot(d,d)>r2+0.000003814697265625*(dot(v,v)+r2)){return best;}
  }
  for(var i=0;i<13;i++){
    let b=ball(i,m);
    let offset=origin-b.xyz;
    let proj=dot(offset,ray);
    let disc=proj*proj-dot(offset,offset)+b.w*b.w;
    if (disc>0.) {
      let t=-proj-sqrt(disc);
      if(t>.001 && t<best.x){best=vec2f(t,f32(i));}
    }
  }
  return best;
}
fn environmentLight(d:vec3f)->vec3f {
  let f=smoothstep(-.14,.92,d.y);
  let band=smoothstep(.995,.999,cos(7.*d.x-3.6*d.z))*smoothstep(.14,.5,d.y);
  return mix(vec3f(.016,.026,.059),vec3f(.18,.37,.52),f)+band*vec3f(3.8,4.,4.2);
}
fn unitDirection(d:vec3f)->vec3f {
  return d*inverseSqrt(max(dot(d,d),1e-37));
}
fn gallery(uv:vec2f,m:vec4f)->vec3f {
  let screen=uv*vec2f(2.,-2.)+vec2f(-1.,1.);
  let local=normalize(uniforms.cameraZ.xyz+uniforms.cameraX.xyz*screen.x+uniforms.cameraY.xyz*screen.y);
  let z=vec3f(sin(m.y),0.,cos(m.y));
  let x=vec3f(z.z,0.,-z.x);
  let y=vec3f(0.,1.,0.);
  var p=z*6.15+y*2.56;
  var d=x*local.x+(y*.96-z*.28)*local.y+(z*.96+y*.28)*local.z;
  let lightDir=unitDirection(vec3f(.66*cos(m.x*.37)-.28,1.,.5+.48*sin(m.x*.37)));
  var weight=vec3f(1.);
  var sum=vec3f(0.);
  for(var j=0;j<3;j++){
    let intersection=closest(p,d,m);
    let id=intersection.y;
    if(id < -1.5){return sum+weight*environmentLight(d);}
    let surfacePoint=p+d*intersection.x;
    var normal=y;
    var base=vec3f(.035,.062,.11);
    var reflection=.34;
    var exponent=75.;
    if(id<0.){
      let r=length(surfacePoint.xz);
      let inner=1.-smoothstep(.006,.023,abs(r-2.56));
      let outer=1.-smoothstep(.004,.013,abs(r-2.66));
      base+=vec3f(2.3,1.02,.25)*(inner+outer*.6);
    }else{
      normal=unitDirection(surfacePoint-ball(i32(id),m).xyz);
      base=mix(vec3f(.018,.18,.25),vec3f(.94,.31,.075),.5+.5*sin(id*2.6));
      reflection=.44;
      if(id==0.){
        reflection=.86;
        exponent=190.;
        base=vec3f(.12,.15,.22)+vec3f(.81,.27,.052)*smoothstep(.86,.94,cos(normal.y*24.));
      }
    }
    p=surfacePoint+normal*.002;
    let power=select(0.,m.w,closest(p,lightDir,m).y < -1.5);
    let factor=reflection+(1.-reflection)*pow(max(0.,1.+dot(normal,d)),5.);
    d=reflect(d,normal);
    let highlight=pow(max(0.,dot(d,lightDir)),exponent);
    let lit=base*(.09+1.9*power*max(0.,dot(normal,lightDir)))+vec3f(5.,4.7,3.9)*power*highlight;
    sum+=weight*lit*(1.-.65*factor);
    weight=weight*(vec3f(.84)+base*.14)*factor;
  }
  return sum+weight*environmentLight(d);
}
