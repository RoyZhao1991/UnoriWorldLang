// CPU only. The checked-in archive is a loss/ownership test, not a speed benchmark.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync,gzipSync} from 'node:zlib';

const here=dirname(fileURLToPath(import.meta.url));
const evidence=resolve(here,'../../fixtures/device-startup');
const manifest=JSON.parse(readFileSync(join(evidence,'manifest.json')));
const sha=x=>createHash('sha256').update(x).digest('hex');
const modes=['none','late','reject','pending','queue','queueReject','twice','pipeline','badRecovery'];
const queued=['queue','queueReject'];
function expected(){
  const rows=[];
  for(const session of ['all','auto','request'])for(const release of [false,true])
    for(const mode of session==='request'?['requestLost']:modes)
      for(const browser of ['wk','chrome'])for(const variant of ['base','trial']){
        if(variant==='base'&&['pending','twice','badRecovery'].includes(mode))continue;
        const auto=session==='auto';
        const hold=variant==='trial'&&['late','reject',...queued].includes(mode);
        const id=[browser,variant,release?'release':'dev',mode,auto?'auto':'manual'].join('-');
        rows.push({id,session,mode,browser,variant,release,hold,auto,w:auto?null:960});
      }
  return rows;
}
function collect(parent){
  const folders={all:'lossPinned',auto:'lossAuto',request:'lossRequest'};
  const cases=expected();
  const hosts=new Set(),runs=[];
  for(const [session,dir] of Object.entries(folders)){
    const names=readdirSync(join(parent,dir)).filter(s=>s.endsWith('.json')).sort();
    assert.deepEqual(names,cases.filter(x=>x.session===session).map(x=>x.id+'.json').sort());
  }
  for(const {session,id,browser} of cases){
    const path=join(parent,folders[session],id);
    const data=readFileSync(path+'.json','utf8');
    assert.equal(data,JSON.stringify(JSON.parse(data))+'\n');
    runs.push(data);
    if(browser==='wk'){
      const [header,finished]=readFileSync(path+'.stdout','utf8').trim().split('\n');
      assert.equal(finished,'complete');hosts.add(JSON.parse(header).build);
    }
  }
  assert.equal(hosts.size,1);
  return {webkit:[...hosts][0],jsonl:runs.join('')};
}
function check(r,exp){
  const {mode,variant,auto,release,hold,browser}=exp;
  for(const k of ['mode','variant','auto','release','hold','browser','w'])assert.equal(r[k],exp[k],exp.id);
  const digest=manifest.sha256;
  assert.deepEqual(r.identity,{page:digest['pages/'+variant+(release?'-release':'')+'.html'],
    runner:digest[mode==='requestLost'?'lossReq.mjs':'lossRun.mjs'],driver:digest['driver.m']});
  assert.equal(r.status.code,0);assert.equal(r.status.signal,null);
  assert(r.exit>=r.time&&Number.isFinite(Date.parse(r.exit))&&Number.isFinite(Date.parse(r.time)));
  assert(!r.r.interrupted&&!r.r.timeout&&!r.r.error);
  assert.match(r.r.agent,browser==='wk'?/AppleWebKit\/605/:/HeadlessChrome\/\d+/);
  const sample=r.r.initial,end=r.r.final;
  const success=['none','late','queue'].includes(mode)||variant==='trial'&&['reject','pending','queueReject'].includes(mode);
  const retry=!['none','pipeline','requestLost'].includes(mode);
  const devices=retry?['startup','recovery']:mode==='requestLost'?[]:['startup'];
  const count=retry?2:1;
  const injections=['twice','badRecovery'].includes(mode)?2:mode==='none'?0:1;
  const attempts=mode==='twice'?2:retry?1:0;
  let complete=false;
  for(const s of [sample,end]){
    assert.equal(s.mode,mode);assert.equal(s.pinned,true);
    // The old host sometimes reports ready or failure before recovery even
    // obtains a device. Its initial snapshot may be a strict prefix.
    if(s===sample&&variant==='base'&&retry){
      assert(s.queues.length>=1&&s.queues.length<=count);
      assert(s.devices.length>=1&&s.devices.length<=s.queues.length);
      assert.deepEqual(s.devices,devices.slice(0,s.devices.length));
    }else{
      assert.deepEqual(s.devices,devices);assert.equal(s.queues.length,count);
    }
    assert.equal(s.injections,injections);assert.equal(s.losses.length,attempts);
    assert.deepEqual(s.errors,[]);assert.equal(s.trap,null);
    assert.equal(s.ready,success);assert.equal(s.visible,success);
    assert.deepEqual(s.submitted,s.queues.map(q=>q.submitted));
    assert.deepEqual(s.completed,s.queues.map(q=>q.completed));
    const events=(event,id)=>s.log.filter(item=>item.event===event&&item.generation===id);
    assert(s.log.every((e,i,a)=>Number.isFinite(e.at)&&e.at>=0&&(!i||e.at>=a[i-1].at)));
    for(const [id,q] of s.queues.entries()){
      assert.equal(q.id,id);assert(q.checks>0&&q.same&&q.submitWrapped&&q.completeWrapped);
      assert.equal(q.mismatches,0);
      assert.equal(q.destroys,id===0?(retry||mode==='requestLost'?1:0):mode==='twice'?1:0);
      assert.equal(q.initFaults,id===0?+(mode==='pipeline'):+(mode==='badRecovery'));
      assert.equal(events('device',id).length,1);
      for(const [key,event] of Object.entries({submitted:'submit',completed:'complete',signals:'lost',initFaults:'forced-failure',destroys:'destroy'}))
        assert.equal(q[key],events(event,id).length);
      assert(q.requested>=q.completed);
    }
    if(retry)assert.equal(s.submitted[0],queued.includes(mode)?1:0);
    const elapsed=s.clock;
    if(success){
      assert.equal(s.overlay,'设备恢复检查');assert.equal(s.boot,null);
      assert(elapsed.firstSubmit<=elapsed.firstComplete&&elapsed.firstComplete<=elapsed.ready);
      const calls=events('submit',count-1),done=events('complete',count-1);
      const proof=!!(calls.length&&done.length&&calls[0].at<=elapsed.firstSubmit&&elapsed.firstSubmit<=done[0].at&&done[0].at<=elapsed.firstComplete);
      if(s===sample)complete=proof;
      if(variant==='trial'||mode==='none'){
        assert(proof,'ready lacks a matching active-device submission and queue completion');
        assert.equal(s.live,release?null:true);
        if(!release){assert.equal(s.lost,attempts);assert.equal(s.recovered,attempts);}
        if(!auto)assert.equal(s.submitted.at(-1),1);
        assert.equal(s.completed.at(-1),1);
        // A deliberately rejected stale pipeline is still a diagnostic on its old generation.
        if(mode==='reject'&&s===end){
          assert.equal(s.failures.length,1);assert.equal(s.failures[0].error.message,'delayed result for retired device');
        }else assert.equal(s.failures.length,0);
      }
    }else{
      assert(s.boot&&s.failures.length);assert.equal(elapsed.ready,undefined);
      if(mode==='requestLost'){
        const error=s.failures.at(-1);assert.equal(error.code,'E_GPU_LOST');assert.equal(error.details.stage,'requestDevice');
      }
      if(mode==='twice')assert.equal(s.failures.at(-1).code,'E_GPU_LOST');
      if(['pipeline','badRecovery'].includes(mode))assert.match(s.boot,/forced init failure/);
      if(['reject','queueReject'].includes(mode))assert.match(s.boot,/delayed result for retired device/);
    }
    if(hold||mode==='pending'){
      const returned=hold&&s===end;
      assert.equal(events('retired-completion',0).length,+returned);
      assert.equal(s.queues[0].rejections,+(returned&&['reject','queueReject'].includes(mode)));
      if(returned)assert(events('retired-completion',0)[0].at>=elapsed.ready);
    }
  }
  assert.deepEqual(end.log.slice(0,sample.log.length),sample.log);
  return complete?'confirmed':success?'noActiveCompletion':'error';
}
function audit(pack){
  const list=expected(),rows=pack.jsonl.trimEnd().split('\n').map(JSON.parse);
  assert.equal(rows.length,list.length);
  const summary={visits:rows.length,webkit:pack.webkit,agents:[...new Set(rows.map(r=>r.r.agent))],matrix:{}};
  for(const [i,r] of rows.entries()){
    const exp=list[i],k=[exp.session,exp.variant,exp.mode].join('/');
    let verdict;
    try{verdict=check(r,exp);}catch(e){throw Error(exp.id+' '+e.message,{cause:e});}
    const counts=summary.matrix[k]??={confirmed:0,noActiveCompletion:0,error:0};
    counts[verdict]++;
  }
  const i=list.findIndex(x=>x.mode==='reject'&&x.variant==='trial');
  for(const corrupt of [
    r=>r.identity.page='wrong',
    r=>r.r.initial.queues[0].mismatches++,
    r=>r.r.initial.log=r.r.initial.log.filter(e=>e.event!=='submit'),
    r=>r.r.final.queues[0].rejections=0,
    r=>r.r.initial.clock.firstComplete=0,
    r=>r.r.initial.overlay=''
  ]){
    const changed=structuredClone(rows[i]);corrupt(changed);
    assert.throws(()=>check(changed,list[i]));
  }
  return summary;
}
const [, ,action='verify',source,target]=process.argv;
assert(['verify','archive'].includes(action));
const output=action==='archive'?resolve(target):evidence;
const raw=join(output,'raw.json.gz'),report=join(output,'summary.json');
const bytes=action==='archive'?gzipSync(JSON.stringify(collect(resolve(source))),{level:9}):readFileSync(raw);
const result={archiveSha256:sha(bytes),...audit(JSON.parse(gunzipSync(bytes)))};
if(action==='archive'){
  writeFileSync(raw,bytes,{flag:'wx'});
  writeFileSync(report,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
}else assert.deepEqual(JSON.parse(readFileSync(report,'utf8')),result);
console.log('Verified',result.visits,'observations including deliberately failing historical controls.');
