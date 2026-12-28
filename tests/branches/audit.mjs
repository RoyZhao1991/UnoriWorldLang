import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {ROOT} from '../util.mjs';
import {editions} from '../projection/editions.mjs';
import {pair} from './build.mjs';
import {samples,analyze} from './range.mjs';
const [dir=join(ROOT,'evidence/branches')]=process.argv.slice(2);
const read=s=>JSON.parse(readFileSync(join(dir,s+'.json')));
const {info}=await pair();
const q=read('quality'),table=samples();
assert.deepEqual(q.info,info);
const kinds=['trace','field','projected'];
const total=v=>v.reduce((s,x)=>s+x,0);
const median=a=>(a[(a.length-1)>>1]+a[a.length>>1])/2;
const fmt=v=>+v.toFixed(4);
const expected=JSON.parse(readFileSync(join(ROOT,'evidence/continuation/forward.json'))).rows
  .concat(JSON.parse(readFileSync(join(ROOT,'evidence/projection/certificate.json'))).points.map(r=>({...r,kind:'hidden'})));
assert.equal(q.rows.length,52*3);
const rowsFor=k=>q.rows.filter(r=>r.k===k);
const at=(k,w,t)=>q.rows.find(r=>r.k===k&&r.w===w&&r.t===t);
for(const [i,k] of kinds.entries()){
  const rows=rowsFor(k),sum={},checks={};
  assert.equal(new Set(rows.map(r=>[r.w,r.t].join('/'))).size,52);
  for(const r of rows){
    assert.equal(r.faces,40);
    assert.equal(r.t,r.ticks);
    assert.equal(r.state,at('trace',r.w,r.t).state);
    assert.ok(!r.adapter.fallback);
    if(r.errors)for(const [id,n] of Object.entries(r.errors))sum[id]=(sum[id]??0)+n;
    const refs=expected.filter(p=>p.w===r.w&&p.t===r.t);
    assert.equal(r.points.length,refs.length);
    for(const [idx,p] of r.points.entries()){
      const ref=refs[idx];
      assert.deepEqual([p.x,p.y,p.kind,p.expected],[ref.x,ref.y,ref.kind,ref.rgb]);
      const stat=checks[p.kind]??={n:0,ok:0};
      stat.n++;stat.ok+=+(Math.abs(total(p.rgb)/total(p.expected)-1)<=.01);
    }
  }
  const result=analyze(table,rows,k);
  assert.deepEqual(result,q.comparison[i]);
  assert.equal(sum.n,1403517);
  assert.equal(total(Object.values(checks).map(r=>r.n)),164);
  console.log(k,{seams:[sum.zeros,sum.falseLit,sum.bad+sum.over],checks,
    triple:[result.n,result.under,result.over,result.p99,result.max]});
}
for(const [k,name] of [['field','previous'],['projected','current']]){
  const patches=(name==='previous'?['probe']:['solver','probe']).map(n=>join(ROOT,'evidence/branches',n+'.patch'));
  const ref=await editions(false,patches),p=read(name);
  assert.deepEqual(p.info,ref.info);
  assert.equal(p.rows.length,42);
  const stats={points:0,equalCount:0,matched:0,expected:0,found:0};
  const seen=new Set();
  for(const row of p.rows){
    const frame=at(k,row.w,row.t);
    for(const name of ['state','hdr','rgba','ticks','faces'])assert.equal(row[name],frame[name]);
    assert.equal(frame.points.length,row.values.length);
    for(const [idx,r] of row.values.entries()){
      const point=frame.points[idx];
      assert.deepEqual([r.kind,r.x,r.y,r.observed,r.expected],[point.kind,point.x,point.y,point.rgb,point.expected]);
      const id=[row.w,row.t,r.x,r.y,r.kind].join('/');
      assert.ok(!seen.has(id));seen.add(id);
      const b=expected.find(v=>v.kind===r.kind&&v.w===row.w&&v.t===row.t&&v.x===r.x&&v.y===r.y);
      const branches=b.branches?.map(z=>z.slice(0,3))??b.roots.map(m=>[...m.exit,total(m.J)/2]);
      assert.deepEqual(r.branches,branches);
      const actual=r.attempts.filter(v=>v[7]===1);
      assert.equal(actual.length,r.count);
      stats.points++;stats.equalCount+=+(actual.length===branches.length);
      stats.expected+=branches.length;stats.found+=actual.length;
      const used=new Set();
      for(const [x,y,j] of actual){
        const dist=branches.map(([a,b])=>Math.hypot(x-a,y-b));
        const nearest=dist.indexOf(Math.min(...dist));
        if(!used.has(nearest)&&branches[nearest][2]*j>0){
          stats.matched++;used.add(nearest);
        }
      }
    }
  }
  assert.equal(stats.points,164);
  assert.equal(stats.expected,264);
  console.log(k,stats);
}
if(process.env.WL_QUALITY_ONLY!=='1')for(const w of [320,1920,3840]){
  const a=read('cost-'+w);
  assert.deepEqual(a.info,info);
  assert.deepEqual(a.rows.map(x=>x.k),[...kinds,...kinds.toReversed()]);
  const report=(k,all)=>{
    const group=all.filter(r=>r.k===k);
    for(const {run,before,after} of group){
      assert.equal(run.frames,run.latency.length+2*run.batch);
      assert.equal(run.projections,k==='trace'?0:run.frames);
      assert.equal(after.ticks,run.frames+1);
      assert.equal(after.state,all[0].after.state);
      for(const key of ['hdr','rgba','state','bytes']){
        assert.equal(before[key],at(k,w,0)[key]);
        assert.equal(after[key],group[0].after[key]);
      }
    }
    const a=group.flatMap(r=>r.run.latency).sort((a,b)=>a-b);
    const n=total(group.map(r=>r.run.batch*2));
    assert.equal(a.length,n);
    const pct=p=>fmt(a[Math.ceil(a.length*p)-1]);
    const fps=n*1000/total(group.flatMap(r=>r.run.blocks));
    console.log(w,k,n,fmt(fps),fmt(median(a)),pct(.95),pct(.99),group[0].after.bytes);
  };
  kinds.forEach(k=>report(k,a.rows));
  if(w!==320){
    const b=read('steady-'+w);
    assert.deepEqual(b.info,info);
    assert.equal(b.rows[0].run.frames,256);
    report('projected',b.rows);
  }
}
