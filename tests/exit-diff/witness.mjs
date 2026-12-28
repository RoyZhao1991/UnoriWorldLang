import {classify} from '../fold-flux-reference.mjs';
import {pixel} from './stats.mjs';
import {digest} from '../scatter-beam.mjs';

// Select extrema after comparing the complete images. The model operates in
// scene coordinates. Never compare an SDR value against linear radiance.
function examine(w,h,row,pose,x,y){
  const {phase,tick,i}=pose;
  const observed=pixel(w,h,row,x,y);
  const model=classify(x,y,w,phase);
  const {direct,unknown,shadow,front,side}=model;
  const paths=[...front,...side].map(({name,jacobian,rgb})=>({name,jacobian:jacobian??null,rgb}));
  const base={i,tick,phase,x,y,...observed,direct,unknown,shadow,paths};
  if(direct||unknown||!paths.length)return base;
  const range=[0,1,2].map(c=>[0,1].map(end=>[...front,...side].reduce((sum,p)=>sum+p.rgbRange[c][end],0)));
  if(range.some(([lo])=>lo<=0))return base;
  const error=rgb=>range.map((ends,c)=>Math.max(...ends.map(v=>Math.abs(rgb[c]/v-1))));
  return {...base,range,beforeRelative:error(observed.before),afterRelative:error(observed.after)};
}

export function witness(w,h,rows,data){
  const points=[];
  for(const [j,pose] of rows.entries()){
    const found=new Map();
    for(const field of ['hdr','rgba'])for(const direction of ['maxRise','maxDrop']){
      const point=pose[field][direction];
      if(!point)continue;
      const {x,y}=point;
      const key=y*w+x;
      if(!found.has(key))found.set(key,{...examine(w,h,data.rows[j],pose,x,y),selected:[]});
      found.get(key).selected.push({field,direction,channel:point.channel,absolute:point.error});
    }
    points.push(...found.values());
  }
  return {w,h,diff:digest(JSON.stringify(data)),points};
}
