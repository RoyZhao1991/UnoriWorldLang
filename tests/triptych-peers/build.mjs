import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,overlay} from '../util.mjs';
import {compile} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {validate} from '../../verify/index.mjs';
import {browserBuilder} from '../../src/inverse-web.mjs';
import {digest} from '../scatter-beam.mjs';
import {seconds} from '../branches/fold-lines.mjs';
import {first,last,W,H} from '../branches/fold-lines.mjs';

export const versions={world:'WorldLang',babylon:'8.30.0',three:'180'};
export const ids=Object.keys(versions);
export const orders=ids.flatMap(a=>{
  const [b,c]=ids.filter(x=>x!==a);
  return [[a,b,c],[a,c,b]];
});

// Wire the checked storage entry into a TSL function. Only resource syntax
// and the entry annotation differ, not any optical formula or iteration.
function linked(job,buffers){
  const args=[job.target,...job.reads],names=[];
  const code=job.code.replace(/^@group\(0\) @binding\(0\) var<uniform> stamp:Stamp;$/m,'');
  assert.doesNotMatch(code,/\bstamp\b/);
  let module=code.replace(/^@group\(0\) @binding\((\d+)\) var<storage,(read_write|read)> (\w+):array<(\w+)>;$/gm,
    (_,binding,access,name,type)=>{
      assert.equal(Number(binding),names.length+1);
      assert.equal(access,names.length?'read':'read_write');
      assert.equal(type,buffers[args[names.length]].width===1?'f32':'vec4f');
      names.push(name);return '';
    });
  assert.equal(names.length,args.length);
  for(const [i,name] of names.entries()){
    module=module.replace(new RegExp('\\b'+name+'(?=\\s*\\[)','g'),'wlData'+i+'.value');
  }
  const [lib,body,...rest]=module.split('@compute @workgroup_size(64) fn run(@builtin(global_invocation_id) id:vec3u)');
  assert.ok(body&&!rest.length);
  const groups=job.groups??Math.ceil(buffers[job.target].count/64);
  return {name:job.name,rate:job.rate,args,groups,names,code,lib,entry:'fn run(id:vec3u) -> void '+body};
}
export function build(w,ticks=[0,30,111]){
  assert.ok([320,1920,3840].includes(w));
  assert.ok(ticks.length>=3&&ticks.length<=24&&ticks.every(t=>Number.isInteger(t)&&t>=0&&t<=360));
  assert.equal(ticks.length,new Set(ticks).size);
  const y0=Math.round(w*first/W),h=Math.round(w*(last+1)/W)-y0;
  const path=join(ROOT,'tests/triptych-peers/receiver.wl'),base=readFileSync(path,'utf8');
  const source=base.replace('W:i32=1920','W:i32='+w).replace('H:i32=201','H:i32='+h)
    .replace('FIRST:i32=31','FIRST:i32='+y0);
  const start=performance.now();
  const c=compile(path,{readFile:overlay({[path]:source}),portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);assert.ok(c.proof.ok);
  const html=webPage(c),compileMs=performance.now()-start;
  const {live,buffers:buf,jobs}=c.meta.compute;
  assert.equal(live.length,1);assert.equal(c.inversePrograms.length,1);
  assert.equal(c.meta.universe.adaptive,false);
  const {values,domain,config,inputs}=live[0],slot=inputs[0].indices[0];
  assert.equal(inputs.length,1);assert.ok(slot>=2);
  const buffers=Object.fromEntries(buf.map(x=>[x.name,{count:x.capacity??x.count,width:x.width}]));
  const programs=jobs.map(j=>linked(j,buffers));
  const n=w*h/4;
  assert.ok(Number.isInteger(n));
  assert.equal(jobs.filter(j=>j.inverse?.capacity===6).length,4);
  assert.ok(programs.every(p=>p.groups===Math.ceil(n/64)));
  const spec={w,h,y0,n,domain,config,values:values.map(x=>Object.is(x,-0)?'-0':x),slot,buffers,programs};
  const builder=browserBuilder(c.inversePrograms);
  const header={w,h,y0,fullHeight:w*H/W,ticks,phases:ticks.map(seconds),versions,
    source:digest(source),page:digest(html),wasm:digest(c.wasm),
    spec:digest(JSON.stringify(spec)),builder:digest(builder)};
  return {header,spec,html,builder,compileMs};
}
