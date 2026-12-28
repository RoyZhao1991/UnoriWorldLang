// node tests/equation/field.mjs --cpu
// node tests/equation/field.mjs --measure NEW-DIR 320 1920 3840
// node tests/equation/field.mjs --audit DIR 320 1920 3840
// Quality probes only. Readbacks, DOM inspection and physical checks must
// stay outside any timing run. The compiled HTML is used byte-for-byte.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {compile,separateRecords} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {instantiate} from '../../wl.mjs';
import {launch} from '../browser.mjs';
import {digest} from '../scatter-beam.mjs';
import {observe} from '../orbit-peer/observe.mjs';
import {ROOT} from '../util.mjs';

export const entry=join(ROOT,'examples/equation-field/main.wl');
export const count=256*48;
export const keys=['live','hud','frame','zoom','wind','pole'];
// Real mouse positions are integral at all requested native extents.
export const sequence=[
 {name:'opening',ticks:0},{name:'first'},{name:'wave',ticks:54},
 {name:'apply',pointer:[1,.3125,.35]},{name:'drag',pointer:[0,.6875,.45]},
 {name:'pause',key:'Space'},{name:'pull',pointer:[0,.575,.75]},
 {name:'release',pointer:[2,.575,.75]},{name:'metal',key:'KeyC'},
 {name:'force',key:'KeyW'},{name:'zoom',wheel:3},{name:'clean',key:'KeyH'},
 {name:'resume',key:'Space'},{name:'crest',ticks:91},{name:'reset',key:'KeyR'}
];
export function build(grouped){
 const t=performance.now();
 const c=compile(entry,{portable:true,verify:validate,[separateRecords]:!grouped});
 assert.deepEqual(c.diags.json(),[]);
 assert.ok(c.proof.ok&&!c.meta.universe.adaptive);
 assert.equal(c.meta.nStatic,count);
 assert.deepEqual(c.meta.cells.map(x=>x.name),['scales']);
 assert.equal(c.meta.motion.cells.displaced,1);
 assert.equal(c.meta.meshes[0].lods[0][1],24);
 assert.deepEqual(c.report.equations.map(e=>[e.name,e.dimension,e.strategy]),[['balance',2,'newton']]);
 const [job]=c.meta.compute.jobs;
 assert.deepEqual(c.meta.compute.jobs.map(j=>[j.name,j.rate,j.target,j.reads]),[['bend','frame','scales',['drive','magnet']]]);
 const records=job.records??1,groups=job.groups??count*2/64;
 assert.equal(records,grouped?2:1);
 assert.equal(groups,grouped?192:384);
 const page=webPage(c),compileMs=performance.now()-t;
 const info={source:digest(readFileSync(entry)),wasm:digest(c.wasm),kernel:digest(job.code),
  raster:digest(c.wgsl),page:digest(page),records,groups,triangles:count*8};
 return {c,page,compileMs,info};
}
export function states(c,w){
 const p=instantiate(c),h=w*9/16;p.init();
 return sequence.map(({pointer,wheel,key,ticks=1})=>{
  if(pointer){
   const [type,x,y]=pointer;
   p.pointer(type,(x-.5)*2*w/h,1-2*y,0,0,0);
  }
  if(wheel)p.pointer(3,0,0,0,wheel,0);
  if(key){p.key(key,1);p.key(key,0);}
  for(let i=0;i<ticks;i++)p.tick();
  p.view(0,w,h);
  const state=Object.fromEntries(keys.map(k=>[k,p.state('main.'+k)]));
  const hud=p.drain().hud.map(x=>x.text);
  return JSON.parse(JSON.stringify({state,hud}));
 });
}

// Binary64 reference. Each strictly monotone scalar cubic has a closed
// hyperbolic inverse. Alternating the two inverses contracts by at most
// (0.18/1.18)^2 per pair. No generated jet or Newton step is used here.
const inv=(c,b)=>{
 const m=Math.sqrt(1.18/(3*c));
 return 2*m*Math.sinh(Math.asinh(1.5*b/(1.18*m))/3);
};
function reference(i,{wind:[t,gain],pole:[px,py,active]}){
 const row=i>>8,s=(row+.5)/48;
 const a=((i&255)+.5*(row&1))*Math.PI/128+.45*s+.12*Math.sin(4*s+.35*t);
 const ca=Math.cos(a),sa=Math.sin(a);
 const wave=Math.sin(3*a-4.3*s-1.7*t),turn=Math.cos(5*a+8*s+.95*t);
 const r=(.79+2.35*s)*(1+.039*wave),x=1.36*r*ca,y=.96*r*sa;
 const pull=active/(1+2.3*((x-px)**2+(y-py)**2));
 const fx=(.91*wave+.28*turn)*gain+1.85*pull;
 const fy=(.68*Math.cos(2*a-12*s+1.1*t)+.23*Math.sin(6*a-2*s-.7*t))*gain-1.04*pull;
 let u=0,v=0;
 for(let j=0;j<10;j++){u=inv(.4,fx+.18*v);v=inv(.28,fy+.18*u);}
 assert.ok(Math.abs(.4*u**3+1.18*u-.18*v-fx)<1e-12&&Math.abs(.28*v**3+1.18*v-.18*u-fy)<1e-12);
 const norm=Math.hypot(u,v,1);
 const energy=.59*(u*u+v*v)-.18*u*v+.1*u**4+.07*v**4;
 const h=.39*wave+.16*turn+.28*u-.12*v+.22*pull;
 return {ca,sa,fx,fy,wanted:[x,y,h,a+.38*v,(ca*u-sa*v)/norm,(sa*u+ca*v)/norm,1/norm,energy]};
}
const limits={hinge:3e-5,normal:2e-5,energy:4e-5,unit:1e-6,torque:4e-5};
function errors(row,ref){
 const {ca,sa,fx,fy,wanted}=ref;
 const [nx,ny,nz,e]=row.slice(4);
 assert.ok(row.every(Number.isFinite)&&nz>0&&e>=0,'unresolved mount '+row);
 const u=(ca*nx+sa*ny)/nz,v=(ca*ny-sa*nx)/nz;
 const delta=wanted.map((value,k)=>Math.abs(value-row[k]));
 return {hinge:Math.max(...delta.slice(0,4)),normal:Math.max(...delta.slice(4,7)),energy:delta[7],
  unit:Math.abs(Math.hypot(nx,ny,nz)-1),
  torque:Math.max(Math.abs(.4*u**3+1.18*u-.18*v-fx),Math.abs(.28*v**3+1.18*v-.18*u-fy))};
}
function inspect(data,state){
 assert.equal(data.length,8*count);
 const worst={},max={};
 for(let i=0;i<count;i++){
  const row=data.subarray(i*8,i*8+8);
  const err=errors(row,reference(i,state));
  for(const k in err)if(max[k]===undefined||err[k]>max[k]){
   max[k]=err[k];worst[k]={i,row:[...row]};
  }
 }
 const result={digest:digest(data),count,max,worst};
 auditPhysics(result,state);
 return result;
}
function auditPhysics({count:n,max,worst,digest:hash},state){
 assert.match(hash,/^[0-9a-f]{64}$/);
 assert.equal(n,count);
 for(const k in limits){
  const {i,row}=worst[k];
  assert.ok(i>=0&&i<count&&row.length===8);
  assert.equal(errors(row,reference(i,state))[k],max[k]);
  assert.ok(max[k]<limits[k],JSON.stringify({k,max,i,row,state}));
 }
}
// Just the physical witnesses for the maxima are kept. The live probe checks
// every mount. Replaying all its words requires another --measure run.
async function capture(ticks,w,keys){
 const g=wl.world.compute,before=g.stats.dispatches;
 if(wl.step(ticks)||!wl.frame(0))throw Error('render failed');
 const image=await readOrbit(wl.renderer.device,w,w*9/16);
 const rows=await g.read('scales');
 const raw=new Uint8Array(rows.buffer,rows.byteOffset,rows.byteLength).toBase64();
 if(wl.lost||wl.trap||wl.renderer.errors.length||g.stats.dispatches-before!==1)throw Error('invalid frame');
 const hud=Array.from(document.querySelectorAll('#hud text'),n=>n.textContent);
 const state=Object.fromEntries(keys.map(k=>[k,wl.state('main.'+k)]));
 return {image,raw,state,hud,stats:wl.stats(),samples:orbitSamples};
}
export async function input(tab,event,w){
 const {key,pointer,wheel}=event;
 if(key){await tab.key(key,true);await tab.key(key,false);}
 if(pointer){
  const [type,x,y]=pointer;
  await tab.mouse(['mouseMoved','mousePressed','mouseReleased'][type],x*w,y*w*9/16,
   {button:'left',buttons:type===2?0:1,clickCount:type?1:0});
 }
 if(wheel){
  await tab.mouse('mouseWheel',w/2,w*9/32,{deltaX:0,deltaY:100*wheel});
  await tab.ev('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))');
 }
}
async function probe(browser,id,model,folder,w){
 const file=join(folder,id+'.html');
 const p=await browser.page('about:blank');
 try{
  await p.cdp('Page.addScriptToEvaluateOnNewDocument',{source:'('+observe+')()'});
  const url=pathToFileURL(file).href+'?manual=1&quality=native&size='+w+'x'+w*9/16;
  await p.cdp('Page.navigate',{url});await p.ready(60000);
  const setup=await p.ev('({adapter:wl.world.metrics().adapter,agent:navigator.userAgent,storage:wl.world.compute.stats.bytes})');
  assert.ok(!setup.adapter.fallback);
  const frames=[],expect=states(model.c,w);
  for(const [i,event] of sequence.entries()){
   await input(p,event,w);
   const {raw,state,hud,...frame}=await p.ev('('+capture+')('+(event.ticks??1)+','+w+','+JSON.stringify(keys)+')',60000);
   assert.deepEqual({state,hud},expect[i],event.name);
   const data=Uint8Array.from(Buffer.from(raw,'base64'));
   const physics=inspect(new Float32Array(data.buffer),state);
   frames.push({...frame,state,hud,physics});
   if(w===1280&&id==='grouped'&&['opening','pull','clean'].includes(event.name))
    await p.shot(join(folder,event.name+'-'+w+'.png'));
  }
  assert.deepEqual(p.errors(),[]);
  return {setup,frames};
 }catch(e){console.error(p.errors().slice(0,3));throw e;}
 finally{await p.close();}
}
function audit(data,header,expected){
 assert.deepEqual(data.header,header);
 const {w}=header,a=data.ungrouped,b=data.grouped;
 assert.deepEqual(a.setup,b.setup);assert.ok(!a.setup.adapter.fallback);
 const changes=[];
 for(const model of [a,b]){
  assert.equal(model.frames.length,sequence.length);
  for(const [i,{state,hud,image,physics,stats,samples}] of model.frames.entries()){
   assert.deepEqual({state,hud},expected[i]);
   assert.equal(samples,4);
   assert.equal(image.hdrFormat,'rg11b10ufloat');
   assert.equal(image.coverage,w*w*9/16);
   assert.ok(image.peak>1&&Number.isFinite(image.peak));
   assert.ok(stats.views.some(v=>v.instances===count&&v.triangles===8*count));
   auditPhysics(physics,state);
  }
 }
 const rows=a.frames;
 for(const [i,f] of rows.entries()){
  const g=b.frames[i],mismatch=[];
  for(const k of ['hdr','rgba'])if(f.image[k]!==g.image[k])mismatch.push(k);
  if(f.physics.digest!==g.physics.digest)mismatch.push('storage');
  if(mismatch.length)changes.push([sequence[i].name,mismatch]);
 }
 assert.deepEqual(rows[0].state,rows.at(-1).state);
 assert.equal(rows[0].physics.digest,rows.at(-1).physics.digest);
 assert.notEqual(rows[5].physics.digest,rows[6].physics.digest);
 assert.equal(rows[7].physics.digest,rows[8].physics.digest);
 assert.notEqual(rows[7].image.hdr,rows[8].image.hdr);
 assert.notEqual(rows[8].physics.digest,rows[9].physics.digest);
 assert.notEqual(rows[9].image.rgba,rows[10].image.rgba);
 assert.ok(new Set(rows.map(f=>f.image.hdr)).size>=10);
 console.log(w,JSON.stringify({frames:rows.length,mounts:rows.length*count,changes,
  peaks:Object.fromEntries(Object.keys(limits).map(k=>[k,Math.max(...rows.map(f=>f.physics.max[k]))]))}));
 assert.deepEqual(changes,[]);
}
async function main(){
 const [mode='--cpu',destination,...sizes]=process.argv.slice(2);
 assert.ok(['--cpu','--measure','--audit'].includes(mode));
 const models={ungrouped:build(false),grouped:build(true)};
 const info=Object.fromEntries(Object.entries(models).map(([id,m])=>[id,m.info]));
 assert.equal(info.grouped.raster,info.ungrouped.raster);
 assert.notEqual(info.grouped.kernel,info.ungrouped.kernel);
 const widths=sizes.length?sizes.map(Number):[320];
 if(mode==='--measure'){
  mkdirSync(resolve(destination),{recursive:true});
  for(const [id,m] of Object.entries(models)){
   const file=join(destination,id+'.html');
   if(existsSync(file))assert.equal(digest(readFileSync(file)),m.info.page);
   else writeFileSync(file,m.page,{flag:'wx'});
  }
 }
 for(const w of widths){
  const expected=states(models.ungrouped.c,w);
  assert.deepEqual(expected,states(models.grouped.c,w));
  const header={w,sequence,count,info};
  if(mode==='--cpu'){
   let maxEnergy=0;
   for(const {state} of expected)for(let i=0;i<count;i++)maxEnergy=Math.max(maxEnergy,reference(i,state).wanted[7]);
   console.log(JSON.stringify({info,states:expected.length,mounts:count*expected.length,maxEnergy}));
   continue;
  }
  const file=join(destination,'quality-'+w+'.json');
  if(mode==='--measure'){
   assert.ok(!existsSync(file),'use a new directory');
   const browser=await launch({width:w,height:w*9/16,developer:false});
   const data={header,utc:new Date().toISOString()};
   try{
    for(const [id,m] of Object.entries(models))data[id]=await probe(browser,id,m,destination,w);
   }finally{await browser.close();}
   writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  }
  audit(JSON.parse(readFileSync(file)),header,expected);
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
