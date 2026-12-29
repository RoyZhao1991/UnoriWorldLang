import {scalarCoverage} from '../runtime/glyphs.js';
// Optional build diagnostic. No browser dependencies or file discovery.
// Use the same bytes as the source compiler, including byte offsets of views.
// https://www.w3.org/TR/WOFF2/  https://www.w3.org/TR/WOFF/
// https://learn.microsoft.com/en-us/typography/opentype/spec/cmap
import {brotliDecompressSync,inflateSync} from 'node:zlib';
const cap=32*1024*1024;
const problem=(status,reason)=>{throw {status,reason};};
const valid=ok=>{if(!ok)problem('unknown','invalid-font-map');};
const unsupported=reason=>problem('unsupported',reason);
const bounded=n=>{if(n>cap)problem('unknown','inspection-budget');return n;};
function part(bytes,at,length){
  valid(at>=0&&length>=0&&at+length<=bytes.length);
  return bytes.subarray(at,at+length);
}
const name=(data,p)=>part(data,p,4).toString('latin1');
function sfnt(bytes,woff){
  const take=woff?20:16,start=woff?44:12;
  const n=bytes.readUInt16BE(woff?12:4);
  valid(n>0&&n<=4095&&start+take*n<=bytes.length);
  if(woff)valid(bytes.readUInt32BE(8)===bytes.length);
  const maps=new Map(),blocks=[];
  for(let i=0,p=start;i<n;i++,p+=take){
    const tag=name(bytes,p),at=bytes.readUInt32BE(p+(woff?4:8));
    const length=bytes.readUInt32BE(p+12),size=woff?bytes.readUInt32BE(p+8):length;
    valid(at%4===0&&at>=start+n*take&&size<=length&&at+size<=bytes.length);
    if(size)blocks.push([at,at+size]);
    if(tag!=='maxp'&&tag!=='cmap')continue;
    valid(!maps.has(tag)&&length>0);
    bounded(length);
    const data=part(bytes,at,size);
    const result=size===length?data:inflateSync(data,{maxOutputLength:length});
    valid(result.length===length);
    maps.set(tag,result);
  }
  blocks.sort((a,b)=>a[0]-b[0]);
  for(let i=1;i<blocks.length;i++)valid(blocks[i][0]>=blocks[i-1][1]);
  return maps;
}
function woff2(bytes){
  const n=bytes.readUInt16BE(12),size=bytes.readUInt32BE(20);
  valid(n>0&&n<=4095&&bytes.readUInt32BE(8)===bytes.length&&size>0);
  const wanted=new Map(),lookup={cmap:0,hmtx:3,maxp:4,glyf:10,loca:11};
  let at=48,total=0,pair;
  function uint(){
    let result=0;
    for(let i=0;i<5;i++){
      const b=bytes.readUInt8(at++);
      valid((i||b!==128)&&result<=0x01ffffff);
      result=result*128+(b&127);if(!(b&128))return result;
    }
    valid(false);
  }
  for(let i=0;i<n;i++){
    const flags=bytes.readUInt8(at++),kind=flags>>6;
    let table=flags&63;
    if(table===63){table=lookup[name(bytes,at)]??63;at+=4;}
    const original=uint(),outline=table===10||table===11;
    const transformed=outline?kind!==3:kind!==0;
    if(transformed&&!(outline&&kind===0||table===3&&kind===1))unsupported('woff2-transform');
    const length=transformed?uint():original;
    if(outline){
      if(pair!==undefined)valid(pair===transformed);
      pair=transformed;
      if(transformed&&table===11)valid(length===0);
    }
    if(table===0||table===4){
      const tag=table===0?'cmap':'maxp';
      valid(!wanted.has(tag)&&length>0);
      wanted.set(tag,[total,length]);
    }
    total=bounded(total+length);
  }
  valid(total>0);
  const data=brotliDecompressSync(part(bytes,at,size),{maxOutputLength:total});
  valid(data.length===total);
  return new Map([...wanted].map(([tag,[offset,length]])=>[tag,part(data,offset,length)]));
}
function mapping(data,count){
  const fmt=data.readUInt16BE(0);
  if(fmt!==4&&fmt!==12)unsupported('cmap-'+fmt);
  const table=part(data,0,fmt===4?data.readUInt16BE(2):data.readUInt32BE(4));
  const u=i=>table.readUInt16BE(i),d=i=>table.readUInt32BE(i);
  const ranges=[];
  function cover(a,b){
    if(b<a)return;
    const prev=ranges.at(-1);
    if(prev&&prev[1]+1===a)prev[1]=b;
    else ranges.push([a,b]);
  }
  let prior=-1;
  if(fmt===4){
    const n=u(6)/2,end=14,start=16+2*n,delta=16+4*n,offset=16+6*n;
    valid(Number.isInteger(n)&&n>0&&16+8*n<=table.length&&u(14+2*n)===0);
    for(let i=0;i<2*n;i+=2){
      const a=u(start+i),b=u(end+i),shift=u(delta+i),at=offset+i,skip=u(at);
      valid(a<=b&&a>prior&&skip%2===0);prior=b;
      if(skip)valid(at+skip>=16+8*n&&at+skip+2*(b-a+1)<=table.length);
      for(let c=a;c<=b;c++){
        const raw=skip?u(at+skip+2*(c-a)):c;
        const gid=skip&&!raw?0:(raw+shift)&65535;
        valid(gid<count);
        if(gid)cover(c,c);
      }
    }
    valid(prior===65535&&u(start+2*(n-1))===65535);
  }else{
    const groups=d(12);
    valid(!u(2)&&groups>0&&groups<=65536&&16+12*groups<=table.length);
    for(let i=0,p=16;i<groups;i++,p+=12){
      const a=d(p),b=d(p+4),glyph=d(p+8);
      valid(a<=b&&a>prior&&b<=0x10ffff&&glyph+(b-a)<count);prior=b;
      cover(a+(glyph===0?1:0),b);
    }
  }
  return {fmt,ranges};
}
function inspect(maps){
  const bytes=maps.get('cmap'),maxp=maps.get('maxp');
  valid(bytes&&maxp&&bytes.readUInt16BE(0)===0);
  const glyphs=maxp.readUInt16BE(4),n=bytes.readUInt16BE(2),seen=new Map();
  valid(glyphs>0&&n>0&&4+8*n<=bytes.length);
  for(let i=0,k=4;i<n;i++,k+=8){
    const platform=bytes.readUInt16BE(k),enc=bytes.readUInt16BE(k+2),p=bytes.readUInt32BE(k+4);
    if(platform===0&&enc===5)continue;
    if(platform===0&&enc>6)unsupported('unicode-platform');
    if(platform!==0&&!(platform===3&&(enc===1||enc===10)))continue;
    if(seen.has(p))continue;
    valid(p>=4+8*n&&p<bytes.length);
    if(seen.size>=8)problem('unknown','inspection-budget');
    seen.set(p,mapping(bytes.subarray(p),glyphs));
  }
  if(!seen.size)unsupported('no-unicode-cmap');
  const tables=[...seen.values()];
  return {status:'known',glyphs,tables,
    has(c){return scalarCoverage(tables,c);}};
}
export function fontMap(input){
  try{
    if(!input)return {status:'unknown',reason:'no-snapshot'};
    const bytes=ArrayBuffer.isView(input)?Buffer.from(input.buffer,input.byteOffset,input.byteLength):
      input instanceof ArrayBuffer?Buffer.from(input):null;
    if(!bytes)return {status:'unknown',reason:'no-snapshot'};
    bounded(bytes.length);
    const sig=name(bytes,0),woff=sig==='wOFF'||sig==='wOF2';
    const face=bytes.readUInt32BE(woff?4:0);
    if(face!==0x10000&&face!==0x4f54544f)unsupported(face===0x74746366?'collection':'container');
    const source=sig==='wOF2'?woff2(bytes):sfnt(bytes,woff);
    return {...inspect(source),format:woff?sig:'sfnt'};
  }catch(e){
    if(e.status==='unknown'||e.status==='unsupported')return e;
    return {status:'unknown',reason:'invalid-font-map'};
  }
}
