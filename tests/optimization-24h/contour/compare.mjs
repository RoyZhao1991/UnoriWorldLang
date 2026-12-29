// Isolated mask benchmark. Capture display metrics exactly once on the
// offline WL page. No screenshot, recording, DOM or GPU work in timed spans.
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync as read,writeFileSync as write,unlinkSync} from 'node:fs';
import assert from 'node:assert/strict';
import {launch,page,hash,save,environment} from '../glyph/tools.mjs';
import {root,profile,kernels} from './kernels.mjs';
const live=read(join(root,'next-faces.html'),'utf8');
const marker='const attributes=profile(mask,w,h,out.points,out.grid';
assert.equal(live.split(marker).length,2);
assert.ok(live.includes(kernels[0]));
const html=live.replace(marker,'window.specimens.push({mask,w,h,points:out.points,bounds,total,side});'+marker);
const meta={utc:new Date().toISOString(),source:hash(live),profile:hash(profile),kernels:kernels.map(x=>hash(x))};
async function acquire(){
  window.specimens=[];
  window.Worker=undefined;
  const raf=()=>new Promise(r=>requestAnimationFrame(r));
  while(!window.wl?.ready)await raf();
  await document.fonts.ready;
  const sample=i=>{
    const value=wl.io.imprint('letters');
    if(value.status!==1||wl.trap||wl.lost||wl.io.diagnose().length||window.specimens.length!==i+1)
      throw Error(JSON.stringify([value,i,window.specimens.length]));
    Object.assign(window.specimens[i],{text:value.text,chapter:wl.io.state().chapter});
  };
  sample(0);
  for(let i=1;i<12;i++){
    if(i===6){
      const {generation,branch,revision}=wl.io.state();
      const res=wl.io.command({generation,branch,revision,id:'other',source:'user',
        expires:Date.now()+30000,action:'jump',key:'second'});
      if(res.status!=='applied')throw Error(res.reason);
    }else{
      const k=wl.prog.meta.keys.KeyD;
      wl.push('key',k,1);wl.push('key',k,0);
    }
    wl.step(1);wl.frame(0);
    await wl.renderer.device.queue.onSubmittedWorkDone();sample(i);
  }
  const keys=new Set(specimens.map(s=>s.text+'/'+s.chapter));
  if(keys.size!==12)throw Error(Array.from(keys));
  return specimens.map(({text,chapter,w,h,points,side})=>({text,chapter,w,h,n:points.length/4,side}));
}
async function sweep(profile,kernels,rounds){
  const load=Function('inkProgram',profile+'; return [inkProfile,()=>!!inkSweep];');
  const js=load(undefined)[0],pair=kernels.map(loadOne);
  function loadOne(program){return load(program)}
  const order=n=>[0,1,3,2].map(t=>(n+t)&3);
  const cases=[],count=specimens.length;
  const digest=async array=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',array)),
    x=>x.toString(16).padStart(2,'0')).join('');
  const eq=(lhs,rhs)=>{
    const a=new Uint32Array(lhs.buffer),b=new Uint32Array(rhs.buffer);
    if(a.length!==b.length)throw Error('length');
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])throw Error('mismatch '+i+' '+a[i]+' '+b[i]);
  };
  const grid=specimens.map(s=>new Float32Array(s.side*s.side));
  function run(fn,i,field=grid[i]){
    const {mask,w,h,points,bounds,total}=specimens[i];
    return fn(mask,w,h,points,field,bounds,total,true);
  }
  for(let i=0;i<count;i++){
    const ref=new Float32Array(grid[i].length),out=run(js,i,ref);
    const s=specimens[i];
    const cold=[];
    for(const which of order(i)){
      const begin=performance.now();
      const [fn,used]=load(kernels[which]),now=run(fn,i);
      cold[which]=performance.now()-begin;
      if(!used())throw Error('skipped accelerator '+i+' '+s.w+'x'+s.h);
      eq(out,now);eq(ref,grid[i]);
      eq(out,run(pair[which][0],i));eq(ref,grid[i]);
    }
    cases.push({cold,rgba:await digest(s.mask),points:await digest(s.points),profile:await digest(out),
      field:await digest(ref),floats:out.length+ref.length});
  }
  const runs=[],warmed=[0,0,0,0],sum=[0,0,0,0];
  for(let round=-2;round<rounds;round++){
    for(let k=0;k<count;k++){
      const i=(k*5+(round+2)*7)%count;
      const ms=[];
      for(const id of order(i+round)){
        const fn=pair[id][0],start=performance.now();
        const output=run(fn,i);
        ms[id]=performance.now()-start;
        sum[id]+=output[(k+round+2)*4]+grid[i][k*3];
        if(round<0)warmed[id]++;
      }
      if(round>=0)runs.push({round,i,ms});
    }
  }
  if(new Set(sum).size!==1)throw Error('output differs');
  return {warmed,cases,runs,sum};
}
const out=process.argv[2],rounds=Number(process.env.WL_ROUNDS??8),widths=process.argv.slice(3).map(Number);
assert.ok(out&&Number.isInteger(rounds)&&rounds>0&&rounds%4===0&&widths.length);
const data={meta,rounds,pages:[]};
for(const width of widths){
  const dest=join(root,'local-'+process.pid+'.html');
  const b=await launch({width,height:width*9/16,developer:false});
  let created=false;
  try{
    write(dest,html,{flag:'wx'});created=true;
    const p=await page(b,pathToFileURL(dest).href+'?manual=1&quality=native','window.done=('+acquire+')();');
    const masks=await p.ev('done',45000);
    const info=await environment(p,width);
    console.log(width,JSON.stringify(masks.map(m=>[m.text,m.w,m.h])));
    const result=await p.ev('('+sweep+')('+[JSON.stringify(profile),JSON.stringify(kernels),rounds].join(',')+')',120000);
    assert.deepEqual(p.errors(),[]);
    const totals=result.runs.reduce((a,r)=>a.map((v,i)=>v+r.ms[i]),[0,0,0,0]);
    console.log(width,'MS',totals,'base/combined',totals[0]/totals[3]);
    data.pages.push({info,masks,result});
  }finally{await b.close();if(created)unlinkSync(dest);}
}
save(out,data);
