// Binary64 pinhole projection and ordinary triangle coverage. Use the actual
// subpixel offset measured on the device. No f32 raster rounding is assumed.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {folder} from './build.mjs';

export function reference(w,dir=folder){
  const {header,runs}=JSON.parse(readFileSync(join(dir,'samples-'+w+'.json')));
  const {result}=JSON.parse(readFileSync(join(dir,'interpolation-'+w+'.json')));
  const slots=runs.world.frames[0].native.slice(16,20);
  const index=slots.findIndex((row,i)=>row[4]!==runs.three.frames[0].native[i+16][4]);
  if(index<0)return null;
  const position=result.traces.center[index].slice(6,8);
  const [time,yaw,swing]=runs.world.frames[0].state.uniform;
  const C=Math.cos(yaw),S=Math.sin(yaw),h=w*9/16;
  const hit=[];
  for(let channel=0;channel<72;channel++){
    const band=.149*(channel-35.5);
    const pts=[];
    for(let i=0;i<=64;i++)for(let j=0;j<=16;j++){
      const y=5.4*i/64-2.7,angle=2.7*j/16-1.35;
      const signal=Math.sin(1.9*y+1.15*band-3*time)+.45*Math.cos(1.7*band-1.1*y+2.4*time);
      const z=swing*signal+.067*Math.cos(angle);
      const x=band+.067*Math.sin(angle),d=7-z*C+x*S;
      pts.push([w*.5+h*(x*C+z*S)/d-header.x,h*.5-h*y/d-header.y,.1/d]);
    }
    for(let i=0;i<64;i++)for(let j=0;j<16;j++){
      const k=i*17+j;
      for(const [part,a,b,c] of [[0,k,k+17,k+18],[1,k,k+18,k+1]]){
        const [u,v,z]=pts[a],V=pts[b],W=pts[c];
        if(Math.min(u,V[0],W[0])>1||Math.max(u,V[0],W[0])<0||
           Math.min(v,V[1],W[1])>1||Math.max(v,V[1],W[1])<0)continue;
        const p=V[0]-u,q=V[1]-v,r=W[0]-u,s=W[1]-v,area=p*s-r*q;
        if(area===0)continue;
        function project(x,y){
          const t=((x-u)*s-r*(y-v))/area,l=((y-v)*p-(x-u)*q)/area;
          return {depth:z*(1-t-l)+t*V[2]+l*W[2],weights:[1-t-l,t,l]};
        }
        const sample=project(...position),center=project(.5,.5);
        if(Math.min(...sample.weights)>=0)hit.push({channel,i,j,part,area:Math.abs(area)/2,sample,center});
      }
    }
  }
  return hit.sort((a,b)=>b.sample.depth-a.sample.depth)[0]??null;
}
