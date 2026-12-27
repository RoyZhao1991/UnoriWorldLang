// Decode 8/16-bit grey, RGB and RGBA at compile time, so a bad asset fails before distribution.
// Decode scanlines in file order. Colour interpretation belongs to the binding.
import {crc32,inflateSync} from 'node:zlib';

export function png(data) {
  const fail=()=>{throw Error('expected a non-interlaced grey, RGB or RGBA 8/16-bit PNG');};
  if(data.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')fail();
  const chunks=[];
  let p=8,width,height,c,step,done=false;
  while(p+12<=data.length){
    const n=data.readUInt32BE(p),kind=data.toString('latin1',p+4,p+8);
    const block=data.subarray(p+8,p+8+n);
    if(p+n+12>data.length || crc32(data.subarray(p+4,p+8+n))!==data.readUInt32BE(p+8+n))fail();
    p+=n+12;
    if(kind==='IHDR'){
      if(width||n!==13)fail();
      width=block.readUInt32BE(0);height=block.readUInt32BE(4);
      step=block[8]/8;
      c=({0:1,2:3,6:4})[block[9]]*step;
      // Bound decompression cost by pixel count, not by the shape of a chart.
      if(width*height>8192**2)throw Error('PNG exceeds the decoder budget (64 Mi pixels)');
      if(!width||!height||!c||!(step===1||step===2)||block[10]||block[11]||block[12])fail();
    }else if(!width)fail();
    else if(kind==='IDAT')chunks.push(block);
    else if(kind==='IEND'){done=true;break;}
    else if(kind==='tRNS'||(kind!=='PLTE'&&kind[0]<'a'))fail();
  }
  if(!done||p!==data.length)fail();
  const stride=width*c,N=(stride+1)*height;
  const raw=inflateSync(Buffer.concat(chunks),{maxOutputLength:N});
  if(raw.length!==N)fail();
  const rgba=new Uint8Array(width*height*4);
  for(let y=0,i=0,j=0;y<height;y++){
    const f=raw[i++];if(f>4)fail();
    for(let x=0;x<stride;x++,i++){
      const a=x<c?0:raw[i-c], b=y?raw[i-stride-1]:0, d=y&&x>=c?raw[i-stride-1-c]:0;
      const pa=Math.abs(b-d),pb=Math.abs(a-d),pc=Math.abs(a+b-2*d);
      raw[i]+=f===0?0:f===1?a:f===2?b:f===3?(a+b)>>1:pa<=pb&&pa<=pc?a:pb<=pc?b:d;
    }
    // Reconstruct bytes before converting samples. Keep the GPU format
    // fixed at 8 bits per channel, including linear mask and normal maps.
    for(let k=i-stride;k<i;k+=c){
      for(let o=0;o<c;o+=step)rgba[j++]=step===1?raw[k+o]:Math.round(raw.readUInt16BE(k+o)/257);
      if(c===step){const v=rgba[j-1];rgba[j++]=v;rgba[j++]=v;}
      if(c<4*step)rgba[j++]=255;
    }
  }
  return {width,height,rgba};
}

// Pack opaque base RGB + AO and tangent XY + roughness + metal. sRGB
// decoding never affects alpha. Signed tangent Y increases down the chart.
export function packPbr(base,normal,orm,convention){
  const {width,height,rgba:c}=base,n=normal.rgba,m=orm.rgba;
  if(convention==='normal_gl')for(let i=1;i<n.length;i+=4)n[i]=Math.min(255,256-n[i]);
  // Keep independent images if packing would lose transparency or texel density.
  if(normal.width!==width||normal.height!==height||orm.width!==width||orm.height!==height)return false;
  for(let i=3;i<c.length;i+=4)if(c[i]!==255)return false;
  for(let i=0;i<c.length;i+=4){
    c[i+3]=m[i];
    n[i+2]=m[i+1];
    n[i+3]=m[i+2];
  }
  return true;
}
