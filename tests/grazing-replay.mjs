// Compare actual interactive frames in memory. Only differing blocks cross
// the browser boundary. Persist changed channel indices and their old/new
// words rather than buffering recordings or re-encoded image sequences.
import assert from 'node:assert/strict';
import {writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './util.mjs';
import {toolchain,read,digest} from './architecture-build.mjs';
import {controls,file} from './architecture-replay.mjs';
import {openPages} from './scatter-beam.mjs';

const names=['breakwater','veil'];
const widths=[1280,1920,3840];
const target=join(ROOT,'evidence/grazing/replay.json');
const history=read('previous').works;
const block=32768;
export async function frame(ticks,width,expectedLosses=0){
  for(let i=0;i<ticks;i++){
    if(wl.step(1))throw Error('failed step');
    if(i+1<ticks&&!wl.frame(0))throw Error('failed draw');
  }
  const rgba=await wl.pixels(0),c=wl.world.cinema,frames=c.stats.frames;
  let snapshot;
  if(c.save().patch.taa!==0||wl.renderScale!==1||wl.lost!==expectedLosses||wl.recovered!==expectedLosses||wl.trap)throw Error('invalid state');
  c.set({taa:.5});
  try{snapshot=c.snapshot();}finally{c.set({taa:0});}
  const {w,h,image:hdr}=(await snapshot).temporal;
  if(w!==width||h!==w*9/16||c.stats.frames!==frames||hdr.length!==w*h*8)throw Error('dimensions or extra frame');
  globalThis.capture={hdr,rgba};
  globalThis.sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',value)),
    n=>n.toString(16).padStart(2,'0')).join('');
  const m=wl.world.metrics();
  return {hdr:await sha(hdr),rgba:await sha(rgba),ticks:m.ticks,state:wl.hash(),faces:c.stats.rayTriangles,
    bytes:m.gpuKnownBytes,wasm:m.wasmBytes,adapter:m.adapter};
}
async function blocks(k,size){
  const bytes=capture[k],values=[];
  for(let i=0;i<bytes.length;i+=size)values.push(sha(bytes.subarray(i,i+size)));
  return Promise.all(values);
}
function chunk(k,at,size){
  const bytes=capture[k].subarray(at,at+size);
  let b='';
  for(let i=0;i<bytes.length;i+=8192)b+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(b);
}
export async function diff(pages,k){
  const query=(fn,...args)=>Promise.all(pages.map(p=>p.ev('('+fn+')(...'+JSON.stringify(args)+')',60000)));
  const [a,b]=await query(blocks,k,block),rows=[];
  assert.equal(a.length,b.length);
  for(let i=0;i<a.length;i++)if(a[i]!==b[i]){
    const [x,y]=(await query(chunk,k,i*block,block)).map(s=>Buffer.from(s,'base64'));
    assert.equal(digest(x),a[i]);assert.equal(digest(y),b[i]);
    const stride=k==='hdr'?2:1;
    for(let j=0;j<x.length;j+=stride){
      const m=x.readUIntLE(j,stride),n=y.readUIntLE(j,stride);
      if(m!==n)rows.push([(i*block+j)/stride,m,n]);
    }
  }
  return rows;
}
function decode(x){
  const f=x&1023,e=x>>10&31;
  assert.ok(e<31);
  return (x&32768?-1:1)*(e?(1+f/1024)*2**(e-15):f*2**-24);
}
export function stats(rows,k,width){
  let max=0,last=-1,ulps=0;
  for(const [i,x,y] of rows){
    assert.ok(Number.isInteger(i)&&i>last&&i<width*width*9/4);
    last=i;
    assert.notEqual(x,y);
    for(const n of [x,y])assert.ok(Number.isInteger(n)&&n>=0&&n<=(k==='hdr'?65535:255));
    const gap=k==='hdr'?Math.abs(decode(x)-decode(y)):Math.abs(x-y);
    max=Math.max(max,gap);ulps=Math.max(ulps,Math.abs(x-y));
  }
  return {changed:rows.length,max,ulps};
}
async function captureSeries(name,width,pair){
  const frames=[],keys=controls[name];
  const data={previous:pair.previous.page,current:pair.current.page};
  await openPages(width,data,async open=>open('previous',a=>open('current',async b=>{
    const pages=[a,b];
    for(let i=0;i<(width===1280?24:2);i++){
      const key=width===1280&&[2,4].includes(i%6)?keys[Math.floor(i/6)]:null;
      if(key)for(const p of pages){await p.key(key,true);await p.key(key,false);}
      const [old,now]=await Promise.all(pages.map(p=>p.ev('('+frame+')('+(width===1280?1:24)+','+width+')',90000)));
      const {hdr,rgba,...state}=old,{hdr:x,rgba:y,...current}=now;
      assert.deepEqual(current,state);
      const changes={};
      for(const k of ['hdr','rgba'])changes[k]=old[k]===now[k]?[]:await diff(pages,k);
      frames.push({key,...state,previous:{hdr,rgba},current:{hdr:x,rgba:y},changes});
    }
  })));
  return frames;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
const engine=await toolchain(),live=await toolchain(ROOT,{historical:false});
const record=process.argv[2]==='record',evidence=record?{}:JSON.parse(readFileSync(target));
const summary=[];
for(const name of names){
  const pair={previous:engine.build(file(name)),current:live.build(file(name))};
  assert.equal(pair.previous.info.page,history[name].page);
  const info=Object.fromEntries(Object.entries(pair).map(([k,r])=>[k,r.info]));
  const data=record?(evidence[name]={info,frames:{}}):evidence[name];
  assert.deepEqual(data.info,info);
  for(const width of widths){
    const frames=record?(data.frames[width]=await captureSeries(name,width,pair)):data.frames[width];
    assert.equal(frames.length,width===1280?24:2);
    const timing=width===1280?null:JSON.parse(readFileSync(join(ROOT,'evidence/grazing',name+'-'+(width*9/16)+'-1.json')));
    const totals={name,width,n:frames.length};
    for(const [i,f] of frames.entries()){
      const prior=history[name].rows[i];
      assert.equal(f.ticks,(i+1)*(timing?24:1));
      assert.ok(!f.adapter.fallback&&f.faces>0&&f.bytes>0);
      if(!timing){
        for(const k of ['state','faces','bytes','wasm'])assert.equal(f[k],prior[k]);
        assert.equal(f.key,prior.code);
        for(const k of ['rgba','hdr'])assert.equal(f.previous[k],prior[k]);
      }else{
        for(const k of ['previous','current']){
          const v=timing.runs.find(r=>r.key===k);
          assert.deepEqual(f[k],v.shots[i]);
          assert.equal(f.state,v.groups[i].after.hash);
        }
      }
      for(const k of ['hdr','rgba']){
        const rows=f.changes[k],m=stats(rows,k,width),t=totals[k]??={changed:0,max:0,ulps:0};
        assert.equal(!m.changed,f.previous[k]===f.current[k]);
        assert.ok(m.ulps<=1,'more than one representable step');
        t.changed+=m.changed;t.max=Math.max(t.max,m.max);t.ulps=Math.max(t.ulps,m.ulps);
      }
    }
    console.error(JSON.stringify(totals));
    summary.push(totals);
  }
}
if(record)writeFileSync(target,JSON.stringify(evidence)+'\n');
console.log(JSON.stringify(summary,null,2));
}
