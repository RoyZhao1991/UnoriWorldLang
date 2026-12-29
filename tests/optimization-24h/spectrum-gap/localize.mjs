// Four modes: unmodified pages, diagnostic sidecar, single isolated visits,
// and supplementary distance-resolve positive control. No timing claims.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {dynamic,load} from './changed.mjs';
import {install,localization} from './stage-observe.mjs';
const root=fileURLToPath(new URL('./',import.meta.url));
const [action,suite='main']=process.argv.slice(2);
assert.ok(['check','audit','record'].includes(action));
assert.match(suite,/^[a-z]+$/);
const directory=join(root,'diagnostic-'+suite);
const read=path=>JSON.parse(readFileSync(path));
process.env.WL_PROFILE_CADENCE='64';
const get=(file,key='ref')=>load(root,key,file);
const {passes,sequence,compare,checkSetup}=await get('mesh-relief/verify');
const {session,capture,bind,controls,hash}=await get('mesh-relief/build');
const {checkMotion}=await get('industry-orbit/verify');
const {execFileSync}=await import('node:child_process');
const expected={
  ref:read(join(root,'mirror/mixed-ref-1920.json')),
  test:read(join(root,'mirror/mixed-test-1920.json')),
  other:read(join(root,'mixed-ref-1920.json'))
};
const kind=['mixed','native','resolved'];
const cache=new Map();
async function inputs(mode,key,w){
  const name=[mode,key,w].join('/');
  if(!cache.has(name)){
    const b=await get('mesh-relief/build',key);
    const scene=mode==='mixed'?await dynamic(root,key,mode):mode==='native'?b.build(w,true):(await get('relief-cold/distance',key)).resolved(w,true);
    if(mode==='mixed')assert.equal(hash(scene.pages.world),expected[key].info.page);
    cache.set(name,scene);
  }
  return cache.get(name);
}
async function task(job){
  const {mode,ids,probe,w,length}=job;
  const pages={},signatures=[];
  for(const key of ids){
    const {pages:original,info}=await inputs(mode,key,w);
    const script='<script>('+install+')();</script>';
    const page=probe?original.world.replace('</head>',script+'</head>'):original.world;
    assert.equal(page===original.world,!probe);
    pages[key]=page;
    signatures.push({key,original:hash(original.world),page:hash(page),info:hash(info)});
  }
  const header={...job,signatures,sequence:sequence.slice(0,length),compare:hash(compare.toString()),localization:hash(localization.toString())};
  return {header,pages};
}
const jobs=[];
function add(mode,probe,length,rounds,single=false,w=1920){
  for(let r=0;r<rounds;r++){
    const ids=r%2?['test','ref']:['ref','test'];
    if(single)for(const id of ids)jobs.push({mode,probe,length,w,ids:[id]});
    else jobs.push({mode,probe,length,w,ids});
  }
}
if(suite==='smoke'){
  add('mixed',true,4,1);
}else if(suite==='main'){
  add('mixed',false,4,2,true);
  add('mixed',false,4,2);
  add('mixed',true,4,2);
  add('native',true,18,2);
  add('resolved',true,4,1);
  add('mixed',false,4,2,true);
  add('mixed',true,6,4);
  add('mixed',true,4,2,false,3840);
  add('native',false,35,2);
  add('native',true,35,2);
  add('mixed',false,18,2);
  add('resolved',true,18,1);
  add('mixed',true,12,8);
}else if(suite==='plain'){
  add('mixed',false,5,3,true);
  add('mixed',false,8,5);
  add('native',false,35,3);
}else if(suite==='probe'){
  add('mixed',true,5,6);
  add('native',true,35,4);
  add('resolved',true,10,2);
}else if(suite==='long'){
  add('mixed',true,35,2);
  add('native',true,35,2);
}else throw new Error('unsupported suite');
function classify(header,frame,i){
  if(header.mode!=='mixed'||header.w!==1920)return 'new';
  const a=expected.ref.frames[i],b=expected.other.frames[i];
  assert.deepEqual(frame.state,a.state);
  if(frame.hdr!==a.hdr)return 'hdr';
  if(frame.rgba===a.rgba)return 'usual';
  return frame.rgba===b.rgba?'counter':'novel';
}
async function observe(header,pages){
  const {mode,ids,w,probe,length}=header,opened={},records={},delta=[];
  const utc=new Date().toISOString();
  await session(w,pages,async open=>{
    async function next(pos){
      if(pos===ids.length)return sample();
      const key=ids[pos];
      await open(key,async(p,start)=>{
        const setup=await bind('world',p,w,start);
        checkSetup('world',setup);
        opened[key]=p;
        const bytes=await p.ev('orbitBytes()');
        await p.ev('work();globalThis.bus=new BroadcastChannel("frame-replay");true');
        if(probe)await p.ev('clearFrameProbe()');
        records[key]={...setup,bytes,rows:[],stages:[],traces:[]};
        await next(pos+1);
        const errors=await p.ev('wl.renderer.errors');
        assert.deepEqual(errors,[]);records[key].errors=errors;
      });
    }
    async function sample(){
      for(let i=0;i<length;i++){
        for(const key of ids){
          const p=opened[key],row=records[key];
          const frame=await capture(p,w,header.sequence[i]);
          const work=await p.ev('work()');
          passes(w,'world',work,mode==='resolved');
          row.rows.push(frame);
          row.traces.push(hash(work));
          if(probe)row.stages.push(await p.ev('collectFrameProbe()',30000));
        }
        if(ids.length===2){
          const a=records.ref,b=records.test;
          const changed=hash(a.rows[i])!==hash(b.rows[i]);
          const partial=probe&&hash(a.stages[i].stages)!==hash(b.stages[i].stages);
          if(changed||partial){
            const receiver=opened.test;
            await receiver.ev('globalThis.msg=new Promise(ok=>bus.onmessage=e=>ok(e.data));true');
            await opened.ref.ev('bus.postMessage({pixels:orbitPixels,stages:globalThis.frameProbe});true');
            const result=await receiver.ev('msg.then(old=>({main:('+compare+')(old.pixels,orbitPixels),extra:('+localization+')(old,{pixels:orbitPixels,stages:globalThis.frameProbe},'+w+')}))',30000);
            await receiver.ev('globalThis.msg=null;bus.onmessage=null;true');
            delta.push({frame:i+1,...result});
          }
        }
      }
    }
    await next(0);
  },process.env.WL_PEER_MODULES);
  return {header,utc,records,delta,end:new Date().toISOString()};
}
function verify(job,header,obj){
  assert.deepEqual(obj.header,header);
  const {ids,probe,w,length}=job;
  const unusual=[];
  for(const key of ids){
    const v=obj.records[key];assert.deepEqual(v.errors,[]);
    checkSetup('world',v);assert.equal(v.rows.length,length);
    assert.equal(v.traces.length,length);assert.equal(v.stages.length,probe?length:0);
    const tick=controls();
    for(const [i,row] of v.rows.entries()){
      assert.equal(row.coverage,w*w*9/16);assert.equal(row.hdrFormat,'rg11b10ufloat');
      assert.deepEqual(checkMotion(row.state),tick(header.sequence[i]));
      const label=classify(header,row,i);if(!['usual','new'].includes(label))unusual.push([key,i+1,label]);
      if(probe){
        const m=v.stages[i];assert.ok(m.queueSubmits>=2);
        for(const k of ['uniform','z','aux'])assert.match(m.stages[k].digest,/^[0-9a-f]{64}$/);
        assert.equal(m.stages.uniform.w,112);assert.equal(m.stages.z.w,w);assert.equal(m.stages.aux.w,w/2);
      }
    }
  }
  if(ids.length===2){
    const {ref:a,test:b}=obj.records;
    assert.deepEqual(a.device,b.device);assert.deepEqual(a.traces,b.traces);assert.deepEqual(a.bytes,b.bytes);
    const indices=[];
    for(let i=0;i<length;i++){
      assert.deepEqual(a.rows[i].state,b.rows[i].state);
      if(hash(a.rows[i])!==hash(b.rows[i])||(probe&&hash(a.stages[i].stages)!==hash(b.stages[i].stages)))indices.push(i+1);
    }
    assert.deepEqual(indices,obj.delta.map(x=>x.frame));
    for(const entry of obj.delta)assert.equal(entry.main.rgba.pixels,entry.extra.rgba.count);
  }
  return unusual;
}
if(action==='record'){
  assert.ok(!existsSync(directory));
  assert.ok(Date.now()>=Number(process.env.WL_AFTER_MS)&&Date.now()<Number(process.env.WL_UNTIL_MS));
  mkdirSync(directory);
}
let total=0;
for(const [n,job]of jobs.entries()){
  if(action==='record'&&Date.now()>Number(process.env.WL_UNTIL_MS)-18000)break;
  const file=join(directory,String(n).padStart(3,'0')+'.json');
  if(action==='audit'&&!existsSync(file))break;
  const {header,pages}=await task(job);
  if(action==='check')continue;
  if(action==='record'){
    const data=await observe(header,pages);
    writeFileSync(file,JSON.stringify(data)+'\n',{flag:'wx'});
  }
  const data=read(file);
  const unusual=verify(job,header,data);
  console.log(n,data.end,job.mode,job.w,job.ids.join('/'),job.probe?'probe':'plain',
    job.length,'delta',data.delta.map(x=>x.frame).join(','),'irregular',JSON.stringify(unusual));
  total++;
}
if(action==='check'){
  execFileSync(process.execPath,['--check','--input-type=module'],{input:'('+install+')();('+localization+');'});
  console.log('plan',suite,jobs.length,[...cache.keys()]);
}else{
  assert.ok(total>0);
  console.log('checked',total,'of',jobs.length);
}
