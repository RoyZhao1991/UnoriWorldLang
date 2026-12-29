// Compare unmodified WL pages independently. The three-engine positive
// control later substitutes shared fragment arithmetic and a depth resolve.
import assert from 'node:assert/strict';
import {join,resolve} from 'node:path';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export const load=(dir,variant,file)=>import(pathToFileURL(join(dir,variant,'tests',file+'.mjs')));
export const widths=[1920,3840];
export function compareResources(before,after,w){
  const nx=Math.ceil(w/32),ny=Math.ceil(w*9/16/32);
  const saved=4*(nx*ny*8*49+(nx+ny+8)*128);
  assert.equal(before.bufferBytes-after.bufferBytes,saved);
  assert.equal(before.textureBytes,after.textureBytes);
  assert.equal(before.liveBuffers-after.liveBuffers,1);
  for(const k of ['liveBytes','peakBytes'])assert.equal(before[k]-after[k],saved);
  assert.equal(before.tileOnlyBytes,after.tileOnlyBytes);
  assert.ok(before.complete&&after.complete);
}
// Positive and negative controls use the same geometry, material arithmetic,
// 112 inputs and postprocessing as native, plus a moving directional light.
// State changes can now switch a surface from self-lit to light-receiving.
async function dynamic(dir,variant,mode){
  const get=f=>load(dir,variant,f);
  const {compile,defaultRead}=await get('../src/compile');
  const {webPage}=await get('../src/web');
  const {validate}=await get('../verify/index');
  const {observeWork,hash}=await get('mesh-relief/build');
  const {resources,observe}=await get('orbit-peer/observe');
  const {ROOT}=await get('util');
  const entry=join(ROOT,'tests/mesh-relief/main.wl');
  let source=defaultRead(entry)
    .replace('glow:result','glow:result,opacity:f.tint.w')
    .replace('dir:vec3(0.0,1.0,0.0),color:vec3(0.0)',
      'dir:vec3(sin(drive),1.0,1.0),color:vec3(lamp)');
  if(mode==='mixed')source=source.replace('    return Surface{normal:n,unlit:true',
    '    if control.w<0.5{return Surface{normal:n,albedo:paint,glow:result,opacity:f.tint.w}}\n    return Surface{normal:n,unlit:true');
  const c=compile(entry,{readFile:p=>resolve(p)===entry?source:defaultRead(p),portable:true,verify:validate});
  assert.ok(!c.meta.noShadowMap);
  assert.match(c.wgsl,/@builtin\(sample_mask\)/);
  const trace=`<script>(${resources})();(${observe})();(${observeWork})();</script>`;
  const world=webPage(c).replace('<head>','<head>'+trace);
  return {pages:{world},info:{mode,source:hash(source),wasm:hash(c.wasm),page:hash(world)}};
}
export async function native(dir,record,mode='native'){
  const reverse=mode==='reverse';
  if(reverse)mode='native';
  assert.ok(['native','moving','mixed'].includes(mode));
  for(const w of reverse?[1920]:widths){
    let baseline;
    for(const variant of reverse?['test','ref']:['ref','test']){
      const {sequence,checkSetup,passes}=await load(dir,variant,'mesh-relief/verify');
      const {build,session,bind,hash,capture,controls}=await load(dir,variant,'mesh-relief/build');
      const {checkMotion}=await load(dir,variant,'industry-orbit/verify');
      const {pages,info}=mode==='native'?build(w,true):await dynamic(dir,variant,mode);
      const file=join(dir,(reverse?'reverse-':'')+mode+'-'+variant+'-'+w+'.json');
      if(record){
        const run={info,sequence,utc:new Date().toISOString(),frames:[],traces:[]};
        await session(w,pages,async open=>open('world',async(p,start)=>{
          const setup=await bind('world',p,w,start);
          Object.assign(run,setup,{bytes:await p.ev('orbitBytes()'),initial:await p.ev('work()')});
          for(const input of sequence){
            run.frames.push(await capture(p,w,input));
            const trace=await p.ev('work()');
            passes(w,'world',trace);run.work??=trace;run.traces.push(hash(trace));
            if(mode!=='native')(run.passes??={})[hash(trace)]=trace;
          }
          run.errors=await p.ev('wl.renderer.errors');
          run.end=new Date().toISOString();
        }),process.env.WL_PEER_MODULES);
        writeFileSync(file,JSON.stringify(run)+'\n',{flag:'wx'});
      }
      const run=JSON.parse(readFileSync(file));
      assert.deepEqual(run.info,info);assert.deepEqual(run.sequence,sequence);
      assert.deepEqual(run.errors,[]);checkSetup('world',run);passes(w,'world',run.work);
      if(mode==='native')assert.deepEqual(run.traces,sequence.map(()=>hash(run.work)));
      else{
        assert.equal(run.traces.length,sequence.length);
        for(const key of run.traces){
          assert.equal(hash(run.passes[key]),key);
          passes(w,'world',run.passes[key]);
        }
      }
      assert.equal(run.frames.length,sequence.length);
      const tick=controls();
      for(const [i,f] of run.frames.entries()){
        assert.deepEqual(checkMotion(f.state),tick(sequence[i]));
        assert.equal(f.coverage,w*w*9/16);
        assert.ok(f.peak>1&&Number.isFinite(f.peak));
        assert.equal(f.hdrFormat,'rg11b10ufloat');assert.equal(f.canvasFormat,'bgra8unorm');
        for(const k of ['hdr','rgba'])assert.match(f[k],/^[0-9a-f]{64}$/);
      }
      console.log(mode,w,variant,run.bytes.liveBytes,hash(run.frames));
      if(baseline){
        const cascade=p=>p.depth?.[0]==='depth32float'&&p.depth[1]===2048&&p.depth[3]===1;
        assert.equal(baseline.initial.filter(cascade).length,3);
        assert.deepEqual(run.initial,baseline.initial);
        assert.deepEqual(run.work,baseline.work);
        if(mode!=='native'){
          let draws=0;
          for(const [i,key] of run.traces.entries()){
            const before=baseline.passes[baseline.traces[i]];
            draws+=before.filter(cascade).flatMap(p=>p.draws).length;
            assert.deepEqual(run.passes[key],before);
          }
          assert.ok(draws>0);console.log(mode,'original shadow draws',draws);
        }
        assert.deepEqual(run.device,baseline.device);
        assert.equal(run.info.source,baseline.info.source);
        if(reverse)compareResources(run.bytes,baseline.bytes,w);
        else compareResources(baseline.bytes,run.bytes,w);
        for(const k of ['state','hdr','rgba']){
          const diffs=run.frames.flatMap((f,i)=>hash(f[k])===hash(baseline.frames[i][k])?[]:[i+1]);
          console.log(mode,'differences',w,k,diffs);
          if(k==='state'||mode!=='native')assert.deepEqual(diffs,[]);
        }
      }else baseline=run;
    }
  }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  assert.ok(['record','audit'].includes(process.argv[2]));
  process.env.WL_PROFILE_CADENCE='64';
  await native(resolve(process.argv[3]),process.argv[2]==='record',process.argv[4]);
}
