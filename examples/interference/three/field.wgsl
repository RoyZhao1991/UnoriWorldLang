// Equal-amplitude phase probes. The ideal plane ignores spreading loss.
// Input vector = tick within the period, quarter turns, wavelength (cm), separation (cm).
fn gallery(uv:vec2f,m:vec4f)->vec3f {
  let ndc=uv*vec2f(2.,-2.)+vec2f(-1.,1.);
  let d=normalize(uniforms.cameraZ.xyz+uniforms.cameraX.xyz*ndc.x+uniforms.cameraY.xyz*ndc.y);
  let p=d.xy*(-4./d.z);
  let dx=vec2f(m.w*.005,0.);
  let a=length(p+dx);
  let b=length(p-dx);
  let k=628.318530718/m.z;
  let t=m.x*.05235987756;
  let phi=m.y*1.57079632679;
  let amplitude=.5*(cos(t-k*a)+cos(t+phi-k*b));
  let energy=.5+.5*cos(k*(b-a)-phi);
  let color=mix(vec3f(1.86,.50,.12),vec3f(.08,1.36,1.17),smoothstep(-.1,.1,amplitude));
  let wave=color*(amplitude*amplitude)*(.38+.62*energy);
  let r=min(a,b);
  let point=1.-smoothstep(.018,.025,r);
  let ring=1.-smoothstep(.002,.008,abs(r-.058));
  let marker=vec3f(1.,.97,.79)*(9.*point+2.*ring+.00046/(r*r+.0001));
  let base=vec3f(.004,.009,.021)+vec3f(.013,.042,.066)*energy;
  return base+(wave+marker)*(1.-.74*smoothstep(1.1,1.96,abs(p.y)));
}
