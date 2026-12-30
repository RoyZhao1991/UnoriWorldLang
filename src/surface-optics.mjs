// Shared Surface lighting and normal reconstruction. The projection
// determines derivative inputs and where to publish reflection weights.
// Both backends emit the same model, with no per-pixel path selection.
const outputs={
  base:`  if (SCREEN_RAYS && s.scene_reflection_>0.0) {
    rayData=vec3f(ur,rough);
    rayWeight=fr*horizon;
  }`,
  top:`    if (SCREEN_RAYS && s.scene_reflection_>0.0) {
      rayWeight*=transmittance;
      // Only replace the lobe actually traced. Never subtract the top
      // environment from the substrate. Keep the more reflective lobe.
      if(visibility*fresnel>max(rayWeight.x,max(rayWeight.y,rayWeight.z))){
        rayData=vec3f(probe_uv(tr),finish);
        rayWeight=vec3f(visibility*fresnel);
      }
    }`,
  film:`    if (SCREEN_RAYS && s.scene_reflection_>0.0) {
      rayWeight*=attenuation;
      if(weight>max(rayWeight.x,max(rayWeight.y,rayWeight.z))){
        rayWeight=vec3f(weight);
        rayData=vec3f(probe_uv(wr),water.rough);
      }
    }`,
  weight:`  if(SCREEN_RAYS && s.scene_reflection_>0.0){
    rayWeight*=saturate(s.scene_reflection_)*saturate(s.ao_)*ambientField.a*(1.0-smoothstep(0.24,0.56,rayData.z));
  }`,
};

// Unit-source outgoing radiance includes the BRDF, visibility and all
// solar paths. A valid zero is full extinction. Unset means ordinary light.
export function solarScope(enabled){
  return enabled?{
    solarBegin:'  if(s.solarResponse.w>0.){c+=s.solarResponse.xyz*F[9].xyz;}else{\n',
    solarEnd:'  }\n'
  }:{solarBegin:'',solarEnd:''};
}

export function surfaceModules(view,{spots=false,variableSun=false,resolvedSolar=false,spectral=true}={}){
  if(view!=='raster'&&view!=='ray')throw TypeError('Unknown surface stage '+view);
  const ray=view==='ray';
  const X=ray?'rayWorldX':'dpdx(p)',Y=ray?'rayWorldY':'dpdy(p)';
  const screen=ray?{base:'',top:'',film:'',weight:''}:outputs;
  const lamps=`@group(0) @binding(${ray?13:1}) var<uniform> lamps: LightBlock;
struct LightBlock {
  items: array<Light,32>, origin: vec4f, scale: vec4f, slabs: array<vec4u,64>, bounce: array<vec4f,4>
  ${spots?',cones: array<vec4f,32>':''}
}
${spots?`
// Unit axis points from light to target. A negative cutoff marks ordinary
// lamps. Feather the outer quarter of the cosine range inside the cone.
fn cone_gain(i:u32,toLamp:vec3f)->f32 {
  let cone=lamps.cones[i];
  if(cone.w < -0.5){return 1.0;}
  return smoothstep(cone.w,max(cone.w+1e-6,mix(cone.w,1.0,0.25)),dot(cone.xyz,-toLamp));
}
`:''}
fn local_lights(pos:vec3f, count:u32)->u32 {
  if (!LOCAL_LIGHTS){return 0u;}
  if (count<=4u) { return (1u<<count)-1u; }
  let coord=(pos-lamps.origin.xyz)*lamps.scale.xyz;
  if(any(coord < vec3f(-0.01)) || any(coord > vec3f(64.01))){return 0u;}
  let cell=vec3u(clamp(coord,vec3f(0.0),vec3f(63.0)));
  return lamps.slabs[cell.x].x & lamps.slabs[cell.y].y & lamps.slabs[cell.z].z;
}
`;
  const environment=`fn env(uv: vec2f, lod: f32) -> vec3f { return textureSampleLevel(envMap, envSmp, uv, lod).rgb; }
// Inverse of r = band / (10 - band). Spend more resolution on gloss.
fn spec_band(r:f32)->f32 { return 10.0*r/(1.0+r); }
`;
  const distribution=`fn pow5(x:f32)->f32 { let s=x*x; return s*s*x; }
// GGX with height-correlated Smith visibility. Clamp only after summing
// the projected masking lengths so grazing highlights retain their width.
fn lobe(nv:f32,nl:f32,nh:f32,a:f32)->f32 {
  let a2=a*a;
  let d=fma(nh*nh,a2-1.0,1.0);
  let g=vec2f(nv,nl);
  let projected=sqrt(g*g*(1.0-a2)+a2);
  return a2/(6.2831853*d*d*max(1e-5,dot(g.yx,projected)));
}
`;
  const response=`struct Liquid { n:vec3f, nv:f32, coverage:f32, rough:f32, depth:vec3f }
${spectral?`fn measured(index:f32,mu:f32)->vec3f{
  let a=clamp(mu,0.0,1.0)*16.0;
  let i=17u*(u32(clamp(index,1.0,6.0))-1u)+u32(floor(a));
  return mix(materialSpectra[i],materialSpectra[min(i+1u,101u)],fract(a));
}`:''}
struct LayersBRDF { response:vec2f, water:Liquid, top:vec3f, tv:f32, u:vec3f, b:vec3f, view:vec2f, scale:vec2f, v2:f32, extinction:vec3f, grazing:vec3f, view5:f32 }
fn brushed_lobe(a:f32,l:vec3f,invH:f32,nv:f32,nl:f32,nh:f32,m:LayersBRDF)->f32 {${variableSun?'\n  if(nl<=0.){return 0.;}':''}
  let a2=a*a;
  let xy=vec2f(dot(m.u,l),dot(m.b,l));
  let sum=m.view+xy;
  let d=dot(sum*sum,m.scale)*invH+a2*nh*nh;
  let z2=vec2f(nv*nv,nl*nl);
  let projected=sqrt(vec2f(m.v2,dot(xy*xy,m.scale.yx))*a2+z2);
  return a2/(6.2831853*d*d*max(1e-5,dot(vec2f(nl,nv),projected)));
}
// Optical path through an index-1.5 dielectric. Snell refraction
// bounds the path at grazing incidence. Zero absorption folds to 1.
fn film(depth:vec3f,mu:f32,nu:f32)->vec3f {
  let lengths=3.0*inverseSqrt(vec2f(5.0)+4.0*vec2f(mu*mu,nu*nu));
  return exp(-depth*(lengths.x+lengths.y));
}
// Dielectric interface. Film index 4/3 gives F0=1/49 and sin² ratio 9/16.
// The liquid/varnish interface beneath it has F0=1/289.
fn liquid_loss(depth:vec3f,mu:f32,nu:f32)->vec3f {
  let lengths=4.0*inverseSqrt(vec2f(7.0)+9.0*vec2f(mu*mu,nu*nu));
  return exp(-depth*(lengths.x+lengths.y));
}
fn brdf(n:vec3f,v:vec3f,l:vec3f,nv:f32,cosine:f32,diffuse:vec3f,f0:vec3f,rough:f32,coat:f32,finish:f32,spread:f32,wrap:vec3f,fuzz:f32,layers:LayersBRDF)->vec3f {
  let nl=saturate(cosine);
  let sum=v+l;
  let invLen=inverseSqrt(max(dot(sum,sum),1e-14));
  let invH=invLen*invLen;
  let nh=saturate(dot(n,sum)*invLen); let vh=saturate(dot(v,sum)*invLen);
  let grazing=pow5(1.0-vh);
  var f=fma(layers.grazing,vec3f(grazing),f0);
  ${spectral?`if(layers.response.x>0.0 && layers.response.y>0.0){
    let baseline=measured(layers.response.x,1.0);
    let schlick=mix(baseline,vec3f(1.0),grazing);
    f=saturate(f+(measured(layers.response.x,vh)-schlick)*layers.response.y);
  }`:''}
  // Per-channel diffuse wrap only. Specular never leaks behind the light.
  let projected=max(vec3f(cosine)+wrap,vec3f(0.0));
  let edge=2.0*vh*vh*rough-0.5;
  let fd=(1.0+edge*pow5(1.0-nl))*(1.0+edge*layers.view5);
  var spec:f32;
  if(!BRUSHED || layers.scale.x==1.0){spec=lobe(nv,nl,nh,rough*rough);}
  else {spec=brushed_lobe(rough*rough,l,invH,nv,nl,nh,layers);}
  var base=diffuse*(1.0-f)*fd*projected+f*spec*nl;
  if(FIBRES && fuzz>0.0) {
    let inv=1.0/max(rough,0.15);
    let velvet=(2.0+inv)*pow(max(0.0,1.0-nh*nh),0.5*inv)*0.15915494;
    let fibers=(1.0+wrap)*sqrt(max(vec3f(0.0),diffuse))*velvet*nl/max(4.0*(nl+nv-nl*nv),0.001);
    base=base*(1.0-0.2*fuzz)+fibers*fuzz;
  }
  let water=layers.water;
  if(COATED && coat>0.0){
    let a=min(1.0,finish+spread);
    let tl=saturate(dot(layers.top,l)); let th=saturate(dot(layers.top,sum)*invLen);
    let f=mix(0.04,1.0/289.0,water.coverage);
    let transmission=(1.0-f)*(1.0-f)*(1.0-pow5(1.0-layers.tv))*(1.0-pow5(1.0-tl));
    let fc=coat*(f+(1.0-f)*grazing);
    base=base*mix(vec3f(1.0),transmission*film(layers.extinction,layers.tv,tl),coat)+vec3f(fc*lobe(layers.tv,tl,th,a*a)*tl);
  }
  if(LIQUID && water.coverage>0.0){
    let a=min(1.0,water.rough+spread);
    let tl=saturate(dot(water.n,l)); let th=saturate(dot(water.n,sum)*invLen);
    let transmission=(48.0*48.0/2401.0)*(1.0-pow5(1.0-water.nv))*(1.0-pow5(1.0-tl));
    let fc=water.coverage*((1.0+48.0*grazing)/49.0);
    base=base*mix(vec3f(1.0),transmission*liquid_loss(water.depth,water.nv,tl),water.coverage)+vec3f(fc*lobe(water.nv,tl,th,a*a)*tl);
  }
  return base;
}
`;
  const tangent=`
// Build an orthonormal tangent frame from the final UV chart, even when
// rotated, nonuniformly scaled or mirrored. Degenerate charts stay flat.
fn map_normal(f:S_core_Fragment, uv:vec2f, rg:vec2f, strength:f32)->vec3f {
  let p=f.world_; let normal=f.normal_;
  let dx=${X}; let dy=${Y};
  ${ray?'let gradient=rayGradient(0u,uv); let u=gradient.xy; let v=gradient.zw;':'let u=dpdx(uv); let v=dpdy(uv);'}
  let det=u.x*v.y-u.y*v.x;
  let dt=(dx*v.y-dy*u.y)*sign(det);
  let t=dt-normal*dot(normal,dt);
  let b=cross(normal,t);
  let hand=sign(dot(b,dy*u.x-dx*v.x)*det);
  let xy=clamp((rg*255.0-128.0)/127.0,vec2f(-1.0),vec2f(1.0));
  let z=sqrt(max(1e-6,1.0-dot(xy,xy)));
  let inv=inverseSqrt(max(1e-30,dot(t,t)));
  let world=normal*z+(t*xy.x+b*(xy.y*hand))*(inv*strength);
  return select(normal,normalize(world),hand!=0.0 && dot(t,t)>1e-30);
}
`;
  const heightGradient=`fn relief(${ray?'':'p:vec3f, '}s:S_core_Surface) -> S_core_Surface {
  let n=safe_normalize3(s.normal_);
  let x=${X}; let y=${Y};
  let u=cross(y,n); let v=cross(n,x);
  let det=dot(x,u);
  let inv=select(0.0,1.0/det,abs(det)>1e-12);
  let h=vec3f(s.height_,s.coat_height_,s.grain_);
  ${ray?'let dx=rayHeightX-h; let dy=rayHeightY-h;':'let dx=dpdx(h); let dy=dpdy(h);'}
  var result=s;
  let top=select(n,s.coat_normal_,dot(s.coat_normal_,s.coat_normal_)>0.0);
  result.normal_=normalize(n-(dx.x*u+dy.x*v)*inv);
  result.coat_normal_=normalize(top-(dx.y*u+dy.y*v)*inv);
  if(dot(s.tangent_,s.tangent_)==0.0){result.tangent_=(dx.z*u+dy.z*v)*inv;}
  return result;
}
`;
  const setup=`${ray?'':'let n = normalize(s.normal_);'} let n1 = max(1.0,s.ior_);
  // A buried dielectric interfaces with the coat rather than air.
  let coatWeight=select(0.0,saturate(s.clearcoat_),COATED);
  let bareFresnel=(n1-1.0)/(n1+1.0); let buried=(n1-1.5)/(n1+1.5);
  let wet=select(0.0,saturate(s.film_weight_),LIQUID);
  let immersed=(3.0*n1-4.0)/(3.0*n1+4.0);
  let dielectric=mix(mix(bareFresnel*bareFresnel,immersed*immersed,wet),buried*buried,coatWeight);
  let slope=saturate(s.film_rough_);
  let extra=wet*0.125*slope*slope*slope*slope;
  let finish=filtered_width(s.coat_rough_,variance+extra);
  // RMS slope proxy for a pair of independent transmissions through
  // a rough varnish (eta 1.5). No extra blur through a polished film.
  let a=clamp(s.coat_rough_,0.0,1.0);
  let scatter=coatWeight*(2.0/9.0)*a*a*a*a;
  let rough=filtered_width(s.rough_,variance+scatter+extra);
  let metal=saturate(s.metal_);
  var spec=s.albedo_;
  ${spectral?'if(s.spectrum_>0.0 && metal>0.0){spec=mix(spec,measured(s.spectrum_,1.0),0.78);}':''}
  let f0 = mix(vec3f(dielectric), spec, metal); ${ray?'':'let ng = normalize(o.normal);'}
  let wrap=select(vec3f(0.0),saturate(s.scatter_)*(1.0-metal),TRANSLUCENT); let fringe=max(wrap.x,max(wrap.y,wrap.z));
  let fuzz=select(0.0,saturate(s.sheen_)*(1.0-metal),FIBRES); let diffuse=s.albedo_*(1.0-metal); let lambert=diffuse*0.318309886/((1.0+wrap)*(1.0+wrap));
  let nv=saturate(dot(n,v)); let viewCos=max(nv,1e-3);
  let top=select(n,safe_normalize3(s.coat_normal_),dot(s.coat_normal_,s.coat_normal_)>0.0);
  let tv=max(dot(top,v),1e-3);
  let tangent=s.tangent_-n*dot(n,s.tangent_);
  let strength=select(0.0,clamp(s.anisotropy_,-1.0,1.0),dot(tangent,tangent)>1e-10);
  let ratio=1.0-0.9*abs(strength);
  let axisU=safe_normalize3(tangent); let axisV=cross(n,axisU);
  let viewXY=vec2f(dot(v,axisU),dot(v,axisV));
  let scale=select(vec2f(ratio,1.0/ratio),vec2f(1.0/ratio,ratio),strength<0.0);
  let wn=select(top,safe_normalize3(s.film_normal_),dot(s.film_normal_,s.film_normal_)>0.0);
  let water=Liquid(wn,max(dot(wn,v),1e-3),wet,filtered_width(slope,variance),max(s.film_depth_,vec3f(0.0)));
  let layers=LayersBRDF(vec2f(s.spectrum_,metal),water,top,tv,axisU,axisV,viewXY,scale,dot(viewXY*viewXY,scale.yx),max(s.coat_depth_,vec3f(0.0)),(1.0-f0)*saturate(50.0*max(f0.r,max(f0.g,f0.b))),pow5(1.0-viewCos));
${ray?'  ':''}`;
  const indirect=`// A single direction for the distant field, tilted toward the view
  // along the broader axis. Local sources use the full elliptical lobe.
  var bent=n;
  if(BRUSHED && strength!=0.0){
    let axis=select(axisU,axisV,strength<0.0);
    bent=normalize(n+axis*(dot(v,axis)*abs(strength)*rough));
  }
  let r = reflect(-v, bent); let un = probe_uv(n); let ur = probe_uv(r); let ambientField = irradiance(${ray?'x':'o.world'}, n);
  // Match the first angular moment of the wrapped diffuse lobe.
  // The last two bands are cosine irradiance and the spherical mean.
  let amb = env(un, 5.0+dot(wrap,vec3f(1.0/6.0))) * F[8].w + ambientField.rgb;
  let response=integrated(f0,rough,nv); let fr=response.rgb;
  // A local normal can aim the lobe below the geometric surface. Attenuate
  // its occluded tail. A smooth lobe has a much narrower transition.
  let horizon=horizon_visibility(r,ng,rough);
  let fiberEdge=fuzz*pow5(1.0-nv);
  // An unresolved cavity can return diffuse light from its walls.
  // Sum the geometric series per channel, excluding specular and emission.
  let returned=diffuse*(1.0-fr);
  let escape=saturate(s.ao_);
  let cavity=returned/max(vec3f(1e-4),1.0-(1.0-escape)*saturate(returned));
  var indirect=(cavity+sqrt(max(diffuse,vec3f(0.0)))*fiberEdge*0.35)*amb+
    fr*env(ur,spec_band(rough))*F[8].w*horizon;
  // Return energy lost between microfacets of rough conductors.
  if(metal>0.0){
    let loss=1.0-response.a;
    let avg=f0+(1.0-f0)*(1.0/21.0);
    let multiple=fr*avg*loss/max(vec3f(0.001),1.0-avg*loss);
    indirect+=multiple*amb*metal;
  }
  // Dielectric varnish over a rough base. Reuse the environment pyramid.
  // A literal zero removes the second lobe in materials without a finish.
${screen.base}
  if (COATED && s.clearcoat_ > 0.0) {
    let f=mix(0.04,1.0/289.0,wet);
    let interfaceF=integrated(vec3f(f),finish,tv).x;
    let fresnel=interfaceF*coatWeight;
    let tr=reflect(-v,top); let visibility=horizon_visibility(tr,ng,finish);
    let transmitted=film(layers.extinction,tv,0.6666667)*((1.0-f)*20.0/21.0);
    let reflected=env(probe_uv(tr),spec_band(finish))*F[8].w;
    let transmittance=mix(vec3f(1.0),transmitted*(1.0-interfaceF),coatWeight);
    indirect=indirect*transmittance+reflected*(visibility*fresnel);
${screen.top}
  }
  if(LIQUID && wet>0.0){
    let wr=reflect(-v,wn);
    let fresnel=integrated(vec3f(1.0/49.0),water.rough,water.nv).x;
    let weight=wet*fresnel*horizon_visibility(wr,ng,water.rough);
    let transmission=liquid_loss(water.depth,water.nv,0.6666667)*((1.0-fresnel)*(48.0/49.0)*(20.0/21.0));
    let attenuation=mix(vec3f(1.0),transmission,wet);
    indirect=indirect*attenuation+env(probe_uv(wr),spec_band(water.rough))*(weight*F[8].w);
${screen.film}
  }
${screen.weight}
${ray?'  ':''}`;

  const modules={lamps,environment,distribution,response,tangent,heightGradient,setup,indirect};
  if(!ray){
    Object.assign(modules,solarScope(resolvedSolar));
    modules.particleLight=`    light+=lamp.c.xyz${spots?'*cone_gain(firstTrailingBit(mask),delta*inverseSqrt(max(d2,1e-7)))':''}*(0.125*phase_gain(k,mu)*falloff*falloff/(d2+0.35));
`;
    modules.surfaceLight=`    c += brdf(n, v, d * inv, viewCos, cosine * inv, lambert, f0, min(1.0,rough+spread), coatWeight, finish, spread, wrap, fuzz, layers) * lamps.items[i].c.xyz ${spots?'* cone_gain(i,d*inv) ':''}* (w * w * 3.14159265 / (d2 + 0.35));
`;
  }
  return modules;
}

// Resolve named imports exactly once. An unintended deletion or repetition
// is a build error even when the missing lobe would have been optimized out.
export function rasterSurface(source,options){
  const modules=surfaceModules('raster',options),pending=new Set(Object.keys(modules));
  modules.tangent='/*mapped*/'+modules.tangent+'/*end-mapped*/\n';
  modules.setup='  '+modules.setup;
  modules.indirect='  '+modules.indirect;
  const parts=source.split(/^[ \t]*\/\*@surface (\w+)\*\/[ \t]*\r?\n/m);
  for(let i=1;i<parts.length;i+=2){
    const name=parts[i];
    if(!pending.delete(name))throw Error('Unexpected surface import '+name);
    parts[i]=modules[name];
  }
  if(pending.size)throw Error('Missing surface imports '+[...pending].join(', '));
  return parts.join('');
}
