// Scalar constitutive coefficients in consistent units. Invalid geometric
// dimensions return zero, which is inadmissible for a passive network link.
/// Homogeneous flat layer or axial bar. For conduction use W/(m K), m², m.
/// For small axial strains use elastic modulus in Pa and the same geometry.
pub fn layer(coefficient:f32,area:f32,thickness:f32)->f32{
  if !(coefficient>0.0 && area>0.0 && thickness>0.0){return 0.0}
  return coefficient*area/thickness
}
/// Linear transfer at a boundary. E.g. film coefficient in W/(m² K) times area.
pub fn film(coefficient:f32,area:f32)->f32{
  if !(coefficient>0.0 && area>0.0){return 0.0}
  return coefficient*area
}
/// Segment weight in a paraxial (small-angle) optical path functional.
pub fn paraxial(index:f32,depth:f32)->f32{
  return layer(index,1.0,depth)
}
