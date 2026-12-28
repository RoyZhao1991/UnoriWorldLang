import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {digest} from '../scatter-beam.mjs';
import {band} from '../triptych-frame/band.mjs';
import {decode} from './compare.mjs';

// IEEE binary16, including signed zero and subnormals. A byte difference
// remains a difference even if the decoded numbers compare equal.
function half(word){
  const exponent=(word>>10)&31,m=word&1023;
  assert.notEqual(exponent,31,'Non-finite binary16');
  return (word&32768?-1:1)*(exponent?(1+m/1024)*2**(exponent-15):m*2**-24);
}

function summary(){
  return {pixels:0,channels:[0,0,0,0],maxChannelAbs:[0,0,0,0],bounds:null,
    above:0,single:0,multi:0,below:0,changedRGB:0,changedAlpha:0,
    maxAbs:null,maxRise:null,maxDrop:null,maxRelative:null,fromZero:0};
}
function accumulate(out,a,b,x,y,region,hdr){
  if(a.every((v,j)=>v===b[j]))return false;
  out.pixels++;out[region]++;
  if(a[3]!==b[3])out.changedAlpha++;
  const bounds=out.bounds??=[x,y,x,y];
  bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
  bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
  const before=hdr?a.map(half):a,after=hdr?b.map(half):b;
  let changed=false;
  for(let c=0;c<4;c++){
    if(a[c]===b[c])continue;
    out.channels[c]++;
    const diff=Math.abs(after[c]-before[c]);
    out.maxChannelAbs[c]=Math.max(out.maxChannelAbs[c],diff);
    if(c===3)continue;
    changed=true;
    const point={x,y,channel:'RGB'[c],before,after,region};
    if(!out.maxAbs||diff>out.maxAbs.error)out.maxAbs={...point,error:diff};
    const sign=after[c]>before[c]?'maxRise':'maxDrop';
    if(diff&&(!out[sign]||diff>out[sign].error))out[sign]={...point,error:diff};
    if(!before[c]){
      if(after[c])out.fromZero++;
    }else{
      const relative=diff/Math.abs(before[c]);
      if(!out.maxRelative||relative>out.maxRelative.error)out.maxRelative={...point,error:relative};
    }
  }
  if(changed)out.changedRGB++;
  return true;
}
function samples(energy,count){
  const data=gunzipSync(Buffer.from(energy.rgb,'base64'),{maxOutputLength:count*12});
  assert.equal(data.length,count*12);assert.equal(digest(data),energy.hash);
  return data;
}

export function summarize(w,row,a,b){
  const h=w*9/16,hdr=summary(),rgba=summary(),{info}=a.energy;
  const {first,last}=info;
  const selection=band(w,info.t,a.phase);
  assert.deepEqual(selection.info,info);
  assert.deepEqual(info,b.energy.info);
  const before=samples(a.energy,selection.ids.length),after=samples(b.energy,selection.ids.length);
  const difference=decode(row,w*h);
  const hdrAt=new Map();
  let prior=-1,both=0;
  for(let j=0;j<difference.length;j+=28){
    const index=difference.readUInt32LE(j);
    assert.ok(index>prior&&index<w*h);prior=index;
    const x=index%w,y=Math.floor(index/w);
    const region=y<first?'above':y>last?'below':selection.mask[index-w*first]>1?'multi':'single';
    const read=k=>[0,2,4,6].map(offset=>difference.readUInt16LE(j+k+offset));
    const old=read(4),now=read(12);
    const linear=accumulate(hdr,old,now,x,y,region,true);
    const display=accumulate(rgba,[...difference.subarray(j+20,j+24)],[...difference.subarray(j+24,j+28)],x,y,region,false);
    assert.ok(linear||display);
    if(linear)hdrAt.set(index,[old,now]);
    if(linear&&display)both++;
  }
  assert.equal(row.count,hdr.pixels+rgba.pixels-both);
  assert.equal(hdr.pixels===0,a.hdr===b.hdr);
  assert.equal(rgba.pixels===0,a.rgba===b.rgba);
  // The independently archived linear samples provide an additional
  // cross-check on the sparse raw-word evidence, including unchanged RGB.
  let sampleRGB=0;
  for(const [i,index] of selection.ids.entries()){
    const record=hdrAt.get(index);
    let changed=false;
    for(let c=0;c<3;c++){
      const u=before.readFloatLE(i*12+c*4),v=after.readFloatLE(i*12+c*4);
      if(record){
        assert.equal(half(record[0][c]),u);
        assert.equal(half(record[1][c]),v);
      }else assert.equal(u,v);
      if(u!==v)changed=true;
    }
    if(changed)sampleRGB++;
  }
  return {i:row.i,tick:info.t,phase:a.phase,total:w*h,union:row.count,both,hdr,rgba,sampleRGB,
    samples:selection.ids.length,range:[first,last]};
}

export function totals(rows){
  const sum=get=>rows.reduce((acc,r)=>acc+get(r),0);
  const image=key=>{
    const add=field=>sum(r=>r[key][field]);
    const worst=field=>rows.filter(r=>r[key][field]).map(r=>({i:r.i,tick:r.tick,...r[key][field]}))
      .sort((a,b)=>b.error-a.error)[0]??null;
    return {pixels:add('pixels'),above:add('above'),single:add('single'),multi:add('multi'),below:add('below'),
      changedRGB:add('changedRGB'),changedAlpha:add('changedAlpha'),maxAbs:worst('maxAbs'),
      maxRise:worst('maxRise'),maxDrop:worst('maxDrop'),maxRelative:worst('maxRelative'),fromZero:add('fromZero')};
  };
  return {total:sum(r=>r.total),union:sum(r=>r.union),both:sum(r=>r.both),sampleRGB:sum(r=>r.sampleRGB),
    samples:sum(r=>r.samples),hdr:image('hdr'),rgba:image('rgba')};
}

// Read both representations even when just one changed. In particular a
// display difference does not imply a linear difference at the same pixel.
export function pixel(w,h,row,x,y){
  const data=decode(row,w*h);
  for(let j=0;j<data.length;j+=28){
    if(data.readUInt32LE(j)!==y*w+x)continue;
    const read=k=>[0,2,4].map(d=>half(data.readUInt16LE(j+k+d)));
    return {before:read(4),after:read(12),codesBefore:Array.from(data.subarray(j+20,j+23)),
      codesAfter:Array.from(data.subarray(j+24,j+27))};
  }
  throw Error('Missing changed pixel');
}
