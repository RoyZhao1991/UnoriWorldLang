// No CPU proposals or corrections. Compare the actual packed candidates,
// including duplicates and overflow, against independent interval enclosures.
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {edition} from './edition.mjs';
import {instantiate} from '../../wl.mjs';
import {ports} from '../../runtime/ports.js';
import {ROOT} from '../util.mjs';
import {openPages,digest} from '../scatter-beam.mjs';
import {ticks,collect,build} from '../branches/fold-lines.mjs';
import {rgb} from '../branches/precision.mjs';
import {forward} from '../triptych-reference.mjs';
import {certify,disk} from '../projection/cert/disks.mjs';

// --audit evidence/equation/refine.json --refine replays the isolated
// grouped experiment. --measure NEW.json --refine only creates new files.
export async function runSearch(mode='--cpu',path,variant,onIssue){
  assert.ok([undefined,'--previous','--refine'].includes(variant));
  const refine=variant==='--refine';
  path??=join(ROOT,'evidence/equation',refine?'refine.json':'search.json');
  assert.ok(['--cpu','--quick','--measure','--audit'].includes(mode));
  const {c,page}=await edition(variant==='--previous',refine,refine);
  const p=instantiate(c);p.init();
  const api=ports(p).api;
  const rows=[];
  for(const t of mode==='--quick'?[0]:ticks){
    const f=collect(t);
    const angle=.033*Math.sin(.52*f.s),a=Math.cos(angle),b=Math.sin(angle);
    for(const q of f.pixels){
      const origin=[q.p[0]+3*a,q.p[1]+3*b];
      const parameters=[origin[0]-3.6,origin[1]-.6,-.6*a,-.6*b].map(Math.fround);
      rows.push({q,f,origin,parameters});
    }
  }
  assert.equal(rows.length,mode==='--quick'?364:11516);
  const parameters=new Float32Array(rows.flatMap(r=>r.parameters));
  const choices=[9,25];
  const settings=(i,trials)=>[rows[i].f.s,Math.fround(1e-7),trials,Math.fround(.065)];
  const options=trials=>new Float32Array(rows.flatMap((r,i)=>settings(i,trials)));
  function cpu(trials){
    const data=new Float32Array(rows.length*16);
    for(const [i,r] of rows.entries()){
      api.write({parameters:r.parameters,settings:settings(i,trials)});p.tick();
      const {first,second,third,fourth}=api.read();
      data.set([...first,...second,...third,...fourth],i*16);
    }
    return data;
  }
  const results=choices.map(cpu);
  const key={wasm:digest(c.wasm),page:digest(page),inputs:digest(parameters),
    choices:choices.map(n=>[n,digest(options(n))]),n:rows.length};
  let saved;
  const toggle=(buffer,index)=>{
    const x=Buffer.from(buffer),y=Buffer.from(results[index].buffer);
    assert.equal(x.length,y.length);
    for(let j=0;j<x.length;j++)x[j]^=y[j];
    return x;
  };
  if(mode==='--measure'){
    const dispatch=async(n,a,b)=>{
      const g=wl.world.compute,decode=x=>new Float32Array(Uint8Array.fromBase64(x).buffer);
      g.write('queries',decode(a));g.write('options',decode(b));
      if(await wl.step(1))throw Error('failed compute step');
      const words=await g.read('results',0,4*n);
      return new Uint8Array(words.buffer,words.byteOffset,words.byteLength).toBase64();
    };
    await openPages(320,{model:page},async open=>open('model',async browser=>{
      const adapter=await browser.ev('wl.world.metrics().adapter');
      assert.ok(!adapter.fallback);saved={key,adapter,deltas:[]};
      for(const [i,n] of choices.entries()){
        const args=[rows.length,...[parameters,options(n)].map(x=>Buffer.from(x.buffer).toString('base64'))];
        const bytes=await browser.ev('('+dispatch+')(...'+JSON.stringify(args)+')',90000);
        const delta=toggle(Buffer.from(bytes,'base64'),i);
        saved.deltas.push(gzipSync(delta).toString('base64'));
      }
    }));
  }else if(mode==='--audit'){
    saved=JSON.parse(readFileSync(path));
    assert.deepEqual(saved.key,key);assert.ok(!saved.adapter.fallback);
  }
  // Only now construct the references. Each proposed box must intersect one
  // and only one independently enclosed root and have its orientation.
  const maps=new Map();
  for(const row of rows){
    const {q,f}=row;
    if(!maps.has(f))maps.set(f,build(f,{refine:0,margin:0,jTol:1e-5,fTol:1e-8}));
    const {roots}=maps.get(f).query(q);
    assert.ok(certify(f.model,...q.p,roots,3));
    row.boxes=roots.map(root=>disk(f.model,...q.p,root));
    row.negative=roots.map(root=>root.jacobian<0);
    row.color=rgb(roots,q.p);
    if(onIssue)row.roots=roots;
  }
  const overlap=(a,b)=>a[0]<=b[1]&&b[0]<=a[1]&&a[2]<=b[3]&&b[2]<=a[3];
  function score(data,n,backend){
    const r={trials:n,digest:digest(data),queries:rows.length,expected:3*rows.length,
      branches:0,missingNegative:0,failedStarts:0,redundant:0,unverified:0,overflow:0,exactSet:0,within1:0};
    for(const [i,{q,f,origin,boxes,negative,color}] of rows.entries()){
      const x=data.subarray(i*16,i*16+16),count=x[3];
      assert.ok(Number.isInteger(count)&&count>=0&&count<=4&&x.every(Number.isFinite));
      assert.equal(x[15],x[11]>0?7:6);
      r.failedStarts+=x[7];r.overflow+=+(x[11]>0);
      const seen=new Set(),actual=[],idsBySlot=[];
      for(let j=0;j<count;j++){
        const u=origin[0]+x[j*4],v=origin[1]+x[j*4+1],jacobian=x[j*4+2];
        const b=disk(f.model,...q.p,{u,v,jacobian});
        const ids=[0,1,2].filter(k=>b&&overlap(b,boxes[k])&&negative[k]===(jacobian<0));
        if(onIssue)idsBySlot.push(ids.length===1?ids[0]:null);
        if(ids.length!==1){r.unverified++;continue;}
        if(seen.has(ids[0])){r.redundant++;continue;}
        seen.add(ids[0]);
        actual.push({...forward(u,v,f.s),jacobian});
      }
      r.branches+=seen.size;
      r.missingNegative+=negative.filter((neg,k)=>neg&&!seen.has(k)).length;
      if(count!==3||seen.size!==3||x[11]){
        onIssue?.({backend,n,row:rows[i],x,idsBySlot});
        continue;
      }
      r.exactSet++;
      const error=Math.max(...rgb(actual,q.p).map((x,j)=>Math.abs(x/color[j]-1)));
      if(error<=.01)r.within1++;
      else onIssue?.({backend,n,row:rows[i],x,idsBySlot,error});
      if(!r.worst||r.worst.error<error)r.worst={t:q.t,x:q.x,y:q.y,error};
    }
    assert.ok(r.branches>0&&r.within1>0);
    return r;
  }
  const reports={cpu:results.map((d,i)=>score(d,choices[i],'cpu'))};
  if(saved)reports.gpu=saved.deltas.map((delta,i)=>{
    const bytes=toggle(gunzipSync(Buffer.from(delta,'base64'),{maxOutputLength:rows.length*64}),i);
    return score(new Float32Array(bytes.buffer,bytes.byteOffset,bytes.length/4),choices[i],'gpu');
  });
  if(mode==='--measure')writeFileSync(path,JSON.stringify({...saved,reports},null,2)+'\n',{flag:'wx'});
  if(mode==='--audit')assert.deepEqual(reports,saved.reports);
  return reports;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,...args]=process.argv.slice(2);
  const path=args[0]?.startsWith('--')?undefined:args.shift();
  assert.ok(args.length<=1);
  console.log(JSON.stringify(await runSearch(mode,path,args[0])));
}
