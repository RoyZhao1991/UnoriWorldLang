// Read-only replay of the saved statistics. Requires only Node.js.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';

const read=path=>readFileSync(new URL(path,import.meta.url));
const manifest=JSON.parse(read('sha256.json'));
const engines=['world','three','babylon','worldGPU','threeGPU','babylonGPU'];
const subject=process.argv[2]??'worldGPU';
assert.ok(engines.includes(subject),'Expected one of '+engines.join(', '));
const metrics=['endToEnd','batched','submit'];
const trials={};
const rounds=t=>t.rounds??[t];
const orders=engines.map((_,i)=>[0,1,5,2,4,3].map(j=>engines[(j+i)%6]));

// Match tests/engine-series.mjs, including the two middle values for even n.
// Single-page report medians use the upper middle and are kept separate.
function summary(a){
  a.sort((x,y)=>x-y);
  const n=a.length;
  return {n,median:+((a[(n-1)>>1]+a[n>>1])/2).toFixed(5),
    p95:a[Math.ceil(.95*n)-1],p99:a[Math.ceil(.99*n)-1]};
}
const pool=(pages,engine,key)=>summary(pages.flatMap(p=>p.timings[engine][key].ms));
for(const [file,digest] of Object.entries(manifest)){
  const raw=gunzipSync(read('raw/'+file+'.gz'));
  assert.equal(createHash('sha256').update(raw).digest('hex'),digest,file);
  const t=trials[file]=JSON.parse(raw);
  const diagnostic=file==='diagnostic.json';
  assert.equal(rounds(t).length,diagnostic?1:6);
  if(!diagnostic){
    assert.equal(t.cpu,'Apple M4');
    assert.equal(t.exactRGB,true);
    assert.deepEqual(t.rounds.map(p=>p.order),orders);
  }
  for(const p of rounds(t)){
    assert.deepEqual([p.width,p.height,p.count,p.frames,p.backend,p.three,p.babylon],
      [960,540,3840,120,'WebGPU','0.180.0','8.30.0']);
    assert.deepEqual([p.opt,p.packStatic,p.profile,p.comparable],[true,true,false,true]);
    assert.equal(p.interval,file==='timer-check.json'?10000000:undefined);
    assert.match(p.browser,/HeadlessChrome[/]159[.]0[.]0[.]0/);
    for(const e of engines){
      const q=p.quality[e],d=p.devices[e],c=p.canvas[e];
      assert.deepEqual([d.vendor,d.architecture,d.fallback],['apple','metal-3',false]);
      assert.deepEqual([c.width,c.height,c.format],[960,540,'bgra8unorm']);
      assert.deepEqual(q.frames.map(f=>f.max),[0,0,0]);
      assert.ok(q.change.pctOver16>5);
      for(const key of metrics)assert.equal(p.timings[e][key].ms.length,key==='batched'?20:120);
    }
    for(const e of ['world','worldGPU']){
      const view=p[e+'Statistics'].views[0];
      assert.deepEqual([view.instances,view.triangles,view.draws],[3840,46080,1]);
      assert.equal(!!p.buildStats[e].layout.identityDirect,e==='worldGPU'&&file.startsWith('id-1-'));
      if(file.startsWith('td-')){
        const c=p.canvas[e],enabled=file.startsWith('td-1-');
        assert.deepEqual([p.transientDepth,c.transientDepth,c.transientBit,c.depthUsage],
          [enabled,enabled,32,enabled?48:20]);
      }
    }
    assert.equal(!!p.identityDirect,file.startsWith('id-1-'));
  }
  if(!diagnostic)for(const e of engines)for(const key of metrics)
    assert.deepEqual(pool(t.rounds,e,key),t.results[e][key],file+' '+e+' '+key);
}

const triple=q=>[q.median,q.p95,q.p99];
const values=(t,key)=>triple(t.results[subject][key]);
const delta=(a,b)=>b.map((v,i)=>+((v/a[i]-1)*100).toFixed(2));
function experiment(prefix){
  const files=Object.keys(trials).filter(f=>f.startsWith(prefix+'-'))
    .sort((a,b)=>a.slice(5).localeCompare(b.slice(5)));
  assert.deepEqual(files.map(f=>f[3]),['0','1','1','0']);
  const runs=files.map(f=>trials[f]);
  const out={files,htmlBytes:runs.map(t=>t.rounds[0].buildStats.worldGPU.htmlBytes)};
  for(const key of metrics){
    const abba=runs.map(t=>values(t,key));
    const merged=(x,y)=>triple(pool([...runs[x].rounds,...runs[y].rounds],subject,key));
    const off=merged(0,3),on=merged(1,2);
    const pairs=[[0,1],[3,2]];
    const faster=[0,0,0],ties=[0,0,0];
    for(const [a,b] of pairs)for(let i=0;i<6;i++){
      const at=j=>triple(pool([runs[j].rounds[i]],subject,key));
      const baseline=at(a);
      at(b).forEach((v,k)=>{
        if(v<baseline[k])faster[k]++;
        if(v===baseline[k])ties[k]++;
      });
    }
    out[key]={abba,deltaPct:pairs.map(([a,b])=>delta(abba[a],abba[b])),
      off,on,pooledDeltaPct:delta(off,on),fasterOf12:faster,tiesOf12:ties};
  }
  return out;
}
const diagnostic=trials['diagnostic.json'].timings[subject];
console.log(JSON.stringify({
  verifiedFiles:Object.keys(trials).length,subject,units:'ms',quantiles:['median','p95','p99'],
  intervalColumns:['interval','submitMedian','submitP95','singleMedian','singleP95','batchMedian','batchP95'],
  intervals:diagnostic.intervals?.groups,
  timerCheck:trials['timer-check.json'].results[subject],
  identity:experiment('id'),transient:experiment('td')
},null,2));
