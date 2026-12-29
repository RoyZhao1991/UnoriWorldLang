// Alternate sessions on the same physical files and host under Node. Change
// one actual source value on each round, follow the binding and its consumers,
// then repeat the query in a new order. Both arms enable function reuse.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {editSession} from '../../../src/edit-session.mjs';
import {ROOT} from '../../util.mjs';
const tasks=[
  ['gauge','speed:f32=1.0','speed:f32=1.2','main.speed','dial.height','main.height','main.elapsed'],
  ['signal-gain','trim:i32=0','trim:i32=1','main.trim','main.band','main.level','main.voice'],
  ['light-lab','angle:i32=42','angle:i32=43','main.angle','main.passed','main.reflected','main.landing'],
  ['orbit-domains/world','swing:f32=0.48','swing:f32=0.49','main.swing','main.phase','main.fifth','main.speed'],
  ['shore-power','voltage=24 with','voltage=25 with','main.voltage','main.amperes','main.slide','main.peak'],
  ['form-order','lift:f32=1.6','lift:f32=1.7','main.lift','main.degree','main.gap','main.figure']
];
const digest=s=>createHash('sha256').update(s).digest('hex');
const utc=new Date().toISOString();
const path=process.argv[2],rounds=path?Number(process.env.WL_ROUNDS??48):2;
assert.ok(rounds>=2&&rounds%2===0);
const results=[];
for(const [dir,a,b,...symbols] of tasks){
  const file=join(ROOT,'examples',dir,'main.wl');
  const source=readFileSync(file,'utf8');
  const sessions=[false,true].map(contextCache=>editSession(file,{semantic:true,contextCache}));
  const edit=(s,r)=>s({replace:[r%2?[b,a]:[a,b]]});
  function trial(i,round){
    const start=performance.now(),session=sessions[i];
    const d=edit(session,round);
    const editMs=performance.now()-start;
    assert.deepEqual(d.errors,[],d.render());
    const times=[],digests=[],hits=[];
    for(let k=0;k<symbols.length;k++){
      const name=symbols[(round+k)%symbols.length];
      const t=performance.now();
      const check=session({context:name});
      const json=JSON.stringify(check.context);
      times.push(performance.now()-t);
      assert.ok(check.context.ok,name+' '+json.slice(0,110));
      digests.push(digest(json));
      hits.push(!!check.incremental.contextReused);
    }
    assert.deepEqual(hits,[false,!!i,!!i,!!i]);
    return {editMs,times,hits,digests};
  }
  const pairs=[];
  for(let r=0;r<rounds+8;r++){
    const p=[];
    // Reverse which version sees each source edit first on successive pairs.
    for(const id of ((r>>1)^r)&1?[1,0]:[0,1])p[id]=trial(id,r);
    assert.deepEqual(p[0].digests,p[1].digests);
    if(r>=8)pairs.push(p);
  }
  const sum=a=>a.reduce((v,t)=>v+t,0);
  const median=a=>{a.sort((x,y)=>x-y);return (a[(a.length-1)>>1]+a[a.length>>1])/2;};
  const row=f=>[0,1].map(id=>+median(pairs.map(p=>f(p[id]))).toFixed(3));
  const total=t=>t.editMs+sum(t.times);
  const wins=pairs.filter(p=>total(p[1])<total(p[0])).length;
  console.log(dir,{wins,elapsed:row(total),edit:row(t=>t.editMs),first:row(t=>t.times[0]),followups:row(t=>sum(t.times.slice(1)))});
  results.push({dir,source:digest(source),edit:[a,b],symbols,pairs});
}
if(path)writeFileSync(path,JSON.stringify({utc,node:process.version,arch:process.arch,rounds,results})+'\n',{flag:'wx'});
