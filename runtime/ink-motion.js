// Geometry interpolation is a view operation. Only simulation time advances
// a transition. A second view, readback or render pass at the same instant
// must see the identical array. Restores invalidate all prior assignments.
export function inkMotion(points,seconds,progress){
  let from,to,text,start=0,last=-Infinity,current=0,transitions=0;
  function set(t){current=t;progress(t);}
  function reset(){
    from=to=text=undefined;last=-Infinity;set(0);
  }
  function advance(now){
    if(!to||last===now)return;
    last=now;
    const t=Math.max(0,Math.min(1,(now-start)/seconds));
    if(t>=1){
      points.set(to);from=to=undefined;set(1);
      return;
    }
    const u=t*t*(3-2*t);
    for(let i=0;i<points.length;i+=4){
      for(let j=i;j<i+3;j++)points[j]=from[j]+(to[j]-from[j])*u;
      // Ordinals name the new graphemes. They must never be interpolated.
      points[i+3]=to[i+3];
    }
    set(t);
  }
  function retarget(ink,now,afterText,aspect){
    if(ink.status!==1||text===undefined){
      reset();points.set(ink.points);
      if(ink.status===1){text=afterText;set(1);}
      return;
    }
    advance(now);
    const map=matchInk(points,ink.points,{beforeText:text,afterText,aspect});
    text=afterText;start=now;last=now;
    if(!from){from=new Float32Array(points.length);to=new Float32Array(points.length);}
    from.set(points);
    let moved=false;
    for(let i=0;i<map.length;i++){
      const j=4*i,k=4*map[i];
      for(let c=0;c<4;c++)to[j+c]=ink.points[k+c];
      points[j+3]=to[j+3];
      if(from[j]!==to[j]||from[j+1]!==to[j+1]||from[j+2]!==to[j+2])moved=true;
    }
    if(moved){transitions++;set(0);}
    else{from=to=undefined;set(1);}
  }
  return {advance,retarget,reset,info:()=>({progress:current,transitions})};
}
