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
    for(let i=0;i<side;i++,p++){
      const gx=(grid[i?p-1:p]-grid[i<side-1?p+1:p])*ix*(i&&i<side-1 ? .5 : 1);
      const gy=(grid[p-top]-grid[p+bottom])*dy;
      const gain=1/Math.max(1,Math.sqrt(gx*gx+gy*gy));
      dst[4*p]=gx*gain;
      dst[4*p+1]=gy*gain;
      dst[4*p+2]=grid[p];
      dst[4*p+3]=Math.max(0,Math.min(1,.5+grid[p]*iy));
    }
  }
}
