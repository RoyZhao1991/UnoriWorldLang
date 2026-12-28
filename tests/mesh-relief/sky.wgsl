fn backdrop(uv:vec2f,x:vec4f,y:vec4f,z:vec4f)->vec4f {
  let screen=uv*vec2f(2.,-2.)+vec2f(-1.,1.);
  let d=normalize(z.xyz+x.xyz*screen.x+y.xyz*screen.y);
  return vec4f(vec3f(.009,.014,.035)+vec3f(.03,.08,.14)*smoothstep(-.58,.7,d.y),1.);
}
