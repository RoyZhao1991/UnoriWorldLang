// Offline audit of both orders, keeping source and measured output tied together.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {digest} from '../scatter-beam.mjs';
import {compile,defaultRead} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {fileURLToPath} from 'node:url';
const path=p=>fileURLToPath(new URL('../../'+p,import.meta.url));
const read=p=>JSON.parse(readFileSync(path('evidence/'+p+'.json')));
const files={before:'tests/form-order/before.wl',after:'evidence/cb016da/form-order.wl'};
const audit=read('cb016da/form-order'),reports=['form-order.compare','form-order.reverse'].map(read);
const stats=values=>{
  const a=values.slice().sort((x,y)=>x-y),n=a.length;
  assert.ok(n>0&&a.every(x=>Number.isFinite(x)&&x>=0));
  return {n,mean:a.reduce((x,y)=>x+y,0)/n,p50:(a[(n-1)>>1]+a[n>>1])/2,
    p95:a[Math.ceil(n*.95)-1],p99:a[Math.ceil(n*.99)-1],max:a[n-1]};
};
for(const [label,file] of Object.entries(files)){
  // Preserve the recorded module name in the Wasm and standalone page.
  const entry=path(label==='after'?'examples/form-order/main.wl':file);
  const c=compile(entry,{portable:true,readFile:name=>name===entry?readFileSync(path(file),'utf8'):defaultRead(name)});
  assert.deepEqual(c.diags.json(),[]);
  const hashes={source:digest(readFileSync(path(file))),wasm:digest(c.wasm),page:digest(webPage(c))};
  for(const report of reports){
    const {compileAndPackageMs,...saved}=report.inputs[label];
    assert.ok(compileAndPackageMs>0);
    assert.deepEqual(hashes,saved);
  }
}
assert.equal(audit.debug.sha256,reports[0].inputs.after.page);
const fmt=(_,v)=>typeof v==='number'?Number(v.toFixed(3)):v;
for(const width of [1920,3840]){
  const target=reports[0].results[width];
  const all=reports.flatMap((r,i)=>{
    const {adapter,runs,quality}=r.results[width];
    assert.deepEqual(adapter,target.adapter);
    assert.equal(adapter.width,width);assert.equal(adapter.height,width*9/16);
    assert.equal(adapter.isFallbackAdapter,false);assert.equal(adapter.packed,true);
    assert.deepEqual(quality,target.quality);
    assert.deepEqual(quality.map(x=>x.beat),[72,212,334,369,394,584,692,890,1123,1356]);
    assert.deepEqual(runs.map(x=>x.id),i?['after','before','before','after']:['before','after','after','before']);
    for(const x of quality){
      for(const h of [x.image.hdr,x.image.rgba,x.hud,x.state])assert.match(h,/^[0-9a-f]{64}$/);
      assert.equal(x.image.samples,4);
      assert.equal(x.image.hdrFormat,'rg11b10ufloat');
    }
    for(const r of runs){
      assert.equal(r.rows.length,120);
      for(const [cpu,total] of r.rows)assert.ok(total>=cpu&&cpu>=0);
    }
    return runs;
  });
  const pooled={};
  for(const version of ['before','after']){
    const runs=all.filter(r=>r.id===version),rows=runs.flatMap(r=>r.rows);
    pooled[version]={boot:stats(runs.map(r=>r.bootMs)),cpu:stats(rows.map(r=>r[0])),
      latency:stats(rows.map(r=>r[1])),wait:stats(rows.map(r=>r[1]-r[0]))};
  }
  const live=read(width===1920?'cb016da/sprint/playback':'cb016da/sprint/playback-4k');
  assert.equal(live.page,audit.release.sha256);
  assert.deepEqual(live.size,[width,width*9/16]);assert.equal(live.cycles,2);
  assert.ok(live.ticks>=2880&&live.maxStep<=6);assert.deepEqual(live.issues,[]);
  const changes=live.changes.slice(1);
  const byHit=hit=>stats(changes.filter((x,i)=>(x.cacheHits>live.changes[i].cacheHits)===hit).map(x=>x.intervalMs));
  console.log(JSON.stringify({width,pooled,callbacks:live.callbacks,intervals:live.intervalsMs,
    change:{miss:byHit(false),hit:byHit(true)}},fmt));
}
