// Offline only. Aggregate queue-fenced measurements from the two sprints.
// The page, input, frame, work and timed-state gates run before any pooling.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';

const root=fileURLToPath(new URL('../../evidence/',import.meta.url));
const output=join(root,'sprint/performance.json');
const sources={},read=stem=>{
  const file=stem+'.json',raw=readFileSync(join(root,file));
  sources[file]=sha(raw);
  return JSON.parse(raw);
};
const sha=data=>createHash('sha256').update(data).digest('hex');
const hash=o=>sha(JSON.stringify(o));
const eq=assert.deepStrictEqual;
const valid=h=>assert.match(h,/^[0-9a-f]{64}$/);
const total=xs=>xs.reduce((s,x)=>s+x,0);
const paired=['world','three','three','world','three','world','world','three'];
const inputs=['','ArrowRight','KeyT','KeyL','KeyR','','','ArrowLeft','KeyL','KeyT','','','','','',''];
const sequence=Array(7).fill(inputs).flat();
const devices={};
function stats(xs){
  const a=xs.toSorted((x,y)=>x-y),n=a.length;
  assert.ok(n&&a.every(Number.isFinite));
  return {n,mean:total(xs)/n,p50:(a[(n-1)>>1]+a[n>>1])/2,p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
}
function quality(w,gate,frames){
  const {device,bytes}=gate;
  eq(device,devices[w]??=device);
  eq([device.width,device.height,device.isFallbackAdapter,device.packed,device.format],[w,w*9/16,false,true,'bgra8unorm']);
  assert.ok(bytes.complete&&bytes.liveBytes>0&&bytes.peakBytes>=bytes.liveBytes);
  eq(gate.frames,frames);
  eq(frames.length,112);
  for(const f of frames){
    valid(f.hdr);valid(f.rgba);
    eq([f.hdrFormat,f.canvasFormat,f.coverage,f.state.length],['rg11b10ufloat','bgra8unorm',w*w*9/16,11]);
    assert.ok(f.peak>1&&f.state.every(Number.isFinite));
  }
  assert.ok(new Set(frames.map(f=>f.hdr)).size>=12);
}
function visit(row,gate,reverse,relief){
  const {boot,features}=row;
  eq(row.device,gate.device);
  eq(features.enabled.toSorted(),gate.features.enabled.toSorted());
  eq([features.interval,features.revision,features.timing],[gate.features.interval,gate.features.revision,gate.features.timing]);
  if((row.id??row.label)==='three')eq([features.revision,features.timing],['180',false]);
  assert.ok(Number.isFinite(boot)&&boot>0);
  const blocks=row.blocks??row.samples,order=[[1,32],[8,8]];
  if(reverse)order.reverse();
  if(relief)order.unshift([1,16]);
  eq(blocks.map(b=>[b.batch??b.n,b.rows.length]),order);
  const single=[],batch=[];
  let t=relief?0:16;
  for(const b of blocks){
    const n=b.batch??b.n;
    for(const [cpu,ms,state] of b.rows){
      t+=n;
      eq(state,gate.frames[t-1].state);
      assert.ok(cpu>=0&&cpu<=ms&&ms>0&&Number.isFinite(ms));
      (n===1?single:batch).push({cpu,ms,wait:ms-cpu});
    }
  }
  eq(t,112);
  const {liveBytes,peakBytes,tileOnlyBytes}=gate.bytes;
  return {key:row.key??row.label??row.id,single,batch,boot,bytes:{liveBytes,peakBytes,tileOnlyBytes}};
}
function engine(rounds,key){
  const groups=rounds.map(rr=>rr.filter(r=>r.key===key));
  for(const g of groups)eq(g.length,2);
  const visits=groups.flat(),bytes=visits[0].bytes;
  for(const v of visits)eq(v.bytes,bytes);
  const throughput=rs=>{
    const draws=rs.flatMap(v=>v.batch),frames=draws.length*8,elapsedMs=total(draws.map(r=>r.ms));
    return {frames,elapsedMs,fps:1000*frames/elapsedMs,cpuMsPerFrame:total(draws.map(r=>r.cpu))/frames,
      waitMsPerFrame:total(draws.map(r=>r.wait))/frames};
  };
  const single=visits.flatMap(v=>v.single);
  return {...throughput(visits),roundFps:groups.map(g=>throughput(g).fps),
    singleMs:stats(single.map(x=>x.ms)),submitMs:stats(single.map(x=>x.cpu)),
    waitMs:stats(single.map(x=>x.wait)),bootMs:stats(visits.map(v=>v.boot)),bytes};
}
function gap(wl,ref){
  const roundRatio=wl.roundFps.map((fps,i)=>fps/ref.roundFps[i]);
  return {ratio:wl.fps/ref.fps,roundRatio,wins:roundRatio.filter(r=>r>1).length,
    extraBatchMsPerFrame:{total:1000/wl.fps-1000/ref.fps,cpu:wl.cpuMsPerFrame-ref.cpuMsPerFrame,
      wait:wl.waitMsPerFrame-ref.waitMsPerFrame},
    extraSingleMeanMs:{total:wl.singleMs.mean-ref.singleMs.mean,cpu:wl.submitMs.mean-ref.submitMs.mean,
      wait:wl.waitMs.mean-ref.waitMs.mean}};
}
function summarize(rounds,relief=false){
  const world=engine(rounds,relief?'certified':'world'),three=engine(rounds,'three');
  const result={rounds:rounds.length,world,three,external:{three:gap(world,three)}};
  if(relief){
    result.babylon=engine(rounds,'babylon');
    result.external.babylon=gap(world,result.babylon);
    result.internal={};
    for(const name of ['original','base']){
      result[name]=engine(rounds,name);
      result.internal[name]=gap(world,result[name]);
    }
  }
  return result;
}
function orbit(w){
  const q=read('orbit-sprint/quality-'+w),d=read('orbit-sprint/time-'+w);
  eq(q.header.width,w);eq(q.header,d.header);eq(d.quality,hash(q));eq(q.header.keys,sequence);
  eq(q.runs.map(r=>r.label),['world','three','peel']);
  const gates=Object.fromEntries(q.runs.map(r=>[r.label,r]));
  const frames=gates.world.frames,frameHash=hash(frames);
  eq(q.header.reference,frameHash);
  const passes=[
    {targets:[[['rg11b10ufloat',w,w*9/16,4],['rg11b10ufloat',w,w*9/16,1]]],draws:[[3,1]]},
    {targets:[[['bgra8unorm',w,w*9/16,1],null]],draws:[[3,1]]}
  ];
  for(const id of ['world','three']){
    quality(w,gates[id],frames);
    eq(gates[id].work.passes,passes);
    eq(q.header.info[id],q.header.pages.find(p=>p[0]===id)[1]);
  }
  const order=paired.concat(paired.map(id=>id==='world'?'peel':id));
  eq(d.schedule.flat(),order);eq(d.runs.map(r=>r.label),order);
  // The last two rounds have a different WL page. Exclude *both* sides.
  const pair=rows=>[rows.slice(0,4),rows.slice(4,8)];
  const reverse=i=>!!((i+(i>>2))%2);
  const isolated=pair(d.runs.slice(0,8).map((r,i)=>visit(r,gates[r.label],reverse(i),false)));
  function shared(folder,old){
    const g=read(folder+'/quality-'+w);eq(g.width,w);
    eq(g.version,'0.180.0');eq(g.keys,sequence);
    for(const id of ['world','three']){
      quality(w,g[id],frames);
      eq(g[id].features.interval,id==='world'?64:null);
      eq(g[id].passes,passes);eq(g[id].errors,[]);
      eq([g[id].samples,g[id].checkedPasses],[4,112]);
    }
    const sets=['times','repeat'].map(name=>read(folder+'/'+name+'-'+w));
    assert.notEqual(sets[0].utc,sets[1].utc);eq(sets[0].header,sets[1].header);
    const h=sets[0].header;
    eq([h.keys,h.probe,h.quality,h.w,h.version],[inputs,q.header.timed,frameHash,w,g.version]);
    const {world,three,...program}=h.info;
    eq({...program,world:g.info.world,three:g.info.three},g.info);
    eq({...h.info,world:q.header.info.world},q.header.info);
    eq(world!==q.header.info.world,old);
    return sets.flatMap(set=>{
      eq(set.runs.map(r=>r.id),paired);
      return pair(set.runs.map((r,i)=>{
        assert.ok(r.before>=0&&r.after>=r.before&&r.after-r.before<=(r.id==='world'?2:0));
        return visit(r,g[r.id],reverse(i),false);
      }));
    });
  }
  const current=shared('sprint-orbit',false),baseline=shared('sprint-orbit-base',true);
  const shared4=summarize(current),previous4=summarize(baseline);
  return {frameHash,page:q.header.info.world,isolated2:summarize(isolated),shared4,
    pooled6:summarize([...isolated,...current]),previous4,
    unpairedComparison:{world:shared4.world.fps/previous4.world.fps,three:shared4.three.fps/previous4.three.fps}};
}
function relief(w){
  const original=read('relief-schedule/quality-resolved-'+w);
  const base=read('relief-pass/shadows-bloom-cinema/quality-resolved-'+w);
  const frames=base.engines.world.frames,frameHash=hash(frames);
  let fixture,hardware,lastEnd;
  function group(folder){
    const certified=read(folder+'/certified/quality-resolved-'+w);
    const gates={original,base,certified};
    for(const [name,g] of Object.entries(gates)){
      eq(g.header.sequence,sequence);eq(g.header.info.mode,'resolved');
      eq(g.header.versions,['8.30.0','0.180.0']);
      for(const [id,r] of Object.entries(g.engines)){
        quality(w,r,frames);eq(r.errors,[]);
        eq(r.work.length,id!=='world'?5:({original:20,base:6,certified:5})[name]);
        const main=r.work.find(s=>s.draws.some(d=>d[0]==='drawIndexed'&&d[1]===6144&&d[2]===72));
        eq(main.depth,['depth32float',w,w*9/16,4]);
        eq(main.targets[0][0],['rg11b10ufloat',w,w*9/16,4]);
        eq(main.targets[1][0],['rg16float',w,w*9/16,4]);
        eq(r.work.at(-1).targets[0][0],['bgra8unorm',w,w*9/16,1]);
      }
    }
    const summary=read(folder+'/repeat-summary');
    eq(summary.host,hardware??=summary.host);
    const expected=summary.widths.find(t=>t.w===w);
    const cpuUtilization=[];
    const rounds=[1,2,3].map(round=>{
      const block=read(folder+'/repeat-'+round+'-'+w);
      eq(block.host,hardware);
      const spent=total(Object.keys(block.cpu).map(k=>block.cpuEnd[k]-block.cpu[k]));
      cpuUtilization.push(1-(block.cpuEnd.idle-block.cpu.idle)/spent);
      const {header,runs}=block;
      eq(header.sequence,sequence);eq(header.w,w);eq(header.round,round);
      assert.ok(Date.parse(block.end)>Date.parse(block.utc));
      if(lastEnd)assert.ok(Date.parse(block.utc)>=lastEnd);
      lastEnd=Date.parse(block.end);
      const ids=['three','certified','babylon','original','base'];
      const fwd=ids.slice((round-1)*2).concat(ids.slice(0,(round-1)*2));
      eq(header.order,fwd.concat(fwd.toReversed()));eq(runs.map(r=>r.key),header.order);
      for(const [name,g] of Object.entries(gates)){
        const h=header.variants[name];
        eq(h.quality,hash(g));eq(h.frames,frameHash);
        for(const k of ['measure','visit','probe'])eq(h[k],header.variants.base[k]);
      }
      // Fresh checks have distinct clocks. Everything in the timed
      // fixture (including exact page digests) must still match.
      const v=structuredClone(header.variants);
      delete v.certified.quality;
      eq(v,fixture??=v);
      return runs.map((r,i)=>{
        const ref=gates[r.key]??base;
        eq(r.id,gates[r.key]?'world':r.key);
        eq([r.contracts,r.contractsAfter],[1,1]);
        eq(r.features.interval,r.id==='world'?(r.key==='certified'?64:1):null);
        return visit(r,ref.engines[r.id],i>=5,true);
      });
    });
    eq(cpuUtilization,expected.cpuUtilization);
    eq(Object.keys(expected.engines),['original','base','certified','babylon','three']);
    const result=summarize(rounds,true);
    for(const [key,e] of Object.entries(expected.engines)){
      const actual=result[key==='certified'?'world':key];
      eq(actual.fps,e.fps);eq(actual.roundFps,e.roundFps);eq(actual.bytes,e.logicalBytes);
      for(const [name,field] of [['singleMs','latencyMs'],['bootMs','bootMs'],['submitMs','submitMs']]){
        const a=actual[name],b=e[field];
        eq([a.n,a.p50,a.p95,a.p99],[b.n,b.median,b.p95,b.p99]);
      }
    }
    return {rounds,result:{...result,cpuUtilization:expected.cpuUtilization}};
  }
  const first=group('relief-cost'),repeat=group('sprint-relief');
  return {frameHash,page:fixture.certified.page,hardware,first3:first.result,repeat3:repeat.result,
    pooled6:summarize([...first.rounds,...repeat.rounds],true)};
}
const mode=process.argv[2]??'audit';
assert.ok(['record','audit','check'].includes(mode));
const result={
  scope:{
    orbit:'弦环。生产主路径与 Three.js r180，排除 peel 试验及其配对访问。双轮每次访问用新浏览器，四轮每轮四次访问共用一进程。按相同页面与计时方法汇总，启动受生命周期差异影响，分组解读。previous4 为不同时间窗旧版，单列两端变化，不归因为内部提速。',
    relief:'频谱浮雕。共用光照与显式四样本视距合成的诊断，不能代表原生最佳方案。正式对手为 Three.js r180、Babylon.js 8.30.0，original 与 base 是同窗 WorldLang 20 道、6 道旧版。两组三轮分列，再按原始时长汇总。',
    fps:'连续 8 帧后等待 GPU 队列，所有批次总帧数除以总耗时。按同一作品、同一分辨率汇总，外部比值为 WorldLang 吞吐除以对应引擎吞吐。单帧独立等待，P50 取中位数，P95 和 P99 取上整秩。帧率不计单帧等待样本。',
    prefix:'两作品均校验 112 个输入。弦环原协议只计前 16 个预热输入之后的 32 个单帧和 8 组八帧。频谱浮雕还计入前 16 个单帧。无追加过滤。',
    timings:'毫秒。bootMs 是创建页面至预备绘制完成。CPU 截止到提交返回，wait 为其后至队列完成的等待，包含并发、调度和通知，不能视作纯 GPU 时间。extra 为 WorldLang 减去对照，同轮差值分解使用均值。',
    memory:'质量页申请的纹理和缓冲区逻辑字节数，包括瞬态附件，排除画布、驱动、管线与隐式分配。不含物理显存读数。',
    archive:'sources 列出相对 evidence 的输入文件和 SHA-256。未重跑渲染和采集。'
  },devices,orbit:{},relief:{},sources
};
for(const w of [1920,3840]){
  result.orbit[w]=orbit(w);
  result.relief[w]=relief(w);
}
if(mode==='record'){
  mkdirSync(dirname(output),{recursive:true});
  writeFileSync(output,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
}
if(mode!=='check')eq(JSON.parse(readFileSync(output)),result);
for(const w of [1920,3840])for(const scene of ['orbit','relief']){
  const row=result[scene][w];
  for(const [name,item] of Object.entries(row)){
    if(!item?.world?.fps)continue;
    const engines=['world','three','babylon','original','base'].filter(id=>item[id]);
    console.log(scene,w,name,engines.map(id=>id+' '+item[id].fps.toFixed(2)).join(' / '));
  }
}
console.log(mode,Object.keys(sources).length,'files');
