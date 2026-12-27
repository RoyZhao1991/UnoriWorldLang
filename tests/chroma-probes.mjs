// Chroma microbenchmarks. No production code or generated program changes
// outside world.wgsl. By default only rebuild and check archived data.
// --run a|b|c 1080|2160 explicitly enables a new browser session.
import assert from 'node:assert/strict';
import {readFileSync,realpathSync} from 'node:fs';
import {createServer} from 'node:http';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {root,sha} from './engine-queue.mjs';
import {webPage} from '../src/web.mjs';
import {customSectionHeader} from '../src/wasm.mjs';

const read=p=>readFileSync(new URL('evidence/'+p,root),'utf8');
const times=[.123,1.9,3.87,.2,.5,.04166667,1.25,1.46,2.96,-.9,10.3,1234.055];
const orders={
  a:['base','flat','pack','guard','guard','pack','flat','base'],
  b:['base','pair','pairId','pairGuard','pairGuard','pairId','pair','base'],
  c:['base','pair','pair','base','pair','base','base','pair']
};

// Import only the benchmark's WL builder. The original driver remains
// intact. Stop before the other engines' setup, launch and network code.
const driver=pathToFileURL(realpathSync(new URL('tests/compare-engines.mjs',root)));
const parts=readFileSync(driver,'utf8').split('const setup=async function');
assert.equal(parts.length,2);
const code=parts[0].replace('const html=webPage(c);','current=c;const html=webPage(c);')
  .replace('const wlGPU=', 'let current;const wlGPU=')+'\nexport {wlGPU,current,count};';
async function source(h){
  for(const k of ['PROFILE','WL_OPT','WL_IDENTITY','WL_TRANSIENT','WL_VARYING','WL_PACK_STATIC','SAMPLES'])
    delete process.env[k];
  process.env.WL_CHROMA='1';
  process.env.DENSE=String(h/540);
  const script=driver.href+'?height='+h;
  const hook=registerHooks({load(url,ctx,next){
    return url===script?{format:'module',source:code,shortCircuit:true}:next(url,ctx);
  }});
  try{return await import(script);}finally{hook.deregister();}
}

// The direct path uses one material. Each visible index selects a packed
// record of two f32s. A vec2f has the same stride as those two scalars.
// Unused general mesh entries still have to type-check in the module.
function candidate(key,original){
  let s=original;
  const marker='struct DisplayVertex_';
  assert.equal(s.split(marker).length,2);
  let tail=s.slice(s.indexOf(marker));
  if(['pair','pairId','pairGuard'].includes(key)){
    s=s.replace('morph: array<f32>','morph: array<vec2f>')
      .replace('morph[v.ii]','morph[v.ii/2u][v.ii%2u]');
    tail=tail.replace('let base=visible[id]*2u;', 'let pairStorage=morph[visible[id]];')
      .replaceAll('morph[base+0u],morph[base+1u]', 'pairStorage');
    if(key!=='pair'){
      const identity='rot(vec4f(bitcast<f32>(0u),bitcast<f32>(0u),bitcast<f32>(0u),bitcast<f32>(1065353216u)),local*';
      assert.ok(tail.includes(identity));
      tail=tail.replace(identity,'(local*');
    }
  }
  if(key==='guard'||key==='pairGuard'){
    tail=tail.replace('  let rgb=select',
      '  if(all((c==vec3f(0.))|(c==vec3f(1.)))){return vec4f(c,1.);}\n  let rgb=select');
  }
  if(key==='flat'||key==='pack'){
    // Only this input program has been checked for instance-constant
    // binary channels. These substitutions cannot apply to general RGB.
    tail=tail.replace(/  let rgb=select[^\n]*\n/,'').replace('return vec4f(rgb,1.0)','return vec4f(c,1.0)')
      .replaceAll('@location(5)','@location(5) @interpolate(flat)');
    if(key==='pack'){
      tail=tail.replace('attr:vec4f','attr:u32').replace('attributeValue:vec4f','attributeValue:u32')
        .replace(/project\(p\),(.+)\);/,'project(p),pack4x8unorm($1));')
        .replace('saturate(attributeValue.xyz)','unpack4x8unorm(attributeValue).xyz');
    }
  }
  return s.slice(0,s.indexOf(marker))+tail;
}
function page(key,c){
  const name='world.wgsl',raw=Buffer.from(c.wgsl),next=Buffer.from(candidate(key,c.wgsl));
  const record=Buffer.concat([customSectionHeader(name,raw.length),raw]);
  function rewrite(wasm){
    const b=Buffer.from(wasm),i=b.indexOf(record);
    assert.ok(i>0&&i===b.lastIndexOf(record));
    const result=Buffer.concat([b.subarray(0,i),customSectionHeader(name,next.length),next,b.subarray(i+record.length)]);
    assert.ok(WebAssembly.validate(result));
    return result;
  }
  return webPage({...c,wasm:rewrite(c.wasm),streaming:c.streaming&&(()=>{
    const p=c.streaming();
    return {...p,wasm:rewrite(p.wasm)};
  })});
}
async function build(h){
  assert.ok(h===1080||h===2160);
  const {current:c,wlGPU,count}=await source(h);
  const ref=JSON.parse(read('chroma/'+(h===1080?'1080e':'4ke')+'.json'));
  assert.equal(ref.rounds.length,6);
  for(const round of ref.rounds)assert.equal(sha(wlGPU),round.builds.worldGPU);
  assert.equal(count,3840*(h/540)**2);
  assert.deepEqual(c.report.direct.staticFields,[0,1]);
  assert.equal(c.report.direct.gpuBytesPerStatic,8);
  assert.equal(c.meta.output,'direct');
  const keys=[...new Set(Object.values(orders).flat())];
  const pages=Object.fromEntries(keys.map(k=>[k,k==='base'?wlGPU:page(k,c)]));
  assert.equal(new Set(Object.values(pages).map(sha)).size,7);
  return {pages,count};
}

// The browser function is retained verbatim from the measured prototype.
// The four timed blocks reuse the same 128 inputs. Only the wait changes.
async function run(times){
 const q=wl.renderer.device.queue;
 const draw=t=>{wl.io.write({seconds:t});wl.step(1);if(!wl.frame(0))throw Error('not drawn');};
 const rows=[];
 for(let j=1;j<=60;j++)draw(j*.057);
 await q.onSubmittedWorkDone();
 for(const group of [1,16,16,1]){
  for(let j=0;j<16;j++)draw(j*.051);
  await q.onSubmittedWorkDone();
  let values=[];
  for(let j=0;j<128;j+=group){
   const st=performance.now();
   for(let k=0;k<group;k++)draw((j+k+1)*.047);
   await q.onSubmittedWorkDone();
   values.push((performance.now()-st)/group);
  }
  rows.push({group,values});
 }
 const frames=[];
 for(const t of times){
  wl.io.write({seconds:t});wl.step(1);
  const rgba=await wl.pixels(0);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba)),n=>n.toString(16).padStart(2,'0')).join('');
  frames.push([t,rgba.length,digest]);
 }
 return {rows,frames,stats:wl.stats(),info:wl.renderer.info,errors:wl.renderer.errors};
}
function checkPage(r,{pages,count},h,images){
  assert.equal(r.h,h);
  assert.equal(r.sha,sha(pages[r.k]));
  assert.equal(r.info.fallback,false);
  assert.equal(r.stats.draws,1);
  assert.equal(r.stats.triangles,count*12);
  assert.equal(r.stats.dynamic,0);
  assert.deepEqual(r.stats.views,[{instances:count,triangles:count*12,draws:1,nodes:1}]);
  assert.deepEqual(r.diffs,[]);
  assert.deepEqual(r.errors,[]);
  assert.deepEqual(r.rows.map(o=>[o.group,o.values.length]),[[1,128],[16,8],[16,8],[1,128]]);
  assert.deepEqual(r.frames.map(f=>f[0]),times);
  assert.equal(new Set(r.frames.map(f=>f[2])).size,times.length);
  for(const [,n,digest] of r.frames){
    assert.equal(n,h*h*16/9*4);
    assert.match(digest,/^[a-f0-9]{64}$/);
  }
  assert.deepEqual(r.frames,images);
}
function stats(values){
  const a=values.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(n&&a.every(x=>Number.isFinite(x)&&x>0));
  return [n,(a[(n-1)>>1]+a[n>>1])/2,a[Math.ceil(.95*n)-1],a[Math.ceil(.99*n)-1]];
}
async function capture(name,h){
  assert.ok(Object.hasOwn(orders,name));
  const w=h*16/9,compiled=await build(h),{pages}=compiled;
  const srv=createServer((req,res)=>{
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp');
    res.setHeader('content-type','text/html; charset=utf-8');
    const key=req.url.split('?')[0].slice(1);
    res.end(Object.hasOwn(pages,key)?pages[key]:'');
  });
  const b=await launch({width:w,height:h,developer:false});
  let ref;
  try{
    await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));
    for(const k of orders[name]){
      const p=await b.page('http://127.0.0.1:'+srv.address().port+'/'+k+'?manual=1&quality=native&size='+w+'x'+h);
      try{
        await p.ready(30000);
        const r=await p.ev('('+run+')('+JSON.stringify(times)+')',120000);
        assert.deepEqual(p.errors(),[]);
        ref??=r.frames;
        const diffs=r.frames.filter(([,l,v],i)=>l!==w*h*4||v!==ref[i][2]);
        const record={h,k,sha:sha(pages[k]),diffs,...r};
        console.log(JSON.stringify(record));
        checkPage(record,compiled,h,ref);
        for(const row of r.rows)stats(row.values);
      }finally{await p.close();}
    }
  }finally{await b.close();srv.close();srv.closeAllConnections();}
}
async function audit(){
  const summary=[];
  for(const h of [1080,2160]){
    const compiled=await build(h);
    let images;
    for(const [name,order] of Object.entries(orders)){
      const runs=read('chroma-probes/'+name+h+'.jsonl').trim().split('\n').map(x=>JSON.parse(x));
      assert.deepEqual(runs.map(r=>r.k),order);
      for(const r of runs){
        assert.deepEqual(r.info,{vendor:'apple',architecture:'metal-3',description:'',fallback:false});
        images??=r.frames;
        checkPage(r,compiled,h,images);
      }
      for(const k of new Set(order)){
        const result={h,name,k};
        for(const g of [1,16]){
          const group=runs.filter(r=>r.k===k).flatMap(r=>r.rows.filter(o=>o.group===g).flatMap(o=>o.values));
          result[g]=stats(group);
        }
        summary.push(result);
      }
    }
  }
  assert.deepEqual(summary,JSON.parse(read('chroma-probes/summary.json')));
  console.log(JSON.stringify(summary,null,2));
}
if(process.argv[2]==='--run'){
  assert.equal(process.argv.length,5);
  await capture(process.argv[3],Number(process.argv[4]));
}else{
  assert.equal(process.argv.length,2);
  await audit();
}
