import {build} from './expand.mjs';
import {writeInkField} from '../../../runtime/ink-field.js';
import {inkProfile} from '../../../runtime/ink-profile.js';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const seed=0x72a43d9b;
let r=seed|0;
const rand=()=>{r^=r<<13;r^=r>>>17;r^=r<<5;return (r>>>0)/4294967296;};
const kernels=['full','branch'].map(magnitude=>build(2048,{magnitude}));
const hash=createHash('sha256');
let pixels=0,tests=0;
function oracle(grid,side,ratio){
  const n=side*side,buf=new Float32Array(4*n);
  assert.equal(grid.length,n);
  const before=grid.slice();
  writeInkField(buf,grid,side,ratio);
  hash.update(buf);
  const offset=4*Math.floor(rand()*8192);
  for(const {run,buffer}of kernels){
    const dst=new Float32Array(buffer.buffer,offset,n*4);
    const end=offset+dst.byteLength;
    const lower=buffer.subarray(0,offset),upper=buffer.subarray(end,Math.min(end+32768,buffer.length));
    lower.fill(0xab);upper.fill(0x73);
    dst.fill(-42);
    run(dst,grid,side,ratio);
    const a=Buffer.from(dst.buffer,dst.byteOffset,dst.byteLength);
    const b=Buffer.from(buf.buffer);
    if(!a.equals(b)){
      const i=a.findIndex((c,i)=>b[i]!==c)>>>2;
      throw Error(JSON.stringify({side,ratio,index:i,source:grid[i>>2],js:buf[i],wasm:dst[i]}));
    }
    assert.ok(lower.every(x=>x===0xab)&&upper.every(x=>x===0x73));
    assert.ok(Buffer.from(grid.buffer).equals(Buffer.from(before.buffer)));
  }
  tests++;
  pixels+=n;
}
const palette=[0,-0,1,-1,.25,-.25,2**-149,-(2**-149),Math.fround(3.4028234e38),-Math.fround(3.4028234e38)];
for(let side=2;side<=23;side++)for(const ratio of [1,.7,3.14159,1/2048,2048,1e-99,1e99]){
  for(const value of palette)oracle(new Float32Array(side*side).fill(value),side,ratio);
}
for(let i=0;i<850;i++){
  const side=2+Math.floor(96*rand()),m=side*side;
  const ratio=2**(rand()*20-10);
  const grid=Float32Array.from({length:m},(_,p)=>i%3===0?(rand()-.5)*2:
    i%3===1?palette[Math.floor(palette.length*rand())]:Math.sin(p/side+ratio));
  oracle(grid,side,ratio);
}
function raster(w,h,side){
  const mask=new Uint8ClampedArray(4*w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const dx=(x+.5)/w-.5,dy=(y+.5)/h-.5;
    const signed=.18-Math.abs(Math.sqrt(dx*dx+dy*dy)-.3);
    mask[(w*y+x)*4+3]=255*(.5+signed*Math.min(w,h));
  }
  const grid=new Float32Array(side*side);
  inkProfile(mask,w,h,new Float32Array([.5,.5,1,0]),grid);
  assert.ok(grid.some(x=>x<0)&&grid.some(x=>x>0));
  return grid;
}
for(const side of [97,127,256,257,383,511,512,767,768,769,1023,1024,1536,2047,2048]){
  oracle(raster(405,257,side),side,405/257);
}
console.log(JSON.stringify({node:process.version,seed,tests,pixels,bytes:kernels.map(x=>x.bytes.length),digest:hash.digest('hex')}));
