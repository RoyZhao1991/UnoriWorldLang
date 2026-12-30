// The original gallery constructs its primary eye and ray from control.y.
// Move that eye on its 6.15 unit orbit and keep the existing camera basis,
// keyboard offsets, equations, lamp, three bounces and all 13 spheres.
export function dynamic(source){
  const tick='on tick(dt){\n';
  if(source.split(tick).length!==2 ||
      !source.includes('var origin=eye*6.15+up*2.56') ||
      !source.includes('},yawAngle,swing,lamp)'))throw Error('Review orbit camera contract');
  return source.replace(tick,tick+'  yawAngle+=0.375*dt\n');
}
