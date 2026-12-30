// Verify all 48 original reports, including deliberately faulty controls.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {gunzipSync,gzipSync} from 'node:zlib';

const here=dirname(fileURLToPath(import.meta.url));
const evidence=resolve(here,'../../fixtures/device-resume');
const {baseline,sha256}=JSON.parse(readFileSync(join(evidence,'manifest.json')));
const faults=['invalidShader','adapter','alreadyLost','buffer'];
const modes=['none','mount','mountReject','storm','restartOpen','restartMount','restartRender','restartWasm',...faults];
const rows=[];
for(const mode of modes)for(const browser of ['wk','chrome'])for(const variant of ['base','trial']){
  rows.push({id:[browser,variant,'dev',mode,'manual'].join('-'),mode,browser,variant});
}
function collect(dir,cases=rows){
  const names=readdirSync(dir).filter(n=>n.endsWith('.json')).sort();
  assert.deepEqual(names,cases.map(r=>r.id+'.json').sort());
  const webkit=new Set(),jsonl=[];
  for(const {browser,id} of cases){
    const line=readFileSync(join(dir,id+'.json'),'utf8');
    assert.equal(line,JSON.stringify(JSON.parse(line))+'\n');
    jsonl.push(line);
    if(browser==='wk'){
      const [header,end]=readFileSync(join(dir,id+'.stdout'),'utf8').trim().split('\n');
      assert.equal(end,'complete');webkit.add(JSON.parse(header).build);
    }
  }
  assert.equal(webkit.size,1);
  return {webkit:[...webkit][0],jsonl:jsonl.join('')};
}
const hostErrors=s=>s.failures.filter(x=>!x.pipeline);
function inspect(row,expected,digests=sha256){
  const {mode,browser,variant}=expected,trial=variant==='trial'||variant==='current';
  for(const key of ['mode','browser','variant'])assert.equal(row[key],expected[key]);
  assert.deepEqual([row.auto,row.hold,row.release,row.w,row.status.code,row.status.signal],[false,false,false,960,0,null]);
  assert.deepEqual(row.identity,{page:digests['pages/'+variant+'.html'],runner:digests['afterRun.mjs'],driver:digests['driver.m']});
  const {r}=row;
  assert(!r.timeout&&!r.error);
  assert.equal(r.agent.includes('Chrome/'),browser==='chrome');
  const {initial:a,middle:b,after:c,final:d}=r;
  assert.deepEqual([a.owner,a.configured,a.injections,a.live,a.submitted,a.completed],[0,0,0,true,[1],[1]]);
  let events=[];
  for(const s of [a,b,c,d]){
    assert.equal(s.ready,true);assert.equal(s.pinned,true);assert.equal(s.mode,mode);
    assert.equal(s.queues.length,s.requests);
    assert.equal(s.losses.length,s.lost);
    assert.deepEqual(s.events.slice(0,events.length),events);
    events=s.events;
    assert.equal(events.filter(x=>x.stage==='open').length,s.requests);
    assert.equal(events.filter(x=>['hold','adapter','invalid-source','resource-error','reject-device'].includes(x.stage)).length,s.injections);
    assert.equal(events.filter(x=>x.stage==='configure').at(-1).id,s.configured);
    for(const [id,q] of s.queues.entries()){
      assert(q.same&&q.submitWrapped&&q.completeWrapped&&q.checks>0);
      assert.deepEqual([q.id,q.mismatches,q.submitted,q.completed],[id,0,s.submitted[id],s.completed[id]]);
    }
  }
  assert.equal(d.injections,mode==='none'?0:mode==='storm'?(trial?3:6):1);
  if(trial){
    assert(!r.earlierError&&r.drawn);
    assert(d.live&&d.owner===d.configured&&d.owner===d.requests-1);
    assert(d.submitted[d.owner]>0&&d.completed[d.owner]>0);
    assert.deepEqual([d.trap,d.screen,d.errors],[null,null,[]]);
    assert.equal(r.memoryAfter,r.memoryBefore);
    assert.equal(c.owner,b.owner);assert.equal(c.configured,b.configured);
    assert.equal(c.requests,b.requests);assert.equal(c.recovered,b.recovered);
    assert.equal(c.trap,b.trap);
    if(mode==='storm'||faults.includes(mode)){
      const failures=hostErrors(b);
      assert.equal(failures.length,1);assert.equal(hostErrors(d).length,1);
      const [cause]=failures;
      assert.equal(b.live,false);assert.equal(b.screen,cause.message);assert.equal(b.trap,b.screen);
      assert.equal(b.recovered,0);assert.equal(d.requests,b.requests+1);
      if(mode==='storm'){
        const {phase,stage,attempts,limit}=cause.details;
        assert.deepEqual([cause.code,phase,stage,attempts,limit,b.lost,b.requests],['E_GPU_LOST','recovery','mountWorld',3,3,4,4]);
      }else{
        assert.equal(b.lost,1);assert.equal(b.requests,mode==='adapter'?1:2);
        if(mode==='invalidShader')assert.match(cause.message,/^WGSL: /);
        if(mode==='buffer')assert.match(cause.message,/probe allocation failure/);
        if(mode==='adapter'||mode==='alreadyLost'){
          assert.equal(cause.details.phase,'recovery');assert.equal(cause.details.lost.reason,'destroyed');
          assert.equal(cause.code,mode==='adapter'?'E_GPU_ADAPTER':'E_GPU_LOST');
        }
      }
    }else{
      assert.equal(hostErrors(d).length,0);
      assert.equal(c.live,true);
      if(mode.startsWith('restart')){
        assert.deepEqual([c.lost,c.recovered,r.memoryAfter],[0,0,2]);
        assert.equal(c.owner,mode==='restartWasm'?1:2);
      }else if(mode!=='none'){
        assert.deepEqual([c.lost,c.recovered,c.owner],[2,1,2]);
      }
    }
  }else{
    if(mode==='mount')assert.deepEqual([b.owner,c.owner,c.live,c.recovered],[2,1,false,2]);
    if(mode==='storm')assert.deepEqual([b.owner,c.owner,c.live,c.recovered,c.requests],[7,6,false,7,8]);
    if(mode==='restartOpen')assert.deepEqual([b.owner,c.owner,b.configured,c.configured],[2,1,2,1]);
    if(mode==='restartMount'||mode==='restartRender')assert.deepEqual([b.owner,c.owner,b.configured,c.configured],[2,1,2,2]);
    if(mode==='restartWasm')assert.deepEqual([r.memoryBefore,r.memoryAfter],[2,1]);
    if(faults.includes(mode))assert.equal(c.trap,null);
    assert.equal(d.errors.length,mode==='mountReject'||faults.includes(mode)?1:0);
  }
  return {active:[b.owner,c.owner],canvas:[b.configured,c.configured],memory:[r.memoryBefore,r.memoryAfter],
    beforeRestart:{lost:c.lost,recovered:c.recovered,live:c.live,trap:!!c.trap,devices:c.requests},
    uncaught:d.errors.length,drawn:r.drawn,submitted:d.submitted,completed:d.completed};
}
function audit(pack){
  const all=pack.jsonl.trimEnd().split('\n').map(JSON.parse);
  assert.equal(all.length,rows.length);
  const summary={baseline,visits:all.length,webkit:pack.webkit,agents:[...new Set(all.map(x=>x.r.agent))],cases:{}};
  for(const [i,row] of all.entries()){
    const {mode,browser,variant,id}=rows[i];
    let result;
    try{result=inspect(row,rows[i]);}catch(e){throw Error(id+': '+e.message,{cause:e});}
    const pair=summary.cases[mode+'/'+variant]??={};
    pair[browser]=result;
  }
  const at=rows.findIndex(x=>x.mode==='mount'&&x.variant==='trial');
  for(const mutate of [
    r=>r.identity.page='invalid',
    r=>r.r.initial.queues[0].same=false,
    r=>r.r.middle.injections=0,
    r=>r.r.after.owner=1,
    r=>r.r.final.completed[2]=0,
    r=>r.r.final.errors.push('unhandled')
  ]){
    const copy=structuredClone(all[at]);mutate(copy);
    assert.throws(()=>inspect(copy,rows[at]));
  }
  for(const [key,{wk,chrome}] of Object.entries(summary.cases)){
    if(JSON.stringify(wk)===JSON.stringify(chrome))summary.cases[key]={both:wk};
  }
  return summary;
}
const currentCases=rows.filter(x=>x.variant==='trial').map(x=>({...x,id:x.id.replace('-trial-','-current-'),variant:'current'}));
const current6=join(evidence,'current6');
const digest=x=>createHash('sha256').update(x).digest('hex');
function auditCurrent(pack,manifest){
  const all=pack.jsonl.trimEnd().split('\n').map(JSON.parse);
  assert.equal(all.length,24);
  const result={visits:all.length,webkit:pack.webkit,agents:[...new Set(all.map(x=>x.r.agent))],cases:{}};
  for(const [i,row] of all.entries()){
    const exp=currentCases[i];
    try{
      const sample=inspect(row,exp,manifest.sha256);
      result.cases[exp.mode+'/'+exp.browser]=sample;
    }catch(e){throw Error(exp.id+': '+e.message,{cause:e});}
  }
  return result;
}
function archiveOrVerify(output,pack,review){
  const raw=join(output,'raw.json.gz'),report=join(output,'summary.json');
  const bytes=pack?gzipSync(JSON.stringify(pack),{level:9}):readFileSync(raw);
  const result={sha256:digest(bytes),...review(JSON.parse(gunzipSync(bytes)))};
  if(!pack){assert.deepEqual(JSON.parse(readFileSync(report,'utf8')),result);return;}
  const {cases,...head}=result;
  const lines=Object.entries(cases).map(([key,value])=>'    '+JSON.stringify(key)+': '+JSON.stringify(value));
  const summary=JSON.stringify(head,null,2).slice(0,-2)+',\n  "cases": {\n'+lines.join(',\n')+'\n  }\n}\n';
  assert.deepEqual(JSON.parse(summary),result);
  writeFileSync(raw,bytes,{flag:'wx'});
  writeFileSync(report,summary,{flag:'wx'});
}
const [, ,action='verify',source,target]=process.argv;
if(action==='current'||action==='archive-current'){
  const dir=resolve(source),manifest=JSON.parse(readFileSync(join(dir,'current.json')));
  for(const file of ['driver.m','afterRun.mjs','pages/current.html']){
    assert.equal(digest(readFileSync(join(dir,file))),manifest.sha256[file]);
  }
  const pack=collect(join(dir,target??'visits'),currentCases);
  if(action==='archive-current'){
    const saved=JSON.parse(readFileSync(join(current6,'manifest.json')));
    assert.deepEqual({sha256:saved.sha256,source:saved.source},manifest);
    archiveOrVerify(current6,pack,x=>auditCurrent(x,saved));
  }else auditCurrent(pack,manifest);
  console.log('Verified 24 current-only observations, WebKit',pack.webkit);
}else if(action==='archive'){
  archiveOrVerify(resolve(target),collect(resolve(source)),audit);
}else{
  assert.equal(action,'verify');
  archiveOrVerify(evidence,null,audit);
  const saved=JSON.parse(readFileSync(join(current6,'manifest.json')));
  archiveOrVerify(current6,null,x=>auditCurrent(x,saved));
  console.log('Verified 48 paired historical controls and 24 independent follow-up observations.');
}
