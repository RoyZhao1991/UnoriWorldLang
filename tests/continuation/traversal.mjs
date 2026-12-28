// The shipping change affects traversal only. Any different pixel fails.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {existsSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {stats as quantiles} from '../beam-cost.mjs';
import {frame} from '../grazing-replay.mjs';
import {openPages} from '../scatter-beam.mjs';
import {pairedTiming} from '../paired-timing.mjs';
import {archive,editions} from './editions.mjs';
import {frames} from './bands.mjs';

const [mode='--audit',dir=archive]=process.argv.slice(2);
assert.ok(['--run','--audit','--repeat'].includes(mode));
const names=['original','guided'];
await editions(names,async input=>{
  const {pages,info}=input;
  const file=join(dir,'traversal.json');
  const {measure,check}=pairedTiming({names,...input,keys:[],faces:40,
    resources(id,s,base){for(const k of ['gpu','host','patches'])assert.equal(s[k],base[k]);},
    compare(){assert.fail('Unexpected difference in traversal control');}
  });
  const sequence=[...frames,...[1920,3840].flatMap(w=>[1,5].map(t=>({w,t})))];
  if(mode==='--run'){
    assert.ok(!existsSync(file));mkdirSync(dir,{recursive:true});
    const shots={original:[],guided:[]};
    for(const w of new Set(sequence.map(r=>r.w))){
      await openPages(w,pages,async open=>{
        for(const id of names)await open(id,async p=>{
          let last=0;
          for(const {t} of sequence.filter(r=>r.w===w)){
            if(t>last)assert.ok(!await p.ev('wl.step('+(t-last)+')'));
            last=t;
            const f=await p.ev('('+frame+')(0,'+w+')',120000);
            const pruned=await p.ev('wl.world.cinema.stats.rayPrunedNodes??0');
            shots[id].push({w,f,pruned});
          }
        });
      });
      console.log(w,'captured');
    }
    for(const [i,x] of shots.guided.entries())assert.deepEqual(x.f,shots.original[i].f);
    const cost=await measure(320);
    writeFileSync(file,JSON.stringify({info,shots,cost})+'\n',{flag:'wx'});
  }
  const data=JSON.parse(readFileSync(file));
  assert.deepEqual(data.info,info);
  for(const id of names)assert.equal(data.shots[id].length,sequence.length);
  for(const [i,{w,t}] of sequence.entries()){
    const a=data.shots.original[i],b=data.shots.guided[i];
    assert.deepEqual(a.f,b.f);assert.equal(a.pruned,0);assert.ok(b.pruned>0);
    assert.deepEqual([a.w,b.w,b.f.ticks,b.f.faces],[w,w,t,40]);
    assert.ok(!b.f.adapter.fallback);
    for(const k of ['hdr','rgba'])assert.match(b.f[k],/^[a-f0-9]{64}$/);
  }
  const all=[data.cost];
  for(let i=1;i<=3;i++){
    const extra=join(dir,'repeat-'+i+'.json');
    if(mode==='--repeat'){
      assert.ok(!existsSync(extra));
      const round=await measure(320);
      check(round,320);
      writeFileSync(extra,JSON.stringify(round)+'\n',{flag:'wx'});
    }
    if(existsSync(extra))all.push(JSON.parse(readFileSync(extra)));
  }
  const totals={};
  for(const id of names){
    const samples=all.flatMap(d=>d.runs.filter(r=>r.id===id).flatMap(r=>r.samples));
    const ms=n=>samples.filter(s=>s.n===n).flatMap(s=>s.rows.map(pair=>pair[1]));
    const batched=ms(8);
    totals[id]={...quantiles(ms(1)),fps:8000*batched.length/batched.reduce((s,n)=>s+n,0)};
  }
  console.log(JSON.stringify({totals}));
  for(const round of all){
    const stats=check(round,320);
    assert.ok(stats.deltas.every(d=>!d.rgba&&!d.hdr));
    console.log(JSON.stringify({ratio:stats.guided.fps/stats.original.fps,...stats}));
  }
});
