// Largest fixed-aspect rectangle among open rectangular exclusions.
// Ties favor the closest center, then the leftmost and topmost origin.
export function fitInk(bounds,obstacles,ratio){
  if(!Number.isFinite(ratio)||ratio<=0||!Array.isArray(obstacles))return null;
  function valid(r){
    if(!Array.isArray(r)||r.length!==4)return false;
    const [x,y,w,h]=r;
    return Number.isFinite(x)&&Number.isFinite(y)&&Number.isFinite(w)&&Number.isFinite(h)&&
      w>0&&h>0&&Number.isFinite(x+w)&&Number.isFinite(y+h)&&x+w>x&&y+h>y;
  }
  if(!valid(bounds))return null;
  const [x,y,width,height]=bounds,right=x+width,bottom=y+height;
  const starts=new Set([x]),ends=new Set([right]),blocks=[];
  for(const r of obstacles){
    if(!valid(r))return null;
    const [u,v,w,h]=r;
    const l=Math.max(x,u),t=Math.max(y,v),a=Math.min(right,u+w),b=Math.min(bottom,v+h);
    if(l>=a||t>=b)continue;
    blocks.push({l,t,r:a,b});
    if(a<right)starts.add(a);
    if(l>x)ends.add(l);
  }
  const lefts=[...starts].sort((a,b)=>a-b),rights=[...ends].sort((a,b)=>b-a);
  blocks.sort((a,b)=>a.t-b.t||a.b-b.b);
  let best=null,distance=Infinity;
  // A rounded subtraction can put an edge one ulp beyond the free interval.
  function span(a,b,limit){
    const size=Math.min(limit,b-a);
    return a+size>b?size-size*Number.EPSILON:size;
  }
  function place(a,b,size,target){
    const p=Math.max(a,Math.min(b-size,target));
    return p+size>b?Math.max(a,p-Number.EPSILON*Math.max(Math.abs(p),size)):p;
  }
  function gap(l,r,t,b,available){
    const rise=span(t,b,height);
    const h=Math.min(rise,available/ratio);
    const w=h===rise?Math.min(available,rise*ratio):available;
    if(!(w>0&&h>0)||best&&w<best[2])return;
    // Project the ideal centered origin onto this gap's feasible origins.
    const dx=(width-w)/2,dy=(height-h)/2;
    const u=place(l,r,w,x+dx),v=place(t,b,h,y+dy);
    // Use margins before subtracting the fractional box size, keeping
    // equal distances on opposite sides equal for the tie break.
    const d=Math.hypot(Math.max(0,l-x-dx,right-r-dx),Math.max(0,t-y-dy,bottom-b-dy));
    if(!best||w>best[2]||d<distance||d===distance&&(u<best[0]||u===best[0]&&v<best[1])){
      best=[u,v,w,h];distance=d;
    }
  }
  // Extend any feasible box horizontally to the first blockers on each
  // side. Its two stops occur in these lists and its y-range is contained
  // in a gap of the merged vertical intervals. Sort once for all slabs.
  for(const l of lefts)for(const r of rights){
    if(r<=l||best&&r-l<best[2])break;
    const available=span(l,r,width);
    let top=y;
    for(const a of blocks){
      if(a.r<=l||a.l>=r||a.b<=top)continue;
      if(a.t>top)gap(l,r,top,a.t,available);
      top=a.b;
      if(top>=bottom)break;
    }
    if(top<bottom)gap(l,r,top,bottom,available);
  }
  return best;
}
