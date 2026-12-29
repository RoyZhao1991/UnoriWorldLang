// From the WorldLang checkout: node tests/optimization-24h/spatial/roles/run.mjs
// --explicit-only exercises the same fixtures on the pre-inference compiler.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {expected,sequence,limits,verifyStep} from './reference.mjs';
import {roleChecks} from './role-checks.mjs';

const root=resolve(process.env.WL_ROOT??process.cwd()),here=fileURLToPath(new URL('./',import.meta.url));
const load=p=>import(pathToFileURL(join(root,p)));
const {compile,checkOnly,defaultRead}=await load('src/compile.mjs');
const {instantiate}=await load('wl.mjs');
const {ports}=await load('runtime/ports.js');
const {validate}=await load('verify/index.mjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const original=name=>readFileSync(join(here,name+'.wl'),'utf8');
const only=process.argv.includes('--explicit-only');
const sources={};
const selected={three:['left','slider','right'],four:['left','slider','spacer','right'],direct:['left','slider','right']};
const withBodies=(src,names)=>src.replace('  environment datum','  body '+names.join(',')+'\n  environment datum');
function built(stem,source,opt){
  const file=join(here,stem+'.wl');
  const readFile=path=>path===file?source:defaultRead(path);
  const c=compile(file,{readFile,opt,portable:true,verify:validate});
  assert.deepEqual(c.diags.json(),[]);
  if(opt)assert.ok(c.proof.ok);
  assert.equal(c.report.networks.length,1);
  const [plan]=c.report.networks;
  const w=instantiate(c);w.init();
  const {api}=ports(w);
  return {plan,c,step(inputs){
    api.write(inputs);
    w.tick();
    return api.read();
  }};
}
function shape(plan,bodies,local){
  assert.deepEqual(plan.spatial.bodies,bodies);
  assert.equal(plan.spatial.environment,'datum');
  assert.deepEqual(plan.balances.map(b=>b.node),bodies);
  assert.deepEqual(plan.queries,['left','right','lead','back','bare']);
  const edges=plan.spatial.candidates;
  assert.equal(edges.length,bodies.length*(bodies.length+1)/2);
  assert.equal(edges.filter(v=>v.boundary).length,bodies.length);
  const probe=edges.find(v=>v.probe==='back');
  assert.deepEqual([probe.from,probe.to],['slider','left']);
  assert.deepEqual(probe.priority,local?['override','rule','inferred','default']:['inferred','default']);
  if(bodies.length===4&&bodies.includes('spacer')){
    assert.ok(!plan.queries.includes('spacer'));
    assert.ok(plan.dependencies.includes('spacer'));
    assert.ok(!edges.some(e=>e.probe&&[e.from,e.to].includes('spacer')));
  }
  return {balances:plan.balances,relations:plan.relations,candidates:edges,dependencies:plan.dependencies};
}
// Compare exact WebAssembly execution bytes separately from optional metadata.
function executable(wasm){
  assert.ok(WebAssembly.validate(wasm));
  const out=[wasm.subarray(0,8)];
  for(let at=8;at<wasm.length;){
    const begin=at,type=wasm[at++];
    let size=0,shift=0,v;
    do{assert.ok(at<wasm.length&&shift<=28);v=wasm[at++];size+=(v&127)*2**shift;shift+=7;}while(v&128);
    assert.ok(at+size<=wasm.length);
    at+=size;
    if(type)out.push(wasm.subarray(begin,at));
  }
  return Buffer.concat(out);
}

const campaigns=[],baseline={};
for(const [name,bodies] of Object.entries(selected)){
  const local=name!=='direct',source=original(name),full=withBodies(source,bodies);
  assert.notEqual(full,source);
  assert.ok(!/^\s*body\b/m.test(source));
  if(name==='four')assert.equal(source.split('spacer').length,2,'extra layer should occur only in the signature');
  sources[name]={inferred:sha(source),explicit:sha(full),bytes:[Buffer.byteLength(full),Buffer.byteLength(source)]};
  const cases=sequence(local);
  let canonical;
  for(const opt of [false,true]){
    const explicit=built(name,full,opt);
    assert.equal(explicit.plan.spatial.bodyInference,undefined);
    const variants=[explicit];
    if(!only)variants.push(built(name,source,opt));
    const physics=shape(explicit.plan,bodies,local);
    for(const v of variants.slice(1)){
      const roles=v.plan.spatial.bodyInference;
      assert.equal(roles.order,'parameters');
      assert.equal(roles.type,local?'pad.Foil':'foil.Electrode');
      for(const method of ['reference','exposed','between'])assert.ok(roles.signatures.includes(method));
      assert.deepEqual(shape(v.plan,bodies,local),physics);
      assert.equal(sha(executable(v.c.wasm)),sha(executable(explicit.c.wasm)));
    }
    const maxima={},counts={},rows=[];
    for(const [i,t]of cases.entries()){
      const label=[name,opt,i,t.name,JSON.stringify(t.inputs)].join(' ');
      const observations=variants.map(v=>v.step(t.inputs)),o=observations[0];
      const target=expected(t.inputs,bodies.length);
      verifyStep(o,target,local,rows.at(-1),label,maxima);
      for(const result of observations.slice(1))assert.deepEqual(result,o,label);
      if(canonical)assert.deepEqual(o,canonical[i],label+' optimizer changed a result');
      rows.push(o);counts[o.code]=(counts[o.code]??0)+1;
    }
    for(const key of ['returned','solid-contact','cold-recovery','end']){
      const index=cases.findIndex(t=>t.name===key);
      assert.ok(index>0);
      assert.deepEqual(rows[index],rows[0],name+' did not recover '+key);
    }
    campaigns.push({name,opt,variants:variants.length,rows:rows.length,counts,maxima,
      executable:sha(executable(explicit.c.wasm)),inputs:sha(JSON.stringify(cases)),
      outputs:sha(JSON.stringify(rows)),equations:sha(JSON.stringify(physics))});
    canonical??=rows;
  }
  baseline[name]={cases,rows:canonical};
}

let smaller=0,sameSupply=0;
const directByInput=new Map();
for(const [i,item]of baseline.direct.cases.entries()){
  if(baseline.direct.rows[i].code===0)directByInput.set(JSON.stringify(item.inputs),baseline.direct.rows[i]);
}
for(const [i,{inputs}]of baseline.three.cases.entries()){
  const a=baseline.three.rows[i],b=baseline.four.rows[i];
  assert.equal(a.code,b.code);
  if(a.code!==0)continue;
  assert.equal(b.area,a.area);assert.equal(b.freeArea,a.freeArea);
  if(Math.abs(a.amps)>limits.amps){
    assert.ok(Math.abs(b.amps)<Math.abs(a.amps),'extra series layer did not reduce current');
    smaller++;
  }
  const {coat,isolate,...rest}=inputs;
  if(coat===1&&!isolate){
    const plain=directByInput.get(JSON.stringify(rest));
    assert.ok(plain);
    for(const key of Object.keys(plain))assert.equal(a[key],plain[key],key);
    sameSupply++;
  }
}
assert.ok(smaller>1000&&sameSupply>700);

// A typed argument can be an intentionally excluded auxiliary. Explicit
// declarations control both membership and order. Without the list it is a
// duplicate solid and must trigger a geometric conflict.
const hidden=original('direct')
  .replace('voltage:f32){','voltage:f32,_aux:foil.Electrode){')
  .replace('c,zero+drive)','c,zero+drive,a)');
const auxOrder=['right','slider','left'];
const chosen=built('direct',withBodies(hidden,auxOrder),true);
shape(chosen.plan,auxOrder,false);
assert.ok(!chosen.plan.dependencies.includes('_aux'));
const d0=baseline.direct.cases[0].inputs;
verifyStep(chosen.step(d0),expected(d0,3),false,null,'explicit whitelist',{});
if(!only){
  const all=built('direct',hidden,true);
  assert.deepEqual(all.plan.spatial.bodies,['left','slider','right','_aux']);
  assert.equal(all.step(d0).code,8);
}
const checks=roleChecks({checkOnly,defaultRead,here,only,original,withBodies});
console.log(JSON.stringify({only,node:process.version,sources,
  external:sha(readFileSync(join(root,'tests/spatial-library/dc.wl'))),coating:sha(original('coating')),
  limits,smaller,sameSupply,checks,campaigns},null,2));
