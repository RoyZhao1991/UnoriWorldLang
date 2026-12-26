// Estimate p(u,v) in a build-time Wasm instance. Keep only the function,
// its bounds and the resolutions, never the sampled vertex payload.
import { meshBounds, LODS } from './mesh.mjs';

export function planPatch(sample, noLod = false, spans = [1,1]) {
  const [su,sv] = spans;
  const steps = n => 2 ** Math.floor(Math.log2(128/n));
  const nx=su*steps(su), ny=sv*steps(sv), stride=(nx+1)*3;
  const p=new Float32Array(stride*(ny+1));
  let du=0, dv=0, cross=0, hasArea=false;
  function diff(k,a,b) {
    let squared=0;
    for (let j=k; j<k+3; j++) squared += ((p[j]-p[j-a])-(p[j-b]-p[j-a-b])) ** 2;
    return Math.sqrt(squared);
  }
  for (let y=0; y<=ny; y++) for (let x=0; x<=nx; x++) {
    const k=y*stride+x*3;
    p.set(sample(x/nx,y/ny),k);
    if (!Number.isFinite(p[k]+p[k+1]+p[k+2])) throw Error('non-finite surface position');
    // One-sided domains. No second difference crosses a declared fold.
    if (x>1 && (x-1)%(nx/su)) du=Math.max(du,diff(k,3,3));
    if (y>1 && (y-1)%(ny/sv)) dv=Math.max(dv,diff(k,stride,stride));
    if (x && y) {
      cross=Math.max(cross,diff(k,3,stride));
      if (!hasArea) {
        const a=k-3,b=k-stride;
        const x1=p[k]-p[a], y1=p[k+1]-p[a+1], z1=p[k+2]-p[a+2];
        const x2=p[k]-p[b], y2=p[k+1]-p[b+1], z2=p[k+2]-p[b+2];
        hasArea=x1*y2!==x2*y1 || z1*y2!==z2*y1 || x1*z2!==x2*z1;
      }
    }
  }
  const {sphere:bounds,half}=meshBounds(p), radius=bounds[3];
  if (!hasArea || !(radius>0 && Number.isFinite(radius))) throw Error('empty or invalid surface');
  // Independent probes catch undersampling such as a wave that aliases to
  // a plane on a power-of-two lattice. Estimates are not formal bounds.
  const noise=radius*3e-6;
  let residual=0;
  for(let i=0;i<257;i++) {
    const u=(i+0.5)/257, v=((i+1)*0.61803398875)%1;
    const x=u*nx, y=v*ny, a=x%1, b=y%1;
    const k=Math.floor(y)*stride+Math.floor(x)*3, point=sample(u,v);
    let r=0;
    for(let j=0;j<3;j++) {
      const z=k+j;
      r+=(point[j] - ((1-b)*((1-a)*p[z]+a*p[z+3])+b*((1-a)*p[z+stride]+a*p[z+stride+3])))**2;
    }
    residual=Math.max(residual,Math.sqrt(r));
  }
  if (!Number.isFinite(residual) || residual>Math.max(noise*4,(du+dv)*0.6)) {
    throw Error('surface varies too quickly for the sample grid; split it or declare spans');
  }
  du=(du<noise?0:du)*nx*nx;
  dv=(dv<noise?0:dv)*ny*ny;
  cross=(cross<noise?0:cross)*nx*ny;
  // The selector now reserves the leading edge of the morph band.
  // Report the interpolation estimate once, without a second 25% pad.
  // Allow for finite sampling of curvature between lattice points.
  const err=(u,v)=>1.02*(du/(8*u*u)+dv/(8*v*v)+cross/(4*u*v));
  const grids=[];
  for (let l=0;l<(noLod?1:LODS);l++) {
    const U=Math.max(su,nx>>l), V=Math.max(sv,ny>>l);
    const tolerance=Math.max(radius*1.632/(128>>l)**2,err(U,V)*1.125);
    // Search the monotone error frontier at bake time. Each span has a
    // whole number of cells. Curved axes keep the original 1-D resolution
    // when the other axis is straight. No search during rendering.
    let u=U,v=V;
    if (!du && !dv && !cross) { u=su; v=sv; }
    else if (cross || (du && dv)) {
      let y=V;
      for (let x=su;x<=U;x+=su) {
        if (err(x,y)>tolerance) continue;
        while (y>sv && err(x,y-sv)<=tolerance) y-=sv;
        if (x*y<u*v || (x*y===u*v && err(x,y)<err(u,v))) {u=x; v=y;}
      }
    } else {
      u=su; v=sv;
      while (err(u,v)>tolerance) { if (du) u*=2; else v*=2; }
    }
    if (!grids.length || u*v < grids.at(-1).u*grids.at(-1).v) grids.push({u,v,err:err(u,v)});
  }
  // A coarser axis never has more cells than its source, including
  // highly anisotropic patches where two equal-cost grids can tie.
  for(let i=grids.length-1;i>0;i--){
    const fine=grids[i-1],coarse=grids[i];
    fine.u=Math.max(fine.u,coarse.u);
    fine.v=Math.max(fine.v,coarse.v);
    fine.err=err(fine.u,fine.v);
  }
  const margin=Math.max(err(nx,ny),residual,radius*1e-5);
  bounds[3]+=margin;
  return {bounds,half:half.map(x=>x+margin),grids,spans};
}
