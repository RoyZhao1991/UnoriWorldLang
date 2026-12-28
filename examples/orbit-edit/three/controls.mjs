export function controls(){
  let t=0,y=0,z=Math.fround(.48),l=1,r=1,live=true;
  let stiffness=.5,fifth=false;
  return function tick(k){
    if(k==='KeyR')r=-r;
    if(k==='Space')live=!live;
    if(k==='KeyT')z=Math.fround(Math.fround(1.42)-z);
    if(k==='KeyL')l=Math.fround(1.25-l);
    if(k==='ArrowLeft')y-=.25;
    if(k==='ArrowRight')y+=.25;
    if(k==='KeyM')fifth=!fifth;
    if(k==='ArrowUp')stiffness=Math.min(1,stiffness+.125);
    if(k==='ArrowDown')stiffness=Math.max(.125,stiffness-.125);
    if(k==='Digit0'){
      stiffness=.5;
      fifth=false;
    }
    if(live)t=Math.fround(t+r*Math.fround(1/60));
    return [t,y,z,l,+live,r,stiffness,+fifth];
  };
}
