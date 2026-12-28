export function controls(){
  let t=0,y=0,z=Math.fround(.48),l=1,r=1,live=true;
  return function tick(k){
    if(k==='KeyR')r=-r;
    if(k==='Space')live=!live;
    if(k==='KeyT')z=Math.fround(Math.fround(1.42)-z);
    if(k==='KeyL')l=Math.fround(1.25-l);
    if(k==='ArrowLeft')y-=.25;
    if(k==='ArrowRight')y+=.25;
    if(live)t=Math.fround(t+r*Math.fround(1/60));
    return [t,y,z,l,+live,r];
  };
}
