import {inkProfile} from '../../runtime/ink-profile.js';
import {inkProfile as baseline} from './old.js';
import assert from 'node:assert/strict';
for(const [w,h] of [[887,887],[16384,19],[19,16384],[1024,1024]]) {
 const n=12288,mask=new Uint8ClampedArray(w*h*4),p=new Float32Array(n*4);
 for(let i=0;i<w*h;i++)mask[i*4+3]=((i%w+Math.floor(i/w))&1)?255:0;
 for(let j=0;j<n;j++){p[j*4]=(j*.75487766625)%1;p[j*4+1]=(j*.569840291)%1}
 const b0=process.memoryUsage().arrayBuffers;
 const now=inkProfile(mask,w,h,p),b1=process.memoryUsage().arrayBuffers;
 const old=baseline(mask,w,h,p);
 assert.deepEqual(Buffer.from(now.buffer),Buffer.from(old.buffer));
 const W=w+4,H=h+4,L=Math.max(W,H),bound=W*H*8+4*(W+H)+Math.ceil(W/4)*Math.ceil(H/4)+L*40;
 console.log({w,h,equal:true,bound,delta:b1-b0-p.byteLength});
}
