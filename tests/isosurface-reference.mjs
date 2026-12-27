// Independent double-precision tests on solids of revolution. A horizontal
// slice is an interval in squared radius; integrate annular area numerically.
// No tetrahedra, mesh connectivity or renderer inputs enter this calculation.
export const ball=1.03125,major=.765625,tube=.3515625,pitch=.078125;
const c=major*major-tube*tube;
export function field([x,y,z],phase){
  const rho=Math.hypot(x,y);
  const d=(rho-major)**2+z*z-tube*tube;
  const other=(rho+major)**2+z*z-tube*tube;
  return (1-phase)*((rho*rho+z*z)/(ball*ball)-1)+phase*d*other/(c*c);
}
export function reference(phase){
  const slices=16384,dz=2.5/slices;
  const k=phase/(c*c),j=(1-phase)/(ball*ball);
  let area=0,inner=Infinity,outer=0;
  for(let i=0;i<slices;i++){
    const z=(i+.5)*dz-1.25;
    const b=j+2*k*(z*z-major*major-tube*tube);
    const a=field([0,0,z],phase),disc=b*b-4*k*a;
    if(disc<0)continue;
    const hi=k?(-b+Math.sqrt(disc))/(2*k):-a/b;
    const lo=k?Math.max(0,(-b-Math.sqrt(disc))/(2*k)):0;
    if(hi<=lo)continue;
    area+=hi-lo;
    inner=Math.min(inner,Math.sqrt(lo)/(3-z));
    outer=Math.max(outer,Math.sqrt(hi)/(3-z));
  }
  return {volume:Math.PI*area*dz,inner:phase<=.5?0:inner,outer};
}
