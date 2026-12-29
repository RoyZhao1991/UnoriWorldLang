import assert from 'node:assert/strict';
function compare(actual,expected){
  const a=new Uint32Array(actual.rgba.buffer),b=new Uint32Array(expected.rgba.buffer);
  const different=[];
  if(a.length!==b.length||a.length!==actual.hdr.length||a.length!==expected.hdr.length)
    throw Error('incompatible frames');
  for(let i=0;i<a.length;i++){
    if(a[i]===b[i]&&actual.hdr[i]===expected.hdr[i])continue;
    different.push([i,actual.hdr[i],expected.hdr[i],a[i],b[i]]);
    if(different.length>2048)throw Error('too many divergent pixels for this witness');
  }
  return different;
}
const rgba=x=>[x&255,x>>>8&255,x>>>16&255,x>>>24];
function rgb(x){
  function unpack(raw,bits){
    const e=raw>>>bits,b=1<<bits;
    assert.ok(e<31);
    return ((e?1:0)+(raw&(b-1))/b)*2**(Math.max(e,1)-15);
  }
  return [unpack(x&2047,6),unpack(x>>>11&2047,6),unpack(x>>>22,5)];
}
function summarize(w,pixels){
  let last=-1;
  for(const row of pixels){
    const [i,a,b,c,d]=row;
    assert.ok(row.length===5&&row.every(x=>x===(x>>>0)));
    assert.ok(i>last&&i<w*w*9/16&&(a!==b||c!==d));
    last=i;
  }
  function worst(k,decode){
    let result={count:0,max:0};
    for(const row of pixels){
      if(row[k]===row[k+1])continue;
      result.count++;
      const candidate=decode(row[k]),peer=decode(row[k+1]);
      const max=Math.max(...candidate.map((v,i)=>Math.abs(v-peer[i])));
      if(max>result.max)Object.assign(result,{max,x:row[0]%w,y:Math.floor(row[0]/w),candidate,peer});
    }
    return result;
  }
  return {union:pixels.length,hdr:worst(1,rgb),rgba:worst(3,rgba)};
}
export {compare,summarize};
