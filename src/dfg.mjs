// GGX single-scattering directional albedo and Schlick bias for a white
// environment. Sample the visible normals via spherical caps. The Smith
// visibility correlates masking and shadowing just as in the direct BRDF.
// A squared cosine axis concentrates samples near grazing. Store sqrt(bias) for
// dark dielectrics. The compiler shares the result across all programs.
let memo;
export function dfg(){
  if(memo)return memo;
  const side=32, count=1024, table=new Uint8Array(side*side*2);
  const azimuth=Float64Array.from({length:count},(_,i)=>Math.cos(2.399963229728653*i));
  for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    const rough=0.06+0.94*y/(side-1), a=rough*rough;
    const v=Math.max(0.0001,(x/(side-1))**2), s=Math.sqrt(1-v*v);
    const q=Math.sqrt(v*v+a*a*s*s), vx=s*a/q, vz=v/q;
    let sum=0,bias=0;
    for(let i=0;i<count;i++){
      const z=1-(1+vz)*(i+0.5)/count, d=1-z*z;
      const dx=Math.sqrt(d)*azimuth[i], hx=(vx+dx)*a, hz=vz+z;
      const invH=1/Math.sqrt(hx*hx+(d-dx*dx)*a*a+hz*hz);
      const vh=(s*hx+v*hz)*invH, l=2*vh*hz*invH-v;
      if(l<=0)continue;
      const weight=l*(v+q)/(l*q+v*Math.sqrt(l*l*(1-a*a)+a*a));
      const f=1-vh, f2=f*f;
      sum+=weight;
      bias+=weight*f2*f2*f;
    }
    const index=2*(x+y*side);
    table[index]=Math.round(255*sum/count);
    table[index+1]=Math.round(255*Math.sqrt(bias/count));
  }
  return memo=table;
}
