// NodeMaterial optical nodes. The source is authored here, with no import
// of the Babylon shader or a generated shader. Identical arithmetic order
// matters at silhouettes and shadow boundaries.
export function threeLight(flat,occlusion=false){
  const ids=Array.from({length:12},(_,i)=>i+1);
  const body=`fn follower(number:f32,time:vec4f)->vec4f {
  if(number==0.){return vec4f(0.,1.35,0.,.81);}
  let direction=number*.5235987756+time.x*.31;
  let radius=2.01+.19*cos(3.*direction-1.4*time.x);
  let y=1.38+time.z*sin(2.*direction+time.x);
  return vec4f(radius*cos(direction),y,radius*sin(direction),.278+.077*sin(direction*5.-time.x));
}`;
  const table=flat?ids.map(i=>'var<private> orbit'+i+':vec4f;').join('\n'):body;
  const hits=flat?ids.map(i=>`recordSphere(&winner,src,axis,orbit${i},${i}.);`).join('\n    '):
    `for(var number=0;number<13;number++){
      recordSphere(&winner,src,axis,follower(f32(number),time),f32(number));
      ${occlusion?'if(shadow && winner.number>=0.){break;}':''}
    }`;
  const methods=`${table}
struct Result3 {distance:f32,number:f32${flat?",center:vec3f":""}}
fn recordSphere(chosen:ptr<function,Result3>,src:vec3f,axis:vec3f,form:vec4f,i:f32){
  let v=src-form.xyz;
  let proj=dot(v,axis);
  let margin=proj*proj-dot(v,v)+form.w*form.w;
  if(margin>0.){
    let root=-proj-sqrt(margin);
    if(root>.001 && root<(*chosen).distance){*chosen=Result3(root,i${flat?",form.xyz":""});}
  }
}
fn find3(src:vec3f,axis:vec3f,time:vec4f,shadow:bool)->Result3 {
  var winner=Result3(70.,-2.${flat?",vec3f(0.)":""});
  if(axis.y < -.0001){
    let ground=-src.y/axis.y;
    if(ground>.001 && ground<70.){winner=Result3(ground,-1.${flat?",vec3f(0.)":""});}
  }
  let v=src-vec3f(0.,1.38,0.);
  let d2=dot(axis,axis);
  let centre=clamp(-dot(v,axis)/d2,0.,winner.distance);
  let delta=v+centre*axis;
  let rr=2.8f*2.8f;
  if(d2>=1e-20 && d2<=1e20 && dot(delta,delta)>rr+0.000003814697265625*(dot(v,v)+rr)){return winner;}
  ${flat?"recordSphere(&winner,src,axis,vec4f(0.,1.35,0.,.81),0.);":""}
  ${hits}
  return winner;
}
struct Surface3 { tint:vec3f, norm:vec3f, reflectance:f32, hardness:f32 }
fn surface3(at:vec3f,hit:Result3,time:vec4f)->Surface3 {
  if(hit.number<0.){
    let radius=length(at.xz);
    let a=1.-smoothstep(.006,.023,abs(radius-2.56));
    let b=1.-smoothstep(.004,.013,abs(radius-2.66));
    return Surface3(vec3f(.035,.062,.11)+vec3f(2.3,1.02,.25)*(a+b*.6),vec3f(0.,1.,0.),.34,75.);
  }
  let normal=at-${flat?"hit.center":"follower(f32(i32(hit.number)),time).xyz"};
  let unit=normal*inverseSqrt(max(dot(normal,normal),1e-37));
  if(hit.number==0.){
    let ornament=smoothstep(.86,.94,cos(unit.y*24.));
    return Surface3(vec3f(.12,.15,.22)+vec3f(.81,.27,.052)*ornament,unit,.86,190.);
  }
  let enamel=mix(vec3f(.018,.18,.25),vec3f(.94,.31,.075),.5+.5*sin(hit.number*2.6));
  return Surface3(enamel,unit,.44,75.);
}
fn integrate3(coords:vec2f,time:vec4f,horiz:vec3f,vert:vec3f,base:vec3f)->vec3f {
  let ndc=coords*vec2f(2.,-2.)+vec2f(-1.,1.);
  let film=normalize(base+horiz*ndc.x+vert*ndc.y);
  let radial=vec3f(sin(time.y),0.,cos(time.y));
  let right=vec3f(radial.z,0.,-radial.x);
  let up=vec3f(0.,1.,0.);
  var eye=radial*6.15+up*2.56;
  var ray=right*film.x+(up*.96-radial*.28)*film.y+(radial*.96+up*.28)*film.z;
  let lamp=vec3f(.66*cos(time.x*.37)-.28,1.,.5+.48*sin(time.x*.37));
  let L=lamp*inverseSqrt(max(dot(lamp,lamp),1e-37));
  var spectrum=vec3f(0.);
  var gain=vec3f(1.);
  for(var depth=0;depth<3;depth++){
    let chosen=find3(eye,ray,time,false);
    if(chosen.number== -2.){break;}
    let position=eye+ray*chosen.distance;
    let s=surface3(position,chosen,time);
    eye=position+s.norm*.002;
    let visibility=select(0.,time.w,find3(eye,L,time,true).number== -2.);
    let facing=max(0.,1.+dot(s.norm,ray));
    let F=s.reflectance+(1.-s.reflectance)*pow(facing,5.);
    ray=reflect(ray,s.norm);
    let reflection=pow(max(0.,dot(ray,L)),s.hardness);
    let radiance=s.tint*(.09+1.9*visibility*max(0.,dot(s.norm,L)))+vec3f(5.,4.7,3.9)*visibility*reflection;
    spectrum+=gain*radiance*(1.-.65*F);
    gain=gain*(vec3f(.84)+s.tint*.14)*F;
  }
  let ceiling=smoothstep(-.14,.92,ray.y);
  let lights=smoothstep(.995,.999,cos(7.*ray.x-3.6*ray.z))*smoothstep(.14,.5,ray.y);
  let env=mix(vec3f(.016,.026,.059),vec3f(.18,.37,.52),ceiling)+vec3f(3.8,4.,4.2)*lights;
  return spectrum+gain*env;
}`;
  const inputs=flat?ids.map(i=>',v'+i+':vec4f').join(''):'';
  const transfer=flat?ids.map(i=>'orbit'+i+'=v'+i+';').join('\n'):'';
  const fragment=`fn sample3(coords:vec2f,time:vec4f,x:vec4f,y:vec4f,z:vec4f${inputs})->vec4f {
    ${transfer}
    return vec4f(integrate3(coords,time,x.xyz,y.xyz,z.xyz),1.);
  }`;
  return {body,methods,fragment,flat};
}
