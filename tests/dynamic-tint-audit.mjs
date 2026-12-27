// Offline replay. Only the captured browser data, not the browser or the
// two external libraries, are needed to verify the published statistics.
import assert from 'node:assert/strict';
import {sha} from './engine-queue.mjs';
import {read,build,keys,order,paired,count,source,peerPage,patch} from './dynamic-tint-host.mjs';

const dir='evidence/dynamic-tint/';
const hashes={};
const rows=name=>{
  const data=read(dir+name+'.jsonl');
  hashes[name]=sha(data);
  return data.trimEnd().split('\n').map(line=>JSON.parse(line));
};
const strip=meta=>Object.fromEntries(Object.entries(meta).map(([k,{compileMs,...rest}])=>{
  assert.ok(compileMs>0);return [k,rest];
}));
const {meta}=await build();
const builds={meta:strip(meta),source:sha(source),patch:sha(patch),
  driver:sha(read('tests/dynamic-tint-capture.mjs')),builder:sha(read('tests/dynamic-tint-build.mjs'))};
const stats=a=>{
  const x=a.toSorted((x,y)=>x-y),n=x.length;
  assert.ok(n&&x.every(v=>v>=0&&Number.isFinite(v)));
  return [n,(x[(n-1)>>1]+x[n>>1])/2,x[Math.ceil(.95*n)-1],x[Math.ceil(.99*n)-1]];
};
const q=rows('verify'),phaseOnly=process.argv[2]==='--verify';
const s=phaseOnly?[]:rows('series'),p=phaseOnly?[]:rows('paired'),candidate=phaseOnly?[]:rows('candidate');
const results=[];
const round=x=>+x.toFixed(6);

function check(c,h){
  const {k,w,device:d,peers}=c;
  assert.equal(c.h,h);assert.equal(w,h*16/9);
  assert.deepEqual(peers,{three:'0.180.0',babylon:'8.30.0'});
  assert.ok(c.setupMs>0);
  assert.deepEqual([d.width,d.height,d.format,d.vendor,d.architecture,d.isFallbackAdapter],
    [w,h,'bgra8unorm','apple','metal-3',false]);
  assert.match(d.agent,/HeadlessChrome\/159\./);
  assert.equal(d.alphaMode,k==='three'?'opaque':'premultiplied');
  assert.equal(d.usage,k==='three'||k==='babylon'?17:16);
  const contest=c.mode==='candidate'?{contest:sha(read('tests/dynamic-tint-contest.mjs'))}:{};
  assert.deepEqual({...c.builds,meta:strip(c.builds.meta)},{...builds,...contest,other:sha(peerPage(w,h))});
  if(k==='world'||k==='columns'){
    assert.deepEqual(c.stats.views,[{instances:count,triangles:count*12,draws:1,nodes:0}]);
    assert.equal(c.stats.dynamic,count);
  }else assert.equal(c.stats,null);
}

function verify(records,h){
  assert.deepEqual(records.map(x=>x.k),keys);
  const traffic={};
  for(const [j,c] of records.entries()){
    check(c,h);assert.equal(c.mode,'verify');assert.equal(c.j,j);
    assert.equal(c.frames.length,500);
    assert.ok(c.frames.every(x=>/^[a-f0-9]{64}$/.test(x)));
    assert.equal(new Set(c.frames).size,500);
    assert.deepEqual(c.frames,records[0].frames);
    assert.deepEqual(c.checks,records[0].checks);
    assert.deepEqual(c.checks.map(a=>a.t),[1,2,119,180,500]);
    for(const a of c.checks){
      assert.deepEqual(a.bins,[960,960,960,960]);
      assert.ok(a.coverage>h*c.w*.5&&a.coverage<h*c.w*.65);
      if(a.t!==1)assert.ok(a.changes>c.w*h*.05);
    }
    assert.deepEqual(c.calls,{'GPURenderPassEncoder.drawIndexed:36,3840':500});
    assert.equal(c.writes.length,500);
    const values=stats(c.writes);
    traffic[c.k]={bytes:values,min:Math.min(...c.writes),max:Math.max(...c.writes),
      mean:round(c.writes.reduce((a,b)=>a+b)/c.writes.length)};
  }
  assert.ok(traffic.columns.max<traffic.world.min/15);
  const frames=records[0].frames;
  return {frames:frames.length,digest:sha(JSON.stringify(frames)),traffic,checks:records[0].checks};
}

function metrics(group){
  const summary={};
  for(const [key,col,interval] of [['single','samples',1],['group','groups',16]]){
    const pairs=group.flatMap(c=>c[col]);
    summary[key]={
      complete:stats(pairs.map(a=>a[1]/interval)),
      submit:stats(pairs.map(a=>a[0]/interval)),
      wait:stats(pairs.map(a=>(a[1]-a[0])/interval))};
  }
  summary.setup=stats(group.map(c=>c.setupMs));
  return summary;
}
function timed(records,h,mode,seq){
  assert.deepEqual(records.map(x=>x.k),seq);
  for(const [j,c] of records.entries()){
    check(c,h);assert.equal(c.mode,mode);assert.equal(c.j,j);
    assert.deepEqual([c.samples.length,c.groups.length,c.phase],[120,20,500]);
    for(const [a,b] of [...c.samples,...c.groups])assert.ok(b>0&&a>=0&&b>=a);
  }
  const variants=[...new Set(seq)],peer=mode!=='paired',wl=mode==='candidate'?'columns':'world';
  const list=Object.fromEntries(variants.map(k=>[k,records.filter(c=>c.k===k)]));
  const all=Object.fromEntries(variants.map(k=>[k,metrics(list[k])]));
  const ratio=(set,stage,j)=>{
    const t=k=>set[k][stage].complete[j];
    return peer?Math.min(t('three'),t('babylon'))/t(wl):t('world')/t('columns');
  };
  const ratios=set=>Object.fromEntries(['single','group'].map(stage=>[stage,[1,2,3].map(j=>round(ratio(set,stage,j)))]));
  const byRound=list[wl].map((_,i)=>ratios(Object.fromEntries(variants.map(k=>[k,metrics([list[k][i]])]))));
  return {all,ratios:ratios(all),byRound};
}

for(const h of [1080,2160]){
  const at=a=>a.filter(x=>x.h===h);
  const row={h,quality:verify(at(q),h)};
  if(!phaseOnly){
    row.series=timed(at(s),h,'series',order.flat());
    row.paired=timed(at(p),h,'paired',paired);
    row.candidate=timed(at(candidate),h,'candidate',order.flat().map(k=>k==='world'?'columns':k));
  }
  results.push(row);
}
assert.equal(q.length,8);
if(!phaseOnly){assert.equal(s.length,36);assert.equal(candidate.length,36);assert.equal(p.length,16);}
const output=JSON.parse(JSON.stringify({builds,hashes,results},(k,v)=>typeof v==='number'?round(v):v));
if(!phaseOnly)assert.deepEqual(output,JSON.parse(read(dir+'summary.json')));
console.log(JSON.stringify(output,null,2));
