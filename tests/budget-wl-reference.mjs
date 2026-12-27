// The scene adds the old speed and then increments speed. This independent
// closed form can check arbitrary ticks without replaying earlier states.
export function reference(steps){
  const t=BigInt(steps);
  const position=[],speed=[];
  const totals={steps,total:0,weighted:0,velocity:0};
  for(let i=0;i<576;i++){
    const x=BigInt(i*7919+113),v=BigInt((i*101+37)%997),a=BigInt(1+i%13);
    position.push(Number((x+v*t+a*t*(t-1n)/2n)%65521n));
    speed.push(Number((v+a*t)%65521n));
    totals.total+=position[i];
    totals.weighted+=(i+1)*position[i];
    totals.velocity+=speed[i];
  }
  totals.weighted%=10000019;
  return {position,speed,totals};
}
