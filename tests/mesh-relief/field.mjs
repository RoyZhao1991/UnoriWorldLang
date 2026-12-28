// Emit the same analytical map for two arithmetic contracts. The archived
// prototype pinned four multiply-adds to fma while the .wl source wrote
// ordinary multiplication and addition. Preserve it for exact replay.
export function field(arithmetic='source'){
  if(!['explicit','source'].includes(arithmetic))throw Error('Unknown arithmetic');
  const add=(a,b,c)=>arithmetic==='explicit'?`fma(${a},${b},${c})`:`(${a}*${b}+(${c}))`;
  return `// Independent analytic parameterization for the two peer engines.
// Stages return homogeneous clip coordinates, world point and custom varyings.
struct Bar {point:vec3f,normal:vec3f};
fn profile(uv:vec2f,index:f32,control:vec4f)->Bar{
  let offset=(index-35.5)*.149;
  let y=${add('5.4','uv.x','-2.7')};
  let angle=${add('uv.y','2.7','-1.35')};
  let carrier=y*1.9+offset*1.15-3.*control.x;
  let pulse=offset*1.7-y*1.1+control.x*2.4;
  let signal=control.z*(sin(carrier)+.45*cos(pulse));
  let px=${add('.067','sin(angle)','offset')};
  let pz=${add('.067','cos(angle)','signal')};
  let grad=control.z*(1.9*cos(carrier)+.495*sin(pulse));
  let n=vec3f(sin(angle),-cos(angle)*grad,cos(angle));
  let c=cos(control.y);
  let s=sin(control.y);
  let pt=vec3f(px*c+pz*s,y,pz*c-px*s);
  let normal=vec3f(n.x*c+n.z*s,n.y,n.z*c-n.x*s);
  return Bar(pt,normal);
}
fn projectStrip(point:vec3f,x:vec4f,y:vec4f,z:vec4f,w:vec4f)->vec4f{
  let p=vec4f(point,1.);
  return vec4f(dot(x,p),dot(y,p),dot(z,p),dot(w,p));
}
`;
}
