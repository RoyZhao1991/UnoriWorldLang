// Pure numerical reference, independent of the render implementation.
// Integrate the time or aperture domain densely in double precision.
export function shutterSupport(displacement,exposure,halfWidth=20){
  const n=4096;
  let support=0,aboveTwoPercent=0,total=0,centroid=0;
  for(let j=-60;j<60;j++){
    const x=j+.5;
    let weight=0;
    for(let k=0;k<n;k++){
      const shift=((k+.5)/n-.5)*exposure*displacement;
      const left=Math.max(j,shift-halfWidth);
      const right=Math.min(j+1,shift+halfWidth);
      weight+=Math.max(0,right-left)/n;
    }
    if(weight>0)support++;
    if(weight>.02)aboveTwoPercent++;
    total+=weight;centroid+=weight*x;
  }
  return {support,aboveTwoPercent,total,centroid:centroid/total};
}

export function apertureReference(radius,pointRadius=2.5){
  // The hexagon's corners lie at 0, 60, ... degrees. Test the six
  // half-spaces directly; no polar sampling or renderer offsets are used.
  if(!radius)return {rms:pointRadius/Math.SQRT2,area:0,outer:pointRadius};
  const r=Math.abs(radius),side=Math.sqrt(3),step=r/160;
  let count=0,sum=0,edge=0;
  for(let j=-160;j<160;j++)for(let i=-160;i<160;i++){
    const x=(i+.5)*step,y=(j+.5)*step;
    if(Math.abs(y)>side*r/2||Math.abs(x)+Math.abs(y)/side>r)continue;
    const d2=x*x+y*y;
    count++;sum+=d2;edge=Math.max(edge,d2);
  }
  // The second moments of a centered circular source and the aperture add.
  return {rms:Math.sqrt(sum/count+pointRadius**2/2),area:count*step*step,outer:Math.sqrt(edge)+pointRadius};
}

// Achromatic Hill ACES fit followed by the standard sRGB transfer curve.
export function neutralCode(linear,exposure){
  const a=linear*2**exposure*1.4;
  const fit=(a*a+.0245786*a-.000090537)/(.983729*a*a+.432951*a+.238081);
  const x=Math.min(1,Math.max(0,fit));
  return Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));
}
