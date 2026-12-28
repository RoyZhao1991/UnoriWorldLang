import {inkProfile as before} from './old.js';
import assert from 'node:assert/strict';
const {inkProfile:after}=await import('../../runtime/ink-profile.js');
let state=8088;const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
let total=0;
for(let t=0;t<(+process.argv[2]||1000);t++){
 const w=1+(random()*137|0),h=1+(random()*153|0),n=1+(random()*w*h*.6|0);
 const mask=new Uint8ClampedArray(4*w*h),p=new Float32Array(n*4)
 const sx=random()*w,sy=random()*h,r=Math.min(w,h)*.3
 for(let i=3;i<mask.length;i+=4){
   let x=(i>>2)%w,y=(i>>2)/w|0;
   let a=t%7===0?255:t%7===1?0:t%7===2?random()*256:t%7===3?Math.sin(x*.2)*Math.sin(y*.2)*255+128:t%7===4?((x+y)%2?255:0):t%7===5?random()>.995?128:127:255*(r-Math.hypot(sx-x,sy-y)+.5);
   mask[i]=a;
 }
 for(let i=0;i<p.length;i+=4){p[i]=random()*1.2-.1;p[i+1]=random()*1.2-.1;p[i+2]=random();p[i+3]=0}
 const a=before(mask,w,h,p),b=after(mask,w,h,p)
 for(let i=0;i<a.length;i++)if(!Object.is(a[i],b[i]))throw Error('case '+[t,w,h,n]+' diff '+i+' '+a[i]+' '+b[i]+' '+p.slice(i&~3,(i&~3)+4))
 total+=n;
}
console.log({matched:total});
