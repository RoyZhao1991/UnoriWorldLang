// No WorldLang or renderer imports. The reference solves dI/ds = j − kI
// numerically, from the wall back towards the camera, one spectral band
// at a time. The renderer instead evaluates an analytic optical column.
export const skies=[
  {metres:6,altitude:5,pitch:0,yaw:0,power:.45,density:.16},
  {metres:15,altitude:5,pitch:.035,yaw:.28,power:.45,density:.16},
  {metres:30,altitude:5,pitch:.035,yaw:.28,power:.45,density:.16},
  {metres:2400,altitude:80,pitch:.015,yaw:0,power:1.6,density:0},
  {metres:22000,altitude:1000,pitch:.035,yaw:0,power:.36,density:0},
  {metres:22000,altitude:1000,pitch:.035,yaw:0,power:.36,density:.055},
  {metres:56000,altitude:8500,pitch:.91,yaw:1.4,power:1.4,density:0},
  {metres:56000,altitude:8500,pitch:-.21,yaw:-.8,power:1.4,density:0}
];
const clamp=x=>Math.min(1,Math.max(0,x));
export function reference({metres,altitude,pitch,yaw,power,density},[x,y],steps=2048){
  const span=Math.hypot(x,y,1), ds=metres*span/steps;
  const mu=((x*Math.sin(yaw)+Math.cos(yaw))*Math.cos(pitch)+y*Math.sin(pitch))/span;
  const phase=g=>(1-g*g)/(1+g*g-2*g*mu)**1.5;
  const q=clamp((Math.sin(pitch)+.16)/.34), daylight=q*q*(3-2*q);
  const radiance=[.018,.036,.065],transmittance=[1,1,1];
  const scatter=[.26,.55,1],sun=[power,power*.82,power*.60];
  const k=scatter.map(r=>r+.15);
  const j=scatter.map((r,i)=>.022*k[i]+sun[i]*daylight*(.75*r*(1+mu*mu)+.15*phase(.78)));
  let opticalPath=0;
  function step(i,delta,extinction,emission){
    const a=delta*extinction/2;
    transmittance[i]*=(1-a)/(1+a);
    radiance[i]+=(emission-extinction*radiance[i])*delta/(1+a);
  }
  for(let n=steps;n>0;n--){
    const height=altitude+(n-.5)*(metres/steps)*y;
    const column=ds*Math.exp(-height/8000);
    opticalPath+=column;
    for(let i=0;i<3;i++)step(i,column*4e-5,k[i],j[i]);
  }
  // The renderer composites local media after the broad atmosphere.
  const cloud=span*density*Math.max(0,Math.min(20,metres)-10)/steps;
  if(cloud>0)for(let i=0;i<3;i++){
    const source=[.85,.92,1][i]*(.045+sun[i]*.175*phase(.45));
    for(let n=0;n<steps;n++)step(i,cloud,1,source);
  }
  return {opticalPath,transmittance,radiance};
}

// Clip individual stripes to the pixel interval. No periodic primitive,
// texture derivatives, or WorldLang code in the reference.
export function coverage(x,w,duty){
  let sum=0;
  const lo=x-w/2,hi=x+w/2;
  for(let i=Math.floor(lo);i<=Math.ceil(hi);i++)
    sum+=Math.max(0,Math.min(i+duty/2,hi)-Math.max(i-duty/2,lo));
  return sum/w;
}
export function encode(rgb){
  // Known display transform used only to compare captured 8-bit pixels.
  const dot=([a,b,c],v)=>a*v[0]+b*v[1]+c*v[2];
  const m=[[.59719,.35458,.04823],[.076,.90834,.01566],[.0284,.13383,.83777]];
  const n=[[1.60475,-.53108,-.07367],[-.10208,1.10813,-.00605],[-.00327,-.07276,1.07602]];
  const tone=m.map(row=>{
    const x=1.4*dot(row,rgb);
    return (x*x+.0245786*x-.000090537)/(.983729*x*x+.432951*x+.238081);
  });
  return n.map(row=>{
    const a=clamp(dot(row,tone));
    return 255*(a<.0031308?12.92*a:1.055*a**(1/2.4)-.055);
  });
}
