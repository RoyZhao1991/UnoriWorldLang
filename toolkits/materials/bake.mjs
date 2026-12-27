// Optional author-time rasterizer. Feed measured maps or a periodic material
// function. No pixels, file IO or JavaScript callbacks enter the frame loop.
import {writeFileSync} from 'node:fs';
import {crc32,deflateSync} from 'node:zlib';
import {png} from '../../src/image.mjs';

const byte=v=>Math.max(0,Math.min(255,Math.round(v)));
const toLinear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
const toSRGB=v=>v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055;
function chunk(name,v){
  const b=Buffer.alloc(12+v.length);
  b.writeUInt32BE(v.length);b.write(name,4);b.set(v,8);
  b.writeUInt32BE(crc32(b.subarray(4,-4)),8+v.length);
  return b;
}
function rgb(width,height,pixels){
  const h=Buffer.alloc(13);
  h.writeUInt32BE(width);h.writeUInt32BE(height,4);h[8]=8;h[9]=2;
  const stride=width*3,rows=Buffer.alloc((stride+1)*height);
  for(let y=0,o=0;y<height;y++){
    rows[o++]=1; // PNG Sub
    for(let i=y*stride;i<(y+1)*stride;i++)rows[o++]=pixels[i]-(i%stride<3?0:pixels[i-3]);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',h),
    chunk('IDAT',deflateSync(rows,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}

// Positive tangent Y follows increasing V. The callback returns linear RGB,
// unit tangent XYZ, ambient occlusion, perceptual roughness and metalness.
export function bake(prefix,width,height,sample,grid=1){
  if(![width,height,grid].every(i=>Number.isSafeInteger(i)&&i>0))throw Error('invalid raster size');
  const [base,normal,orm]=Array.from({length:3},()=>Buffer.alloc(3*width*height));
  const acc=new Float64Array(9),weight=1/(grid*grid);
  for(let y=0,k=0;y<height;y++)for(let x=0;x<width;x++,k+=3){
    acc.fill(0);
    for(let b=0;b<grid;b++)for(let a=0;a<grid;a++){
      const v=sample((x+(a+.5)/grid)/width,(y+(b+.5)/grid)/height);
      for(let i=0;i<9;i++)acc[i]+=(i===7?v[i]**4:v[i])*weight;
    }
    const len=Math.hypot(acc[3],acc[4],acc[5]);
    if(!Number.isFinite(acc.reduce((a,b)=>a+b))||len<1e-9||acc[5]<0)throw Error('invalid material at '+x+','+y);
    for(let j=0;j<3;j++){
      base[k+j]=byte(255*toSRGB(acc[j]));
      normal[k+j]=byte(128+127*acc[3+j]/len);
    }
    orm[k]=byte(255*acc[6]);
    // Approximate unresolved normal variation as additional microfacet variance.
    orm[k+1]=byte(255*(acc[7]+Math.max(0,1-len))**.25);
    orm[k+2]=byte(255*acc[8]);
  }
  for(const [suffix,data] of Object.entries({base,normal,orm}))
    writeFileSync(prefix+'-'+suffix+'.png',rgb(width,height,data));
}

// Explicit offline reduction of a registered, opaque, sRGB / GL or DX / ORM set.
// The scene compiler itself never resizes artist-supplied textures.
export function reduce(prefix,inputs,factor,convention){
  if(!['gl','dx'].includes(convention)||!Number.isSafeInteger(factor)||factor<1)throw Error('check normal convention and reduction factor');
  const maps=inputs.map(png);
  const {width:w,height:h}=maps[0];
  if(maps.length!==3||maps.some(m=>m.width!==w||m.height!==h)||w%factor||h%factor)
    throw Error('use registered maps with dimensions divisible by the reduction factor');
  const [base,n,orm]=maps.map(m=>m.rgba),decode=Array.from({length:256},(_,i)=>toLinear(i/255));
  const flip=convention==='gl'?-1:1;
  bake(prefix,w/factor,h/factor,(u,v)=>{
    const i=4*(Math.floor(v*h)*w+Math.floor(u*w));
    if(base[i+3]!==255)throw Error('base colour has transparency');
    const x=n[i]-128,y=flip*(n[i+1]-128),z=Math.max(0,n[i+2]-128),l=Math.hypot(x,y,z);
    return [decode[base[i]],decode[base[i+1]],decode[base[i+2]],x/l,y/l,z/l,orm[i]/255,orm[i+1]/255,orm[i+2]/255];
  },factor);
}
