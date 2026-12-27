import {crc32,deflateSync} from 'node:zlib';
function chunk(type,data){
  const x=Buffer.alloc(data.length+12);
  x.writeUInt32BE(data.length);x.write(type,4);data.copy(x,8);
  x.writeUInt32BE(crc32(x.subarray(4,-4)),x.length-4);
  return x;
}

export function pngFixture(w,h,channels,depth,rows){
  const header=Buffer.alloc(13);
  header.writeUInt32BE(w);header.writeUInt32BE(h,4);
  header[8]=depth;header[9]=({1:0,3:2,4:6})[channels];
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))]);
}
