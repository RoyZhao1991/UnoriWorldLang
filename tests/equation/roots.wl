// Both backends exercise the generated enumerator for the same equation.
// Each record carries the sorted roots and the exact tag 4*status+count.
program "Real roots / polynomial" {tick_rate:60hz}
input coefficients:vec4=vec4(-6.0,11.0,-6.0,1.0)
output result:vec4=vec4(0.0)
storage requests:[vec4;6336]
storage records:[vec4;6336]

@equation fn poly(x:f32,c:vec4)->f32{
  return ((c.w*x+c.z)*x+c.y)*x+c.x
}
fn enumerate(c:vec4)->vec4{
  let roots=poly_roots(c)
  return vec4(roots.points,f32(4*roots.status+roots.count))
}
on tick(_dt){result=enumerate(coefficients)}
compute enumerateAll(i) tick -> records{return enumerate(requests[i])}
on view(_a){camera{eye:vec3(0.0,0.0,3.0),look:vec3(0.0)}}
