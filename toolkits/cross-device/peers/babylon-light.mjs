// Babylon WGSL ShaderMaterial. Keep the primary search and any-hit shadow
// query separate in meaning. A ray toward the lamp has positive y and
// cannot strike the horizontal floor.
export function babylonLight(vertex,any=false){
  const pose=`fn placeB(index:i32)->vec4f {
  if(index==0){return vec4f(0.,1.35,0.,.81);}
  let phase=uniforms.control.x;
  let spin=f32(index)*.5235987756+phase*.31;
  let dist=2.01+.19*cos(3.*spin-1.4*phase);
  let wave=sin(2.*spin+phase);
  let size=.278+.077*sin(spin*5.-phase);
  return vec4f(dist*cos(spin),1.38+uniforms.control.z*wave,dist*sin(spin),size);
}`;
  let vars='',setPose='',copy='',resolve='';
  if(vertex){
    for(let i=1;i<=12;i++){
      vars+='flat varying beadB'+i+':vec4f;\n';
      setPose+='vertexOutputs.beadB'+i+'=placeB('+i+');\n';
      copy+='cloudB['+i+']=input.beadB'+i+';\n';
      resolve+='visitB(cloudB['+i+'],'+i+',start,velocity,&impact);\n';
    }
    resolve='visitB(vec4f(0.,1.35,0.,.81),0,start,velocity,&impact);\n'+resolve;
  }else{
    resolve=`for(var b=0;b<13;b++){
      visitB(placeB(b),b,start,velocity,&impact);
      ${any?"if(shadow && impact.id>=0){break;}":""}
    }`;
  }
  const fragment=`${vars}
${vertex?'var<private> cloudB:array<vec4f,13>;':pose}
struct ContactB { travel:f32, id:i32${vertex?", offset:vec3f":""} }
fn visitB(sphere:vec4f,label:i32,o:vec3f,v:vec3f,hit:ptr<function,ContactB>){
  let a=o-sphere.xyz;
  let b=dot(a,v);
  let q=b*b-dot(a,a)+sphere.w*sphere.w;
  if(q<=0.){return;}
  let t= -b-sqrt(q);
  if(t<=.001 || t>=(*hit).travel){return;}
  (*hit).id=label;
  (*hit).travel=t;
  ${vertex?"(*hit).offset=sphere.xyz;":""}
}
fn testB(start:vec3f,velocity:vec3f,shadow:bool)->ContactB {
  var impact=ContactB(70.,-2${vertex?",vec3f(0.)":""});
  if(!shadow && velocity.y< -.0001){
    let t= -start.y/velocity.y;
    if(t>.001 && t<70.){impact.id= -1;impact.travel=t;}
  }
  let shift=start-vec3f(0.,1.38,0.);
  let norm=dot(velocity,velocity);
  if(norm>=1.e-20 && norm<=1.e20){
    let t=clamp(-dot(shift,velocity)/norm,0.,impact.travel);
    let nearest=shift+t*velocity;
    let bound=2.8f*2.8f;
    let margin=.000003814697265625*(dot(shift,shift)+bound);
    if(dot(nearest,nearest)>bound+margin){return impact;}
  }
  ${resolve}
  return impact;
}
fn skyB(v:vec3f)->vec3f{
  let space=mix(vec3f(.016,.026,.059),vec3f(.18,.37,.52),smoothstep(-.14,.92,v.y));
  let slot=smoothstep(.995,.999,cos(7.*v.x-3.6*v.z));
  return space+(slot*smoothstep(.14,.5,v.y))*vec3f(3.8,4.,4.2);
}
fn unitB(x:vec3f)->vec3f{return x*inverseSqrt(max(dot(x,x),1.e-37));}
fn drawB(st:vec2f)->vec3f{
  let clip=st*vec2f(2.,-2.)+vec2f(-1.,1.);
  let lens=normalize(uniforms.cameraZ.xyz+uniforms.cameraX.xyz*clip.x+uniforms.cameraY.xyz*clip.y);
  let movement=uniforms.control;
  let phi=movement.x*.37;
  let key=unitB(vec3f(.66*cos(phi)-.28,1.,.5+.48*sin(phi)));
  let vertical=vec3f(0.,1.,0.);
  let axis=vec3f(sin(movement.y),0.,cos(movement.y));
  let frame=vec3f(axis.z,0.,-axis.x);
  var point=axis*6.15+vertical*2.56;
  var beam=frame*lens.x+(vertical*.96-axis*.28)*lens.y+(axis*.96+vertical*.28)*lens.z;
  var factor=vec3f(1.);
  var rgb=vec3f(0.);
  for(var links=3;links>0;links--){
    let hit=testB(point,beam,false);
    if(hit.id== -2){return rgb+factor*skyB(beam);}
    let spot=point+beam*hit.travel;
    var face=vertical;
    var paint:vec3f;
    var power=75.;
    var f0=.44;
    if(hit.id== -1){
      f0=.34;
      let rho=length(spot.xz);
      let bands=vec2f(1.)-smoothstep(vec2f(.006,.004),vec2f(.023,.013),abs(vec2f(rho)-vec2f(2.56,2.66)));
      paint=vec3f(.035,.062,.11)+vec3f(2.3,1.02,.25)*(bands.x+bands.y*.6);
    }else{
      face=unitB(spot-${vertex?"hit.offset":"placeB(hit.id).xyz"});
      if(hit.id>0){
        let copper=.5+.5*sin(f32(hit.id)*2.6);
        paint=mix(vec3f(.018,.18,.25),vec3f(.94,.31,.075),copper);
      }else{
        f0=.86;power=190.;
        let bands=smoothstep(.86,.94,cos(face.y*24.));
        paint=vec3f(.12,.15,.22)+vec3f(.81,.27,.052)*bands;
      }
    }
    point=spot+face*.002;
    var irradiance=movement.w;
    if(testB(point,key,true).id>=0){irradiance=0.;}
    let gloss=f0+(1.-f0)*pow(max(0.,1.+dot(face,beam)),5.);
    beam=reflect(beam,face);
    let diffuse=paint*(.09+1.9*irradiance*max(0.,dot(face,key)));
    let hot=vec3f(5.,4.7,3.9)*irradiance*pow(max(0.,dot(beam,key)),power);
    rgb+=factor*(diffuse+hot)*(1.-.65*gloss);
    factor=factor*(vec3f(.84)+paint*.14)*gloss;
  }
  return rgb+factor*skyB(beam);
}`;
  return {pre:vertex?'uniform control:vec4f;\n'+vars+pose+'\n':'',setPose,copy,fragment};
}
