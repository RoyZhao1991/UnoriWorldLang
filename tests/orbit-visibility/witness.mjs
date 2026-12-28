// Re-open only the rejected candidate with a genuine peer. Use a local,
// same-origin channel to compare actual GPU words without archiving images.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {bind,session} from '../industry-orbit/build.mjs';
import {checkSetup} from '../industry-orbit/verify.mjs';
import {capture} from '../orbit-peer/build.mjs';
import {build,folder,hash} from './build.mjs';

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

const [mode='--audit',dir=folder,...widths]=process.argv.slice(2);
assert.ok(['--audit','--read'].includes(mode));
for(const w of widths.length?widths.map(Number):[1920,3840]){
  const f=await build(w,'predicate'),h=w*9/16;
  const file=join(dir,'witness-'+w+'.json'),quality=join(dir,'quality-'+w+'.json');
  const archived=existsSync(quality)?JSON.parse(readFileSync(quality)):null;
  const matches=new Map();
  if(archived){
    assert.deepEqual(archived.header,f.header);
    for(const id of ['three','babylon'])assert.deepEqual(archived.runs[id].frames,f.world.frames);
    for(const [i,v] of archived.runs.world.frames.entries()){
      const ref=f.world.frames[i];
      assert.deepEqual(v.state,ref.state);
      if(v.hdr===ref.hdr&&v.rgba===ref.rgba)continue;
      const key=hash([v.hdr,v.rgba,ref.hdr,ref.rgba]);
      if(!matches.has(key))matches.set(key,[]);
      matches.get(key).push(i);
    }
  }
  const wanted=Array.from(matches.values(),v=>v[0]);
  const header={observer:hash(compare.toString()),build:hash(f.header),archive:hash(archived)};
  if(mode==='--read'){
    assert.ok(!existsSync(file));
    const rows=[],prefix=[];
    await session(w,f.check,async open=>open('world',async(a,startA)=>{
      const setup=await bind('world',a,w,startA);
      checkSetup('world',setup);assert.deepEqual(setup.device,f.world.device);
      await open('three',async(b,startB)=>{
        const peer=await bind('three',b,w,startB);
        checkSetup('three',peer);assert.deepEqual(peer.device,f.world.device);
        for(const tab of [a,b])await tab.ev('globalThis.framesBus=new BroadcastChannel("diff");true');
        for(const [i,key] of f.header.controls.entries()){
          if(archived&&i>wanted.at(-1))break;
          if(archived&&!wanted.includes(i)){
            for(const tab of [a,b])await tab.ev('app.draw('+JSON.stringify(key)+');true');
            continue;
          }
          const candidate=await capture(a,w,key),ref=f.world.frames[i];
          const baseline=await capture(b,w,key);
          assert.deepEqual(baseline,ref);
          assert.deepEqual(candidate.state,ref.state);
          if(archived)assert.deepEqual(candidate,archived.runs.world.frames[i]);
          if(hash(candidate)===hash(ref)){prefix.push(candidate);continue;}
          await b.ev('globalThis.incoming=new Promise(res=>framesBus.onmessage=e=>res(e.data));true');
          await a.ev('framesBus.postMessage(orbitPixels);true');
          const pixels=await b.ev('incoming.then(other=>('+compare+')(other,orbitPixels))',30000);
          const summary=summarize(w,pixels);
          rows.push({i,candidate,baseline,pixels,summary});
          if(!archived)break;
        }
      });
    }));
    assert.ok(rows.length>0||prefix.length===f.header.controls.length);
    writeFileSync(file,JSON.stringify({header,rows,prefix,utc:new Date().toISOString()})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.header,header);
  if(archived)assert.deepEqual(data.rows.map(r=>r.i),wanted);
  else if(data.rows.length){
    assert.equal(data.rows.length,1);
    assert.deepEqual(data.prefix,f.world.frames.slice(0,data.rows[0].i));
  }else{
    assert.deepEqual(data.prefix,f.world.frames);
    console.log(JSON.stringify({w,h,equal:data.prefix.length}));
  }
  for(const {i,candidate,baseline,pixels,summary} of data.rows){
    assert.deepEqual(baseline,f.world.frames[i]);
    assert.deepEqual(candidate.state,baseline.state);
    if(archived)assert.deepEqual(candidate,archived.runs.world.frames[i]);
    assert.deepEqual(summary,summarize(w,pixels));
    assert.ok(summary.union>0);
    assert.equal(summary.hdr.count>0,candidate.hdr!==baseline.hdr);
    assert.equal(summary.rgba.count>0,candidate.rgba!==baseline.rgba);
    const frames=archived?[...matches.values()].find(v=>v[0]===i).length:1;
    console.log(JSON.stringify({w,h,first:i+1,frames,...summary}));
  }
}
