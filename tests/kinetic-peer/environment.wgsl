// The same two strip luminaires are visible to the eye and to the metal.
fn studio(direction:vec3f)->vec3f{
  let base=mix(vec3f(.024,.035,.070),vec3f(.20,.32,.44),smoothstep(-.45,.57,direction.y));
  let cool=smoothstep(.94,.995,cos(8.5*direction.x-2.7*direction.z));
  let amber=smoothstep(.89,.99,cos(13.*direction.y+1.1*direction.x));
  return base+vec3f(4.2,5.8,7.4)*cool*smoothstep(.17,.56,direction.y)
             +vec3f(3.4,1.3,.32)*amber*smoothstep(-.12,.62,direction.z);
}
fn floorTile(d:vec3f)->vec3f{
  let uv=vec2f(0.,7.)+d.xz*(-1.24/min(-.001,d.y));
  let radius=length(uv*vec2f(.48,1.));
  let rings=smoothstep(.968,.996,cos(51.*radius));
  let weight=1./(1.+.17*radius*radius);
  return vec3f(.006,.013,.024)+vec3f(.05,.095,.15)*weight+vec3f(.9,.56,.16)*rings*weight*.08;
}
