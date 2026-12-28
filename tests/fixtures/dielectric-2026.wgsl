// Unpolarized reflectance at the microfacet. Both sides have the same
// index at eta=1, including at grazing incidence.
fn dielectric(c:f32,eta:f32)->f32 {
  let ct=sqrt(max(0.0,1.0-eta*eta*(1.0-c*c)));
  let a=vec2f(c,eta*c);let b=vec2f(eta*ct,ct);
  let r=(a-b)/max(a+b,vec2f(1e-6));
  return 0.5*dot(r,r);
}
