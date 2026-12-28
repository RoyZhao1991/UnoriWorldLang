import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {ROOT} from '../util.mjs';
import {digest} from '../scatter-beam.mjs';
import {observe} from '../orbit-peer/observe.mjs';
import {babylon} from '../orbit-peer/babylon.mjs';
import {session as host} from '../orbit-peer/host.mjs';
import {connect,drive} from '../equation-orbit/babylon-drive.mjs';
import {bind,session,build,sequence} from '../industry-orbit/build.mjs';
import {quality,checkSetup} from '../industry-orbit/verify.mjs';
import {install,trace} from './probe.mjs';

export const ids=['world','babylon','three'];
export const hash=x=>digest(JSON.stringify(x));
const source=readFileSync(new URL('../equation-orbit/shared.wgsl',import.meta.url),'utf8');
const read=(peer,stage,w)=>JSON.parse(readFileSync(join(ROOT,'evidence/industry-current',peer,stage+'-'+w+'.json')));

export async function fixture(w){
  const {data}=await quality(join(ROOT,'evidence/industry-current/three'),w,false);
  const baseline=read('babylon','quality',w);
  assert.deepEqual(baseline.keys,sequence);
  assert.equal(baseline.version,'8.30.0');
  const {world}=data;
  for(const other of [baseline.world,baseline.babylon]){
    assert.deepEqual(other.device,world.device);
    assert.deepEqual(other.frames,world.frames);
    assert.equal(other.samples,4);
  }
  // Recreate the equation-orbit cadence baseline HTML, then verify it
  // byte-for-byte against the archived uninstrumented timing page.
  const {pages,info}=build(w,false);
  pages.babylon='<!doctype html><html><head><style>body{margin:0}canvas{display:block}</style></head>\n'+
    '<body><canvas width="'+w+'" height="'+w*9/16+'"></canvas>\n'+
    '<script type="module">window.start=async()=> ('+connect+')(await ('+babylon+')('+w+','+w*9/16+','+
    JSON.stringify(source)+'),'+drive+')</script></body></html>';
  const timings={};
  for(const id of ['babylon','three']){
    const {header}=read(id,'times',w);
    assert.equal(header.info.world,info.world);
    assert.equal(header.info[id],digest(pages[id]));
    assert.equal(header.quality,hash(world.frames));
    timings[id]=hash(header);
  }
  const page=(id,check)=>pages[id].replace('<head>','<head><script>('+
    install+')();'+(check?'('+observe+')();':'')+'</script>');
  const header={w,h:9*w/16,sequence,timings,reference:hash([data,baseline]),probe:digest(trace.toString()),
    pages:ids.map(id=>[id,digest(page(id,true)),digest(page(id,false))])};
  return {w,header,page,world,setup:{world,three:data.three,babylon:baseline.babylon}};
}

export async function visit(f,id,check){
  const {w}=f;
  let run;
  const serve=id==='babylon'?host:session;
  await serve(w,{[id]:f.page(id,check)},async open=>{
    await open(id,async(p,start)=>{
      const setup=await bind(id,p,w,start);
      checkSetup(id,setup);
      const raw=await p.ev('('+trace+')(...'+JSON.stringify([sequence,check,w])+')',180000);
      const {frames,work,states,ns,request}=raw;
      assert.deepEqual(states,f.world.frames.map(frame=>frame.state));
      if(check)assert.deepEqual(frames,f.world.frames);
      else assert.deepEqual(frames,[]);
      for(const row of work)assert.deepEqual(row.passes,f.world.passes);
      run={id,device:setup.device,features:setup.features,request,states:hash(states),frames:hash(frames),
        rendered:work.length,work:work[0],submits:work.map(row=>row.submits),ns};
      for(const row of work)assert.deepEqual(row.attachments,run.work.attachments);
    });
  },process.env.WL_PEER_MODULES);
  return run;
}
