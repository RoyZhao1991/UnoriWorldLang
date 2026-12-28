import {frame,refs,source,gpu} from './inputs.mjs';
import {cases,sum,key} from './cases.mjs';
import {evaluate} from './interval.mjs';
import {gradient,predict} from './gradient.mjs';
import {writeFileSync,readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {abs,hypot}=Math;
const file=new URL('./summary.json',import.meta.url);
const [mode,output]=process.argv.slice(2);
assert.ok(!mode||mode==='--save-summary'||mode==='--details'&&output,'[--details path | --save-summary]');
const fmt=x=>+x.toPrecision(6);
const over=x=>Math.abs(x)>.01;
function subsets(r,E){
 const fractions=E.roots.map(root=>sum(root.rgbRange.map(([a,b])=>(a+b)/2))/r.expected);
 const signs=E.roots.map(root=>Math.sign(root.determinant[0]));
 const observed=1+r.observed.field;
 const choices=[];
 for(let mask=1;mask<2**fractions.length;mask++){
  const selected=fractions.map((_,i)=>i).filter(i=>mask>>i&1);
  const ratio=sum(selected.map(i=>fractions[i]));
  choices.push({selected,ratio,delta:observed-ratio});
 }
 return {fractions,signs,observed,nearest:choices.sort((a,b)=>abs(a.delta)-abs(b.delta))[0]};
}
const pair=x=>Math.fround(x)+Math.fround(x-Math.fround(x));
const results=[],totals={};
for(const q of refs){
 const opts=cases(q),ref=opts.ref,f=frame(q),e=evaluate(ref),base=sum(q.rgb);
 assert.equal(e.roots.length,q.expected);
 assert.ok(e.rgbRange.every(([lo,hi],i)=>lo<=q.rgbRange[i][1]&&hi>=q.rgbRange[i][0]));
 const grad=gradient(q,e.roots),b=gradient(q,e.roots,5e-7);
 const delta=hypot(...grad.g.map((v,i)=>v-b.g[i]))/Math.max(1,hypot(...grad.g));
 assert.ok(delta<1e-5);
 const entry={key:key(q),kind:q.kind,count:q.expected,...grad,gradientChange:delta,observed:gpu(q),
   p:ref.screen,p32:opts.point32.screen,hit:opts.hit.screen,fma:opts.fma.screen,f,tests:{}};
 const F=Math.fround;
 entry.subsets=subsets(entry,e);
 const shift=d=>({...ref,screen:ref.screen.map((v,i)=>v+d(i,v))});
 const half=(i,v)=>Math.sign(grad.g[i])*2**(Math.floor(Math.log2(abs(v)))-24);
 opts.halfPlus=shift(half);
 opts.halfMinus=shift((i,v)=>-half(i,v));
 if(grad.world<1e-7){
  for(const side of [-1,1])for(const scale of [.95,1.05]){
   const z=evaluate(shift(i=>side*scale*grad.world*grad.g[i]/hypot(...grad.g)));
   const bounds=[0,1].map(j=>side*(sum(z.rgbRange.map(a=>a[j]))/base-1));
   assert.ok(scale<1 ? Math.max(...bounds)<.01 : Math.min(...bounds)>.01);
  }
 }
 opts.pair={screen:ref.screen.map(pair),sun:ref.sun.map(pair),time:pair(ref.time),C:pair,O:pair};
 opts.rawXYParams={...ref,sun:f.sun,O:F,C:F,time:F(F(1.4)*f.phase)};
 opts.wave={...ref,O:F,C:F,time:F(F(1.4)*f.phase)};
 opts.sunCastParams={...ref,O:F,C:F,time:F(F(1.4)*f.phase),sun:ref.sun.map(F)};
 for(const [k,v] of Object.entries(opts)){
  const z=k==='ref'?e:evaluate(v),range=[0,1].map(i=>sum(z.rgbRange.map(a=>a[i]))/base-1);
  const mid=sum(z.rgb)/base-1,bad=range[0]>.01||range[1]<-.01;
  const t=totals[k]??={over:0,unsure:0,changed:0,max:0,at:null};
  t.over+=+bad;t.unsure+=+(!bad&&(range[0]<-.01||range[1]>.01));t.changed+=+(z.roots.length!==q.expected);
  if(abs(mid)>t.max){t.max=abs(mid);t.at=key(q);}
  const linear=['point32','hit','fma','direction','cam','plane'].includes(k)?predict(q,grad.g,v.screen):k==='origin'?grad.g[0]*(3.6-F(3.6))+grad.g[1]*(.6-F(.6)):undefined;
  entry.tests[k]={err:mid,lo:range[0],hi:range[1],roots:z.roots.length,linear};
 }
 results.push(entry);
}
results.sort((a,b)=>a.world-b.world);
const unstable=results.filter(r=>over(r.observed.field));
const sensitive=results.filter(r=>r.world<1e-7);
const witness=unstable.filter(r=>r.world>=1e-7);
const summary={
 source,
 samples:results.length,
 totals:Object.fromEntries(Object.entries(totals).map(([k,x])=>[k,{...x,max:fmt(x.max)}])),
 gradientChange:fmt(Math.max(...results.map(r=>r.gradientChange))),
 gradientToleranceProbes:sensitive.length,
 halfUlpRisk:results.filter(r=>r.worst>.01).map(r=>r.key),
 castFailures:results.filter(r=>over(r.tests.point32.err)).map(r=>r.key),
 measuredFailures:unstable.length,
 subsetMatches:witness.map(({key,subsets:{fractions,signs,observed,nearest}})=>({
   key,signs,fractions:fractions.map(fmt),observed:fmt(observed),selected:nearest.selected,delta:fmt(nearest.delta)
 })),
 sensitive:sensitive.map(({key,kind,count,g,world,pixel,p,p32,observed,tests:t})=>({
  key,kind,count,g:g.map(fmt),world:fmt(world),pixel:fmt(pixel),d:p32.map((v,i)=>fmt(v-p[i])),
  linear:fmt(t.point32.linear),cast:fmt(t.point32.err),hit:fmt(t.hit.err),sun:fmt(t.sun.err),observed:fmt(observed.field)
 }))
};
assert.ok(Object.values(totals).every(t=>!t.unsure));
assert.ok(!totals.ref.over&&!totals.pair.over);
assert.ok(witness.every(r=>Math.abs(r.subsets.nearest.delta)<.002));
if(mode==='--save-summary')writeFileSync(file,JSON.stringify(summary,null,2)+'\n');
else {
 const saved=JSON.parse(readFileSync(file));
 // Newer builds can have a different module digest. Compare the source,
 // frame input digest, panel, reference evidence, thresholds and outcomes.
 const stable=({source:{wasm,...source},gradientChange,...rest})=>({source,...rest});
 assert.deepEqual(stable(summary),stable(saved));
 if(mode==='--details')writeFileSync(output,JSON.stringify({summary,results})+'\n');
}
console.log('Compiled module matches archived trace:',source.wasm===source.archivedWasm);
console.log('Samples:',summary.samples,'half-ulp risk:',summary.halfUlpRisk.length,'field failures:',unstable.length);
console.table(summary.totals);
console.table(summary.sensitive.map(({key,world,pixel,linear,cast,hit,sun,observed})=>({key,world,pixel,linear,cast,hit,sun,observed})));
