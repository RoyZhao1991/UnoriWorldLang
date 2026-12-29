// The published program is never edited on disk. We migrate only literal
// properties with an exact port name match in the frozen source corpus.
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {files,migrate} from './input-source.mjs';
import {root,sha,base} from './source.mjs';
import {check} from '../../../src/check.mjs';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {headless} from '../../../src/contracts.mjs';
import {Diags} from '../../../src/diag.mjs';
const out=fileURLToPath(new URL('../../../evidence/optimization-24h/language/input-properties.json',import.meta.url));
const tok=createRequire(import.meta.url)('js-tiktoken').getEncoding('o200k_base');
const tokens=s=>tok.encode(s).length;
const digest=s=>sha(JSON.stringify(s));
const opts=(file,text)=>({readFile:p=>p===file?text:defaultRead(p)});
function standardSections(wasm){
  let i=8;
  const hash=createHash('sha256');
  while(i<wasm.length){
    const start=i,type=wasm[i++];
    let length=0,shift=0,byte;
    do{byte=wasm[i++];length+=(byte&127)*2**shift;shift+=7;}while(byte&128);
    i+=length;
    if(type)hash.update(wasm.subarray(start,i));
  }
  assert.equal(i,wasm.length);
  return hash.digest('hex');
}
const replayCases=['signal-gain','form-order','oscillator','heat-contact','charge-relay','mechanism','annual','letter-laws'];
function replay(file,old,next){
  const [a,b]=[old,next].map(text=>compile(file,opts(file,text)));
  assert.deepEqual(a.meta.presentation,b.meta.presentation,file);
  assert.deepEqual(a.meta.ports,b.meta.ports,file);
  assert.equal(standardSections(a.wasm),standardSections(b.wasm),file);
  assert.equal(a.wgsl,b.wgsl,file);
  const [left,right]=[headless(a),headless(b)],hash=createHash('sha256');
  let applied=0,rejected=0,snapshots=0,steps=0;
  function same(){
    const u=left.story.api.state(),v=right.story.api.state();
    assert.deepEqual(u,v,file);
    assert.deepEqual(left.story.api.events(),right.story.api.events());
    hash.update(JSON.stringify(v)+'\n');
    snapshots++;
  }
  function command(action,args,shouldApply){
    // Wall-clock timings are independent observations, outside state equivalence.
    const [x,y]=[left,right].map(vm=>{
      const {elapsedMs,...result}=vm.story.send(action,args);
      assert.ok(Number.isFinite(elapsedMs)&&elapsedMs>=0);
      return result;
    });
    assert.deepEqual(x,y,file);
    if(shouldApply!==undefined)assert.equal(y.status==='applied',shouldApply,file+' '+action+' '+JSON.stringify(y));
    if(x.status==='applied')applied++;else rejected++;
    same();
  }
  function step(n){for(let i=0;i<n;i++){left.step(1);right.step(1);same();steps++;}}
  same();
  command('save',{key:'controlTrial'},true);
  command('resume',{},true);
  step(12);
  for(const [key,f] of Object.entries(a.meta.presentation.controls))if(f.domain==='input'){
    const set=(v,ok)=>command('set',{changes:{[key]:v}},ok);
    if(f.bind||f.readonly){set(left.story.api.state().values[key],false);continue;}
    command('claim',{key},true);
    const proposals=f.choices??(f.type==='bool'?[false,true]:[f.min,f.max].filter(Number.isFinite));
    for(const v of proposals){set(v,true);step(1);}
    set(f.type==='bool'?0:'wrong type',false);
    if(f.unit&&proposals.length)command('set',{changes:{[key]:proposals[0]},units:{[key]:'?'}},false);
    command('release',{key},true);
  }
  command('pause',{},true);step(4);
  command('restore',{key:'controlTrial'},true);step(12);
  const controls=Object.keys(a.meta.presentation.controls);
  return {steps,applied,rejected,snapshots,controls,stateTrace:hash.digest('hex'),wgsl:sha(b.wgsl),
    wasmStandard:standardSections(b.wasm),wholeWasmEqual:sha(a.wasm)===sha(b.wasm)};
}
const result=[];
for(const f of files){
  const trial=migrate(f);
  if(!trial)continue;
  const {text,after,path,inputs,clock,bounds}=trial,projection=migrate(f,'attribute');
  const file=join(root,path);
  const [a,b]=[text,after].map(t=>{
    const d=new Diags(),p=check(file,opts(file,t).readFile,d);
    assert.deepEqual(d.errors,[],path);
    return p.presentation;
  });
  assert.deepEqual(a,b,path);
  assert.equal(JSON.stringify(a.controls),JSON.stringify(b.controls),path);
  assert.equal(JSON.stringify(a.chapters),JSON.stringify(b.chapters),path);
  const {range,choice,lossy,explicitSteps}=projection;
  const tested=replayCases.some(name=>path==='examples/'+name+'/main.wl');
  result.push({path,inputs,clock,bounds,original:sha(text),candidate:sha(after),
    before:tokens(text),after:tokens(after),controls:digest(b.controls),chapters:digest(b.chapters),
    presentationBytesEqual:digest(a)===digest(b),
    hypothetical:{tokens:tokens(projection.after),range,choice,lossy,explicitSteps},
    ...(tested?{replay:replay(file,text,after)}:{})});
  console.log(path,inputs,'inputs',tested?'replayed':'checked');
}
assert.equal(result.filter(r=>r.replay).length,replayCases.length);
const data={base,encoding:'o200k_base',files:result};
if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(data,null,2)+'\n',{flag:'wx'});
else if(process.argv.includes('--integrated')||process.argv.includes('--record-integrated')){
  // Preserve the pre-integration evidence. Record every changed standard
  // section hash separately. All other properties must still match exactly.
  const expected=JSON.parse(readFileSync(out));
  const bridge=out.replace('.json','-integrated.json');
  const deltas=[];
  for(const row of expected.files){
    const next=result.find(t=>t.path===row.path);
    const from=row.replay?.wasmStandard,to=next?.replay?.wasmStandard;
    if(from!==to){
      assert.ok(from&&to);
      deltas.push({path:row.path,from,to});
      row.replay.wasmStandard=to;
    }
  }
  assert.deepEqual(data,expected);
  if(process.argv.includes('--record-integrated'))writeFileSync(bridge,JSON.stringify(deltas,null,2)+'\n',{flag:'wx'});
  else assert.deepEqual(deltas,JSON.parse(readFileSync(bridge)));
}
else if(process.argv.includes('--frozen'))assert.deepEqual(data,JSON.parse(readFileSync(out)));
const sum=read=>result.reduce((a,r)=>a+read(r),0);
console.log({files:result.length,inputs:sum(r=>r.inputs),clock:sum(r=>r.clock),bounds:sum(r=>r.bounds),
  before:sum(r=>r.before),after:sum(r=>r.after),projected:sum(r=>r.hypothetical.tokens),
  steps:sum(r=>r.replay?.steps??0),snapshots:sum(r=>r.replay?.snapshots??0),
  applied:sum(r=>r.replay?.applied??0),rejected:sum(r=>r.replay?.rejected??0)});
