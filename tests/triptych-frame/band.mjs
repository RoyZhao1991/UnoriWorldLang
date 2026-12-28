// Select samples from the independent optical model alone. The browser
// receives only addresses, after the renderer and frame program are built.
import {atlas} from '../projection/cert/atlas.mjs';
import {cobalt} from '../projection/cert/optics.mjs';
import {W,pitch} from '../branches/fold-lines.mjs';
import {digest} from '../scatter-beam.mjs';
import assert from 'node:assert/strict';

export function band(w,t,phase){
  const h=w*9/16,step=pitch*W/w;
  const first=Math.ceil(h/2-.5-.66/step),last=Math.floor(h/2-.5-.4/step);
  const {mask,stats}=atlas(cobalt(phase)).raster(w,h,first,last,step,true);
  assert.equal(stats.uncertain,0);
  const ids=[];
  for(let i=0;i<mask.length;i++)if(mask[i]>1||i%257===0)ids.push(first*w+i);
  const info={t,phase,first,last,histogram:stats.histogram,mask:digest(mask),count:ids.length};
  return {info,ids,mask};
}
