// Sampled at the same UV nodes as grid_sample. Distances are in run heights.
// Grid storage is immutable across transitions. Rebuild derivatives on upload
// so the cache only retains one scalar per field sample.
export function writeInkField(dst,grid,side,aspect){
  if(!grid||side<2||grid.length!==side*side||dst.length!==grid.length*4||!(aspect>0))
    throw RangeError('invalid ink field');
  const ix=(side-1)/aspect,iy=side-1;
  for(let j=0,p=0;j<side;j++){
    const top=j?side:0,bottom=j<side-1?side:0;
    const dy=iy*(top&&bottom ? .5 : 1);
    pixel(p,p,p+1,1,top,bottom,dy);
    p++;
    const end=p+side-2;
    for(;p<end;p++)pixel(p,p-1,p+1,.5,top,bottom,dy);
    pixel(p,p-1,p,1,top,bottom,dy);
    p++;
  }
  function pixel(p,left,right,scale,top,bottom,dy){
    const gx=(grid[left]-grid[right])*ix*scale;
    const gy=(grid[p-top]-grid[p+bottom])*dy;
    const gain=1/Math.max(1,Math.sqrt(gx*gx+gy*gy));
    dst[4*p]=gx*gain;
    dst[4*p+1]=gy*gain;
    dst[4*p+2]=grid[p];
    dst[4*p+3]=Math.max(0,Math.min(1,.5+grid[p]*iy));
  }
}
