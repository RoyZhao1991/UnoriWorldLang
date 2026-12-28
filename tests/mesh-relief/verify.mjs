import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {checkMotion} from '../industry-orbit/verify.mjs';
import {build,hash,bind,session,controls,compileMs,folder,keys,capture,peers} from './build.mjs';

// Canonical engine runs use the same 16 inputs 7 times. With a reversing
// drive this includes exact state repeats, a test of per-frame determinism.
export const sequence=Array(7).fill(keys).flat();

export function compare(wl,peer){
  function decode(bits,n){
    const exp=bits>>>n;
    if(exp===31)throw Error('Non-finite HDR');
    return ((exp?1:0)+(bits&((1<<n)-1))/(1<<n))*2**(Math.max(exp,1)-15);
  }
  const rgb=n=>[decode(n&2047,6),decode(n>>>11&2047,6),decode(n>>>22,5)];
  const sdr=n=>[n&255,n>>>8&255,n>>>16&255,n>>>24];
  const count=(x,y,unpack)=>{
    if(x.length!==y.length)throw Error('frame size');
    let pixels=0,square=0,max=0,at=-1,words=[];
    for(let i=0;i<x.length;i++){
      if(x[i]===y[i])continue;
      pixels++;
      const a=unpack(x[i]),b=unpack(y[i]);
      if(a[3]!==b[3])throw Error('alpha mismatch');
      for(let j=0;j<3;j++){
        const error=Math.abs(a[j]-b[j]);
        if(max<error){max=error;at=i;words=[x[i],y[i]];}
        square+=error*error;
      }
    }
    return {pixels,square,max,at,words};
  };
  return {hdr:count(wl.hdr,peer.hdr,rgb),
    rgba:count(new Uint32Array(wl.rgba.buffer),new Uint32Array(peer.rgba.buffer),sdr)};
}
export function checkSetup(id,{device,features,boot}){
  assert.ok(boot>0&&Number.isFinite(boot));
  assert.equal(device.isFallbackAdapter,false);
  assert.equal(device.format,'bgra8unorm');
  assert.ok(device.packed&&features.enabled.includes('rg11b10ufloat-renderable'));
  assert.equal(features.interval,id==='world'?1:null);
  assert.equal(features.revision,id==='three'?'180':null);
  assert.equal(features.timing,id==='three'?false:null);
}
export function passes(w,id,work,distancePass=false){
  const h=w*9/16;
  const draw=id==='babylon'?'drawIndexed':'draw';
  const image=fmt=>[[fmt,w,h,4],[fmt,w,h,1]];
  const main=work.filter(p=>p.targets[0]?.[0]?.[0]==='rg11b10ufloat'&&p.depth);
  assert.deepEqual(main,[{depth:['depth32float',w,h,4],targets:[image('rg11b10ufloat'),image('rg16float')],
    draws:[['drawIndexed',6144,72],[draw,3,1]]}]);
  for(const [fmt,r,count] of [['rg16float',2,2],['bgra8unorm',1,1]]){
    const rows=work.filter(p=>p.targets[0]?.[0]?.[0]===fmt);
    if(distancePass&&fmt==='rg16float'){
      const k=work.indexOf(main[0]);
      assert.equal(work[k+1],rows[0]);
      assert.deepEqual(rows.shift(),{depth:null,targets:[[['rg16float',w,h,1],null]],draws:[['draw',3,1]]});
    }
    assert.equal(rows.length,count);
    for(const p of rows){
      assert.deepEqual(p.targets,[[[fmt,w/r,h/r,1],null]]);
      assert.deepEqual(p.draws,[[draw,3,1]]);
    }
  }
}
async function read(w,pages,header){
  const data={header,utc:new Date().toISOString(),compileMs,engines:{}};
  const run=data.engines,tabs={};
  await session(w,pages,async open=>{
    async function load(n){
      if(n===peers.length)return sample();
      const id=peers[n];
      await open(id,async(p,t)=>{
        tabs[id]=p;
        const setup=await bind(id,p,w,t);checkSetup(id,setup);
        const bytes=await p.ev('orbitBytes()');
        await p.ev('work();globalThis.bus=new BroadcastChannel("signal-relief");true');
        run[id]={...setup,bytes,frames:[],work:null,traces:[],delta:[]};
        await load(n+1);
        run[id].errors=await p.ev('globalThis.errs??globalThis.wl?.renderer.errors??[]');
        assert.deepEqual(run[id].errors,[]);
      });
    }
    async function sample(){
      const tick=controls();
      for(const [i,k] of sequence.entries()){
        const state=tick(k);
        for(const id of peers){
          const p=tabs[id],r=run[id];
          const frame=await capture(p,w,k);
          const trace=await p.ev('work()');
          passes(w,id,trace,header.info.distancePass);r.work??=trace;r.traces.push(hash(trace));
          assert.deepEqual(checkMotion(frame.state),state);
          assert.equal(frame.coverage,w*w*9/16);
          assert.ok(frame.peak>1&&Number.isFinite(frame.peak));
          r.frames.push(frame);
        }
        const a=run.world.frames[i];
        const diff=peers.slice(1).filter(id=>{
          const b=run[id].frames[i];
          assert.deepEqual(a.state,b.state);
          return a.hdr!==b.hdr||a.rgba!==b.rgba;
        });
        if(diff.length){
          for(const id of peers.slice(1))await tabs[id].ev('globalThis.msg=new Promise(ok=>bus.onmessage=e=>ok(e.data));true');
          await tabs.world.ev('bus.postMessage(orbitPixels);true');
          for(const id of peers.slice(1)){
            const result=await tabs[id].ev('msg.then(old=>('+compare+')(old,orbitPixels))',30000);
            run[id].delta.push({i,...result});
            await tabs[id].ev('msg=null;bus.onmessage=null;true');
          }
        }
        if(!(i%16))console.log(w,i,diff,run.three.delta.at(-1));
      }
    }
    await load(0);
  },process.env.WL_PEER_MODULES);
  return data;
}

function validate(data,header){
  assert.deepEqual(data.header,header);
  const {w}=header.info.base??header.info,q=data.engines,tick=controls();
  const peerMismatch=[];
  for(const [i,f] of q.babylon.frames.entries()){
    const g=q.three.frames[i];
    if(f.hdr!==g.hdr||f.rgba!==g.rgba)peerMismatch.push(i+1);
  }
  const summary={w,frames:sequence.length,eligible:true,peerMismatch};
  for(const id of peers){
    const r=q[id];checkSetup(id,r);assert.deepEqual(r.device,q.world.device);
    assert.equal(r.frames.length,sequence.length);
    assert.ok(r.bytes.complete&&r.bytes.liveBytes>=w*w*9/16*20);
    assert.deepEqual(r.errors,[]);passes(w,id,r.work,header.info.distancePass);
    assert.deepEqual(r.traces,sequence.map(()=>hash(r.work)));
    const seen=new Map(),repeat={hdr:[],rgba:[]};
    for(const [i,f] of r.frames.entries()){
      assert.deepEqual(f.state,q.world.frames[i].state);
      if(id==='world')assert.deepEqual(checkMotion(f.state),tick(sequence[i]));
      assert.ok(f.peak>1&&Number.isFinite(f.peak));
      assert.equal(f.coverage,w*w*9/16);
      assert.equal(f.hdrFormat,'rg11b10ufloat');
      assert.equal(f.canvasFormat,'bgra8unorm');
      const key=hash(f.state);
      for(const channel of ['hdr','rgba']){
        assert.match(f[channel],/^[0-9a-f]{64}$/);
        if(seen.has(key)&&seen.get(key)[channel]!==f[channel])repeat[channel].push(i+1);
      }
      if(!seen.has(key))seen.set(key,f);
    }
    summary[id]={bytes:r.bytes.liveBytes,states:seen.size,repeats:repeat,passes:r.work.length,
      peak:Math.max(...r.frames.map(f=>f.peak))};
    if(repeat.hdr.length||repeat.rgba.length)summary.eligible=false;
    if(id==='world')continue;
    const map=new Map(r.delta.map(d=>[d.i,d]));
    assert.equal(map.size,r.delta.length);
    assert.deepEqual([...map.keys()],q.world.frames.flatMap((frame,i)=>
      peers.slice(1).some(p=>['hdr','rgba'].some(k=>q[p].frames[i][k]!==frame[k]))?[i]:[]));
    for(const channel of ['hdr','rgba']){
      const v={frames:0,pixels:0,max:0};
      let sum=0;
      for(const [i,f] of r.frames.entries()){
        const d=map.get(i)?.[channel],unequal=f[channel]!==q.world.frames[i][channel];
        assert.equal(!!d?.pixels,unequal);
        if(!unequal)continue;
        assert.ok(Number.isInteger(d.pixels)&&d.pixels<=f.coverage&&d.at>=0&&d.at<f.coverage);
        assert.ok(d.max>0&&d.square>=d.max*d.max&&d.square<=3*d.pixels*d.max*d.max);
        const sample=word=>({hdr:Uint32Array.of(channel==='hdr'?word:0),
          rgba:new Uint8Array(Uint32Array.of(channel==='rgba'?word:0).buffer)});
        assert.equal(compare(...d.words.map(sample))[channel].max,d.max);
        sum+=d.square;v.pixels+=d.pixels;v.frames++;
        if(d.max>v.max)Object.assign(v,{max:d.max,frame:i+1,x:d.at%w,y:Math.floor(d.at/w),words:d.words});
      }
      v.rmse=Math.sqrt(sum/(3*w*w*9/16*sequence.length));
      summary[id][channel]=v;
      if(v.frames)summary.eligible=false;
    }
  }
  return {summary,data};
}
export async function quality(w,record=false,dir=folder,arithmetic='ordinal',compose=build){
  const stem=arithmetic==='explicit'?'quality-':'quality-'+arithmetic+'-';
  const path=join(dir,stem+w+'.json');
  const {pages,info}=compose(w,true,arithmetic),header={info,sequence,compare:hash(compare.toString()),versions:['8.30.0','0.180.0']};
  if(!record)return validate(JSON.parse(readFileSync(path)),header);
  mkdirSync(dir,{recursive:true});assert.ok(!existsSync(path));
  const data=await read(w,pages,header);
  writeFileSync(path,JSON.stringify(data)+'\n',{flag:'wx'});
  return validate(data,header);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,dir,arithmetic='ordinal']=process.argv.slice(2);
  assert.ok(['record','audit','require-match'].includes(mode));
  for(const w of [1920,3840]){
    const {summary}=await quality(w,mode==='record',dir,arithmetic);
    console.log(JSON.stringify(summary));
    if(mode==='require-match'&&!summary.eligible)process.exitCode=1;
  }
}
