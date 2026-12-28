// Resolve the child radiance before weighting it. Keep the same order
// for a function call and a suspended continuation at depth one.
export const reflectionWeight='scale*(m.reflectance*Q.light.y)';

// Bounded depth-first traversal. A pending item always starts immediately
// inside a glass pane. It never needs the outgoing hit interval of its
// parent. Each push consumes one reflection segment, giving a static bound
// on local storage even when many siblings are allowed across a pixel.
export function branchSteps(limit,bounces,gradients,sky,cloud,single=false){
  const capacity=Math.min(limit,bounces-1);
  // The general reference for a proven single fork uses the same
  // parent-child rounding order as the stack-free implementation.
  const fields=`
struct RayContinuation {
  position:vec3f, stop:f32,
  direction:vec3f, segment:u32,
  incident:vec3f, previous:u32,
  loss:vec3f, sheets:u32,
  scale:vec3f, fallback:vec3f,${cloud?' lens:CloudLens,':''}
  ${gradients?`exitNormal:vec3f, travel:f32,
  incomingX:vec3f, incomingY:vec3f, spreadX:vec3f, spreadY:vec3f,
  shiftX:vec3f, shiftY:vec3f,`:''}
}
`;
  const begin=`
  var suspended:array<RayContinuation,${capacity}>;
  var pending=0u;${single?`
  var parentSum=vec3f(0.);
  var childWeight=vec3f(0.);`:''}
  var remaining=${limit}u;
  // Each completed leaf returns to exactly one transmitted continuation,
  // except the last. The inner loop follows the nearest reflection first.
  for(var leaf=0u;leaf<=${limit}u;leaf++){
  if(any(scale>vec3f(0.))){`;
  const prepare=`
      let reflectWeight=${reflectionWeight};${cloud?'let incidentLens=lens;':''}
      ${gradients?'let entryX=rayShiftX;let entryY=rayShiftY;':''}${gradients&&single?'let childTravel=rayTravel+(h.w+.0002);':''}`;
  const launch=`
      if(remaining>0u&&segment<${bounces}u&&any(reflectWeight>vec3f(0.))){
        suspended[pending]=RayContinuation(p,exitAt,d,segment,outside,previous,loss,sheets,scale,fallback${cloud?',lens':''}${gradients?`,
          exitNormal,rayTravel,oldX,oldY,raySpreadX,raySpreadY,rayShiftX,rayShiftY`:''});
        pending++;
        remaining--;
        segment++;
        ${cloud?'lens=cloudFold(incidentLens,m.n,incidentLens.depth+dot(incidentLens.z,outside)*(h.w+.0002));':''}d=reflect(outside,m.n);
        p=x+d*.0002;
        ${single?`parentSum=sum;
        childWeight=reflectWeight;
        sum=vec3f(0.);
        scale=vec3f(1.);`:'scale=reflectWeight;'}
        fallback=vec3f(0.);
        sheets=0u;
        exitAt=0.;loss=vec3f(0.);
        ${gradients?`${single?'rayTravel=childTravel;':'rayTravel+=.0002;'}
        raySpreadX=reflect(oldX,m.n);raySpreadY=reflect(oldY,m.n);
        rayShiftX=reflect(entryX,m.n);rayShiftY=reflect(entryY,m.n);`:''}
      }
      if(!any(scale>vec3f(0.))){break;}`;
  const finish=`
    ${single?`if(pending>0u){
      sum=parentSum+childWeight*(sum+scale*fallback);
    }else{sum+=scale*fallback;}`:'sum+=scale*fallback;'}
  }
  if(pending==0u){break;}
  pending--;
  let resume=suspended[pending];
  p=resume.position;d=resume.direction;
  previous=resume.previous;segment=resume.segment;sheets=resume.sheets;
  outside=resume.incident;loss=resume.loss;exitAt=resume.stop;
  scale=resume.scale;fallback=resume.fallback;${cloud?'lens=resume.lens;':''}
  after=.0001;travelled=0.;
  ${sky?'throughGlass=true;':''}
  ${gradients?`exitNormal=resume.exitNormal;rayTravel=resume.travel;
  oldX=resume.incomingX;oldY=resume.incomingY;
  raySpreadX=resume.spreadX;raySpreadY=resume.spreadY;
  rayShiftX=resume.shiftX;rayShiftY=resume.shiftY;`:''}
  }
  return vec4f(sum,1.0);`;
  return {fields,begin,prepare,launch,finish};
}
