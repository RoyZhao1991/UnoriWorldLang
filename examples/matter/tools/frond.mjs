// Bake one porous fibre cluster in a diamond chart. R=coverage,
// G=relative lightness, B=woody rib. Premultiplied data for filtering.
import {deflateSync,crc32} from 'node:zlib';
import {writeFileSync} from 'node:fs';
export function bake(path) {
 const N=512,w=3*N+1,buf=Buffer.alloc(w*N);
 let seed=3094;
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 const clamp=(x)=>Math.max(0,Math.min(1,x));
 function line(x,y,u,v,r,g,b){
  const dx=u-x,dy=v-y,den=Math.max(0.00001,dx*dx+dy*dy);
  for(let j=Math.max(0,Math.floor(Math.min(y,v)-r-1));j<=Math.min(N-1,Math.max(y,v)+r+1);j++)
  for(let i=Math.max(0,Math.floor(Math.min(x,u)-r-1));i<=Math.min(N-1,Math.max(x,u)+r+1);i++){
    const t=clamp(((i-x)*dx+(j-y)*dy)/den);
    const a=clamp(0.6+r*(1-0.65*t)-Math.hypot(i-x-dx*t,j-y-dy*t));
    const k=j*w+1+i*3;
    if(a>0) for(let c=0;c<3;c++)buf[k+c]=Math.round(buf[k+c]*(1-a)+a*255*[1,g*(0.8+0.2*t),b][c]);
  }
 }
 function spray(x,y,u,v,r){
  const angle=Math.atan2(v-y,u-x),count=Math.ceil(Math.hypot(u-x,v-y)/2.1);
  line(x,y,u,v,r,0.35,1);
  for(let i=0;i<count;i++){
    const t=(i+rand())/count;
    for(const side of [1,-1]){
      const a=angle+side*(0.32+0.88*rand())*(1.18-0.59*t);
      const l=(16+38*rand())*(1.12-0.44*t);
      const xx=x+(u-x)*t,yy=y+(v-y)*t;
      line(xx,yy,xx+Math.cos(a)*l,yy+Math.sin(a)*l,1.15+rand()*1.68,0.32+rand()*0.68,0.0);
    }
  }
 }
 line(0,256,495,256,8,0.31,1);
 for(let side of [-1,1])for(let i=0;i<11;i++){
   const x=12+i*40+rand()*14;
   const u=x+(0.13+rand()*0.18)*(512-x);
   const v=256+side*Math.min(u,512-u)*(0.52+0.39*rand());
   spray(x,256,u,v,4);
 }
 spray(3,256,486,256,6.3);
 const int=(n)=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b};
 const chunk=(tag,data)=>{const body=Buffer.concat([Buffer.from(tag),data]);return Buffer.concat([int(data.length),body,int(crc32(body))])};
 writeFileSync(path,Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',Buffer.concat([int(N),int(N),Buffer.from([8,2,0,0,0])])),chunk('IDAT',deflateSync(buf)),chunk('IEND',Buffer.alloc(0))]));
}
