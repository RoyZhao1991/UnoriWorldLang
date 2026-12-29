import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {src} from './main-roles/tests/util.mjs';
import {sha,same,build} from './main-roles/tests/optimization-24h/spatial/harness.mjs';
const read=n=>readFileSync('./cohort-source/'+n+'.wl','utf8');
const law=read('medium');
const variants=['main-roles-env','main-roles-group','main-roles-meter'];
const compilers=await Promise.all(variants.map(async p=>(await import('./'+p+'/src/compile.mjs')).compile));
const base=read('main');
const copy=base.slice(base.indexOf('network'),base.indexOf('input strength')).replace("network supply","network spare").replace('body a,b,c,d,e','body a,c,b,d,e');
const text=base.replace('  body a,b,c,d,e\n','').replace('input strength',copy+'input danger:i32= -1\ninput strength').replace('output current:', 'output backup:f32=0.0\noutput current:').replace('    current=q.contact','    current=q.contact\n    let u=spare(sampleCell(0,danger),sampleCell(1,danger),sampleCell(2,danger),sampleCell(3,danger),m.Cell{index:4},bath,drive)\n    backup=u.a');
function run(opt){
 const worlds=compilers.map(compiler=>build({text},{...src(text,{'medium.wl':law}),compiler,opt}));
 const [a,b,c]=worlds;
 const all=worlds.map(w=>w.c.report.relationCache);
 const owner=all[2].filter(r=>r.cohort).map(r=>r.cohort);
 assert.equal(owner.length,2);
 assert.equal(new Set(owner.map(p=>p.base)).size,2);
 assert.equal(new Set(owner.map(p=>p.meter)).size,2);
 const get=k=>owner.map(p=>c.w.i32[p[k]>>2]);
 const trace=[];
 function step(input,expected,valid,trap=false){
   const old=get('meter'),caught=[];
   for(const w of worlds){
     if(trap){
       assert.throws(()=>w.step(input),/division by zero/);
       caught.push(w.w.i32[0]);
     }else assert.equal(w.step(input).status,0);
   }
   const hits=get('meter').map((x,i)=>x-old[i]);
   assert.deepEqual(hits,expected);
   assert.deepEqual(get('base'),valid);
   assert.ok(new Set(caught).size<2);
   for(let i=1;i<worlds.length;i++){
    const w=worlds[i];
    same([a,w]);
    assert.deepEqual(a.counters(),w.counters());
    for(const record of all[0]){
      const start=record.base>>2;
      assert.deepEqual(w.w.i32.subarray(start,start+record.words),a.w.i32.subarray(start,start+record.words));
    }
   }
   trace.push({input,hits,valid,caught,state:sha(a.state)});
 }
 step({},[0,0],[1,1]);
 step({drive:2},[1,1],[1,1]);
 step({danger:2},[1,0],[1,0],true);
 step({danger:2,gap:true},[0,0],[1,0],true);
 step({danger:-1},[1,0],[1,1]);
 step({trouble:3},[0,0],[0,1],true);
 step({trouble:3,danger:0},[0,0],[0,1],true);
 step({trouble:-1},[0,0],[1,0],true);
 step({danger:-1},[1,0],[1,1]);
 step({weight:2},[0,1],[1,1]);
 step({film:2},[1,1],[1,1]);
 step({strength:[0,1,0]},[0,0],[1,1]);
 return {trace,opt,owner,source:sha(text),law:sha(law),bodies:b.c.report.networks.map(n=>n.spatial?.bodies)};
}
const runs=[true,false].map(run);
assert.deepEqual(runs[0].trace,runs[1].trace);
console.log(JSON.stringify({runs}));
