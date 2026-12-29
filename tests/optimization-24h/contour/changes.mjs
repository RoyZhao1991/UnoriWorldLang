// Do not pool changes with the many frames on which text stays the same.
// Pair the actual simulation step across modes even if only one worker hit.
import assert from 'node:assert/strict';
import {load,read} from '../glyph/pack.mjs';
import {join} from 'node:path';
const runs=load(read(join(process.argv[2],'cycles.json.gz')));
const n=x=>+x.toFixed(2);
const median=a=>{
  const b=a.slice().sort((x,y)=>x-y);
  return n((b[(b.length-1)>>1]+b[b.length>>1])/2);
};
function stats(rows,k){
  const b=rows.map(r=>r[k]).sort((x,y)=>x-y);
  if(!b.length)return '-';
  return [median(b),b[Math.ceil(b.length*.95)-1],b[Math.ceil(b.length*.99)-1]].map(n).join('/');
}
for(const width of [1920,3840]){
  const group=runs.filter(d=>d.width===width);
  const rounds=new Set(group.map(t=>t.round));
  assert.equal(group.length,rounds.size*2);
  const sets=new Map();
  const slow=[];
  function observe(name,x,y){
    if(!sets.has(name))sets.set(name,[]);
    sets.get(name).push([x,y]);
  }
  for(const round of rounds){
    const [a,b]=['base','next'].map(id=>group.find(r=>r.round===round&&r.id===id));
    assert.deepEqual(a.outputs,b.outputs);
    assert.equal(a.switches.length,b.switches.length);
    assert.equal(a.switches.length,29);
    const kind=s=>s.cache?'cache':s.ready?'worker':'sync';
    for(const [j,x]of a.switches.entries()){
      const y=b.switches[j];
      assert.deepEqual([x.step,x.text,x.state],[y.step,y.text,y.state]);
      const p=a.rows[x.step-1],q=b.rows[y.step-1];
      const mode=kind(x)+' → '+kind(y);
      observe('all changes',p,q);
      if(!j)observe('first',p,q);
      observe(mode,p,q);
      slow.push({round,step:x.step,value:x.text,mode,submit:[n(p[1]),n(q[1])],
        complete:[n(p[2]),n(q[2])],interval:[n(p[3]),n(q[3])]});
    }
  }
  const rows=[];
  for(const [name,pairs]of sets){
    const both=k=>[0,1].map(j=>stats(pairs.map(p=>p[j]),k)).join(' → ');
    const faster=k=>pairs.filter(([p,q])=>q[k]<p[k]).length;
    rows.push({name,n:pairs.length,submit:both(1),complete:both(2),interval:both(3),
      submitWins:faster(1),completionWins:faster(2)});
  }
  console.log(width,'median/P95/P99, ms');
  console.table(rows);
  // The rAF that follows the submission can miss a refresh. Keep it
  // distinct from the asynchronous queue callback and the CPU duration.
  const counts=[];
  for(const id of ['base','next']){
    const runs=group.filter(t=>t.id===id);
    for(const [phase,select]of [
      ['all',r=>r.rows],
      ['change',r=>r.switches.map(s=>r.rows[s.step-1])],
      ['one frame after',r=>r.switches.flatMap(s=>r.rows[s.step]?[r.rows[s.step]]:[])]
    ]){
      const list=runs.flatMap(select);
      const over=(i,t)=>list.reduce((n,row)=>n+(row[i]>t),0);
      counts.push({id,phase,n:list.length,submitOver60Hz:over(1,1000/60),
        doneOver60Hz:over(2,1000/60),doneOver30Hz:over(2,1000/30),
        intervalOver25ms:over(3,25),longestInterval:n(Math.max(...list.map(row=>row[3])))});
    }
  }
  console.table(counts);
  const rank=(field,j)=>slow.slice().sort((x,y)=>y[field][j]-x[field][j]).slice(0,4);
  for(const field of ['submit','complete'])for(const j of [0,1]){
    console.log(field,j?'candidate':'base',JSON.stringify(rank(field,j)));
  }
}
