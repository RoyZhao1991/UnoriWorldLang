import {createRequire} from 'node:module';
import {instantiate} from './ref/wl.mjs';
import {pages,meta,babylonDriver,threeDriver,compiled} from './presentation.mjs';
import {session} from './ref/tests/mesh-relief/host.mjs';
import {names} from './ref/tests/orbit-edit/common.mjs';
import {controls} from './ref/tests/orbit-edit/first/three/controls.mjs';
import {connect,drive} from './ref/tests/orbit-edit/first/three/drive.mjs';
import {schedule,verifyState,reference} from './ref/tests/optimization-24h/trials/oracle.mjs';
import {verifyExtra,sha,digest} from './ref/tests/optimization-24h/trials/replay.mjs';
import {mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {gzipSync,gunzipSync,inflateSync} from 'node:zlib';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const [mode='--offline',folder,sequence='pilot']=process.argv.slice(2);
const id='04',sides=['world','three','babylon'];
assert.ok(['--offline','--audit','--capture'].includes(mode));
const all=schedule(id);
import {held,captures} from './cases.mjs';
assert.ok(['pilot','full'].includes(sequence));
const commands=sequence==='pilot'?held:all;
const selected=captures(sequence);
const frameProbe=function(world,fields){
 const keyEvents=keyboard.splice(0);
 // The quality pass makes an explicit request for a new 3D frame including
 // any paused steps, exactly as the two original submission replays did.
 let state,history,steps,extra;
 if(world){
   wl.renderer.redraw();
   if(wl.step(1)||!wl.frame(0))throw Error('no frame');
   state=fields.map(k=>wl.state('main.'+k));
   extra=['history','cursor','filled','elapsed'].map(k=>wl.state('main.'+k));
   const [ring,j,n]=extra;
   history=Array.from({length:n},(_,i)=>ring[(j+16-n+i)%16]);
 }else{
   start.step();
   const v=start.last;
   state=[...v.pose,...v.motion];
   history=v.samples.slice();steps=v.steps;extra=[history,steps];
 }
 const app=world?wl.renderer:start.app;
 const canvas=document.querySelector('canvas'),{width,height}=canvas;
 const workLog=work(),alloc=orbitBytes();
 const image=readOrbit(app.device,width,height,world?undefined:app.hdr);
 const all=tag=>Array.from(document.querySelectorAll('#hud '+tag));
 const rect=({x,y,width,height})=>[x,y,width,height];
 const length=(n,...keys)=>keys.map(k=>Number(n.getAttribute(k)));
 const runs=all('text').map(node=>{
  const style=getComputedStyle(node);
  const box=rect(node.getBoundingClientRect());
  const count=node.getNumberOfChars();
  const glyphs=Array.from({length:count},(_,i)=>rect(node.getExtentOfChar(i)));
  return {s:node.textContent,family:style.fontFamily,size:style.fontSize,weight:style.fontWeight,
    fill:style.fill,visibility:style.visibility,box,glyphs};
 });
 const lines=all('line').map(node=>{
  const style=getComputedStyle(node);
  return [...length(node,'x1','y1','x2','y2'),style.strokeWidth,style.stroke];
 });
 const panels=all('rect').map(node=>[...length(node,'x','y','width','height','rx'),getComputedStyle(node).fill]);
 const result={keyEvents,state,history,extra,width,height,physical:rect(canvas.getBoundingClientRect()),
  ratio:devicePixelRatio,samples:orbitSamples,workLog,runs,lines,panels,alloc,
  errors:[...(globalThis.errs??[]),...(globalThis.wl?.renderer.errors??[])]};
 return image.then(img=>({...result,...img}));
};

function pixels(buffer){
 // Decode 8-bit, non-interlaced CDP screenshots in memory. No raster files
 // are retained. Per-panel hashes keep compositor failures localizable.
 assert.equal(buffer.readUInt32BE(0),0x89504e47);
 const w=buffer.readUInt32BE(16),h=buffer.readUInt32BE(20),depth=buffer[24],c={2:3,6:4}[buffer[25]];
 assert.ok(c&&depth===8&&!buffer[28]);
 const parts=[];
 for(let i=8;i<buffer.length;){
   const n=buffer.readUInt32BE(i);
   if(buffer.toString('ascii',i+4,i+8)==='IDAT')parts.push(buffer.subarray(i+8,i+8+n));
   i+=12+n;
 }
 const row=w*c,src=inflateSync(Buffer.concat(parts)),data=Buffer.alloc(row*h);
 assert.equal(src.length,h*(row+1));
 for(let y=0,p=0,i=0;y<h;y++){
   const filter=src[i++];assert.ok(filter<=4);
   for(let x=0;x<row;x++,p++){
     const a=x<c?0:data[p-c],b=y?data[p-row]:0,ab=x<c||!y?0:data[p-row-c];
     const da=Math.abs(b-ab),db=Math.abs(a-ab),dc=Math.abs(a+b-2*ab);
     const base=filter===0?0:filter===1?a:filter===2?b:filter===3?(a+b)>>1:da<=db&&da<=dc?a:db<=dc?b:ab;
     data[p]=src[i++]+base;
   }
 }
 const crop=(x,y,width,height)=>{
   const s=w/1280,pieces=[];
   for(let i=Math.floor(y*s);i<Math.ceil((y+height)*s);i++)
    pieces.push(data.subarray(i*row+Math.floor(x*s)*c,i*row+Math.ceil((x+width)*s)*c));
   return sha(Buffer.concat(pieces));
 };
 return {w,h,c,png:sha(buffer),all:sha(data),meter:crop(26,24,448,56),help:crop(26,644,436,50),plot:crop(974,534,280,160),center:crop(460,190,360,340)};
}

async function fonts(p){
 const doc=await p.cdp('DOM.getDocument');
 const query=await p.cdp('DOM.querySelectorAll',{nodeId:doc.root.nodeId,selector:'#hud text'});
 const out=[];
 for(const nodeId of query.nodeIds){
   const {fonts}=await p.cdp('CSS.getPlatformFontsForNode',{nodeId});
   out.push(fonts.toSorted((a,b)=>a.familyName.localeCompare(b.familyName)));
 }
 return out;
}
const from=Number(process.env.START_MS),until=Number(process.env.END_MS);
function allowed(){
 return Date.now()>=from&&Date.now()<until-12000;
}
async function record(p,w,side,header){
 assert.ok(allowed());
 if(side==='world')await p.ready(20000);
 else assert.ok(await p.until('!!globalThis.start?.app',18000),JSON.stringify(p.errors()).slice(0,480));
 await p.ev('document.fonts.ready.then(()=>true)');
 await p.cdp('DOM.enable');await p.cdp('CSS.enable');
 const env=await p.ev('({ua:navigator.userAgent,adapter,boot:orbitBytes(),initial:work()})');
 const out={header,env,driver:{node:process.version,ws:require('ws/package.json').version},frames:[],utc:new Date().toISOString()};
 assert.ok(!env.adapter.isFallbackAdapter);
 const probe='('+frameProbe+')('+(side==='world')+','+JSON.stringify(names)+')';
 for(const [i,key]of commands.entries()){
   if(!allowed())break;
   if(key){await p.key(key,true);await p.key(key,false);}
   const v=await p.ev(probe);
   if(selected.has(i)){
      await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      try{v.fonts=await fonts(p);}catch(e){v.fontError=e.message;}
      v.composite=pixels(await p.shot());
   }
   out.frames.push(v);
 }
 out.end=new Date().toISOString();
 out.errors=p.errors();
 return out;
}

function offline(){
 for(const seq of [held,all]){
  const oracle=reference(id),mock=()=>{const m={draw:v=>{m.controls=Array.from(v);}};return m;};
  const player=instantiate(compiled);player.init();
  const stateOf=key=>player.state('main.'+key);
  const t=mock(),b=mock(),dt=threeDriver(t,controls,connect,drive),db=babylonDriver(b);
  for(const key of seq){
   const expected=oracle(key),tv=dt(key),bv=db(key);
   assert.deepEqual(t.controls,b.controls);
   assert.deepEqual(tv,bv);
   const state=[...tv.pose,...tv.motion];
   verifyState(state,expected);
   if(key){player.key(key,1);player.key(key,0);}
   player.tick();
   const wlState=names.map(stateOf);
   assert.deepEqual(wlState,state);
   const extra=['history','cursor','filled','elapsed'].map(stateOf);
   verifyExtra(id,state,extra,expected,'world');
   const [ring,j,n]=extra;
   assert.deepEqual(Array.from({length:n},(_,i)=>ring[(j+16-n+i)%16]),tv.samples);
   const before=player.hash();
   for(const width of [1920,3840]){
      player.view(0,width,width*9/16);
      const {hud}=player.drain();
      assert.equal(player.hash(),before);
      const refs=hud.filter(x=>'text'in x).map(x=>x.text);
      assert.deepEqual(refs,[tv.pose[7]?'五次':'三次',tv.pose[4]?'运行':'暂停',
       'k = '+tv.pose[6].toFixed(3)+'     θ = '+tv.motion[0].toFixed(3)+' rad',
       'M  切换规律     ↑↓  刚度     空格  暂停或继续     0  复位','传动比   '+tv.value.toFixed(3),'0','1','2']);
      const lines=hud.filter(x=>x.line).map(x=>x.line.slice(0,4));
      const point=i=>[1230-14*(n-1-i),Math.fround(670-Math.fround(40*tv.samples[i]))];
      const geometry=[[1020,630,1230,630]];
      for(let i=1;i<n;i++)geometry.push([...point(i-1),...point(i)]);
      assert.deepEqual(lines,geometry);
      if(n)assert.deepEqual(hud.at(-1).rect.slice(0,4),[1226,Math.fround(point(n-1)[1]-4),8,8]);
   }
   verifyExtra(id,state,[tv.samples,tv.steps],expected,'three');
  }
  console.log(seq.length,'driver checks');
 }
}
offline();
if(mode==='--capture'){
 globalThis.WebSocket=require('ws');
 assert.ok(folder&&!existsSync(folder)&&allowed());
 mkdirSync(folder);
}
for(const w of [1920,3840]){
 if(mode==='--capture'&&!allowed())break;
 const material=pages(w,true),clean=pages(w,false);
 const trialId={...meta,sequence,inputs:digest(commands),selected:[...selected],w};
 async function visit(open){
  for(const side of sides){
   const header={...trialId,side,page:sha(material[side]),clean:sha(clean[side])};
   assert.notEqual(header.clean,header.page);
   if(side!=='world'){
     for(const html of [material[side],clean[side]]){
       const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
       for(const [,js] of html.matchAll(/<script[^>]*>([^]*?)<\/script>/g))new AsyncFunction(js);
     }
   }
   if(mode==='--offline'){console.log(w,side,header.page);continue;}
   const path=folder+'/'+w+'-'+side+'.json.gz';
   if(mode==='--capture'){
     if(!allowed())return;
     try{
      const out=await open(side,p=>record(p,w,side,header));
      writeFileSync(path,gzipSync(JSON.stringify(out),{level:1}),{flag:'wx'});
      console.log(new Date().toISOString(),w,side,out.frames.length,out.frames[0]?.runs.map(x=>x.s),out.frames[0]?.composite?.all);
     }catch(e){console.error(side,e.message.slice(0,470));}
   }else{
     const out=JSON.parse(gunzipSync(readFileSync(path)));
     assert.deepEqual(out.header,header);assert.equal(out.frames.length,commands.length);assert.deepEqual(out.errors,[]);
   }
  }
 }
 if(mode==='--capture')await session(w,material,visit,process.env.WL_PEER_MODULES);
 else await visit(null);
}
