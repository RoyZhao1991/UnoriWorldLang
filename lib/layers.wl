// All colours and transmittances are linear. Lengths use world units.
// Multi-layer dielectrics are evaluated by the renderer's angular BRDF.
// Use blend for adjacent materials and coat for X-on-Y stratification.

/// Optical depth per unit distance. The input excludes interface loss.
pub fn absorption(transmission:vec3,referenceThickness:f32)->vec3{
  let t=clamp(transmission,vec3(0.000001),vec3(1.0))
  return -log(t)/max(0.000001,referenceThickness)
}
pub fn transmit(coefficient:vec3,thickness:f32)->vec3{
  return exp(-max(coefficient,vec3(0.0))*max(0.0,thickness))
}
/// Dielectric plate. Thickness is along its normal, independent of view.
pub fn glass(n:vec3,ior:f32,roughness:f32,transmission:vec3,referenceThickness:f32,thickness:f32)->Medium{
  return Medium{normal:n,ior:clamp(ior,1.0,3.0),rough:saturate(roughness),
    absorption:absorption(transmission,referenceThickness),thickness:max(0.0,thickness)}
}
pub struct Film{
  coverage:f32=1.0,
  normal:vec3=vec3(0.0),
  rough:f32=0.08,
  transmission:vec3=vec3(1.0),
  reference:f32=1.0,
  thickness:f32=0.0
}
/// Solid varnish plus liquid overlayer. An unspecified normal inherits
/// the one below it. Each film retains its own normal and extinction.
pub fn coat(substrate:Surface,varnish:Film,liquid:Film)->Surface{
  var s=substrate
  s.clearcoat=saturate(varnish.coverage)
  s.coat_normal=varnish.normal
  s.coat_rough=saturate(varnish.rough)
  s.coat_depth=absorption(varnish.transmission,varnish.reference)*max(0.0,varnish.thickness)
  s.film_weight=saturate(liquid.coverage)
  s.film_normal=liquid.normal
  s.film_rough=saturate(liquid.rough)
  s.film_depth=absorption(liquid.transmission,liquid.reference)*max(0.0,liquid.thickness)
  return s
}
// GGX width is roughness squared. Interpolate squared width to retain
// the broader slope population when averaging sub-pixel materials.
fn width(a:f32,b:f32,x:f32)->f32{
  return sqrt(sqrt(max(0.0,mix(a*a*a*a,b*b*b*b,x))))
}
fn direction(a:vec3,b:vec3,x:f32)->vec3{
  let v=mix(a,b,x)
  if dot(v,v)<0.0000001{return if x<0.5{a}else{b}}
  return normalize(v)
}
/// Antialiased mixture of two ordinary lit Surface values. Discrete
/// shading modes (particle, unlit) use the dominant lobe.
pub fn blend(a:Surface,b:Surface,coverage:f32)->Surface{
  if coverage<=0.0{return a}
  if coverage>=1.0{return b}
  let x=coverage
  var s=a
  if x>=0.5{s=b}
  s.normal=direction(a.normal,b.normal,x)
  s.albedo=mix(a.albedo,b.albedo,x)
  s.rough=width(a.rough,b.rough,x)
  s.metal=mix(a.metal,b.metal,x)
  s.glow=mix(a.glow,b.glow,x)
  s.ao=mix(a.ao,b.ao,x)
  s.mirror=mix(a.mirror,b.mirror,x)
  s.clearcoat=mix(a.clearcoat,b.clearcoat,x)
  s.opacity=mix(a.opacity,b.opacity,x)
  s.ior=mix(a.ior,b.ior,x)
  s.coat_rough=width(a.coat_rough,b.coat_rough,x)
  s.sheen=mix(a.sheen,b.sheen,x)
  s.scatter=mix(a.scatter,b.scatter,x)
  s.height=mix(a.height,b.height,x)
  s.coat_normal=direction(a.coat_normal,b.coat_normal,x)
  s.coat_height=mix(a.coat_height,b.coat_height,x)
  s.film_weight=mix(a.film_weight,b.film_weight,x)
  s.film_rough=width(a.film_rough,b.film_rough,x)
  s.film_normal=direction(a.film_normal,b.film_normal,x)
  s.film_depth=mix(a.film_depth,b.film_depth,x)
  s.coat_depth=mix(a.coat_depth,b.coat_depth,x)
  s.scene_reflection=mix(a.scene_reflection,b.scene_reflection,x)
  s.anisotropy=mix(a.anisotropy,b.anisotropy,x)
  s.tangent=direction(a.tangent,b.tangent,x)
  s.grain=mix(a.grain,b.grain,x)
  s.phase=mix(a.phase,b.phase,x)
  return s
}
