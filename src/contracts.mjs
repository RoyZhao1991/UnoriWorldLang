// Behaviour checking is sample-based. It never upgrades an IR proof into a user-intent proof.
import {resolve} from 'node:path';
import {parse} from './parser.mjs';
import {check} from './check.mjs';
import {Diags} from './diag.mjs';
import {compile,checkOnly,defaultRead} from './compile.mjs';
import {buildIdentity} from './build-identity.mjs';
import {ports} from '../runtime/ports.js';
import {createStory} from '../runtime/story.js';
import {createLedger} from '../runtime/ledger.js';
import {checkValue} from '../runtime/values.js';

export function headless(c){
  const {exports:X}=new WebAssembly.Instance(new WebAssembly.Module(c.wasm));
  X.init();
  const {meta}=c,buf=X.memory.buffer,io=ports({meta,i32:new Int32Array(buf),f32:new Float32Array(buf)});
  const spec=meta.presentation,[from,to]=meta.rewind,mem=new Uint8Array(buf,from,to-from);
  // Headless bookmarks have no browser event queue, clock or pointer capture.
  const story=createStory(spec,{io,validate:checkValue,ledger:spec.ledger?createLedger(spec.ledger):null,
    buildIdentity:buildIdentity(c.wasm,c.inversePrograms),
    bridge:{snapshotFormat:'headless-v1',save:()=>({state:mem.slice()}),restore:s=>mem.set(s.state)}});
  return {story,step(n){for(let i=0;i<n;i++){story.advance(meta.tick);X.tick();story.notify();}}};
}
export function author(file,{read=defaultRead}={}){
  const src=read(file);
  let diags=new Diags();
  let declarations=parse(src,diags.addFile(file,src),diags);
  let d=declarations.find(d=>d.k==='presentation');
  if(d?.iterations&&!diags.errors.length){
    // Expansion can shift the paths of explicitly written siblings as
    // well. Resolve the exact same input before returning any edit span.
    diags=new Diags();
    declarations=check(resolve(file),p=>p===resolve(file)?src:read(p),diags).main.decls;
    d=declarations.find(d=>d.k==='presentation');
  }
  const spans=new Map(d?.spans);
  for(const input of declarations)if(input.control){
    const key='input.'+input.name;
    for(const [field,sp] of input.control.spans)spans.set(field?key+'.'+field:key,sp);
  }
  if((!d&&!spans.size)||diags.errors.length)throw Error(diags.render()||'Missing presentation');
  const position=path=>diags.pos(spans.get(path)??d?.sp??[0,0,0]);
  function find(id,field){
    if(id.startsWith('input.')&&spans.has(id+'.'+field))return id+'.'+field;
    for(const [p,span] of spans){
      if(!p.endsWith('.id'))continue;
      if(d?.iterations?pick(d.value,p)!==id:src.slice(span[1],span[2])!==JSON.stringify(id))continue;
      const key=p.slice(0,-2)+field;
      if(spans.has(key))return key;
    }
    throw Error('Unknown inline object/field '+id+'.'+field);
  }
  function edit(id,field,value){
    const key=find(id,field),[,a,b]=spans.get(key);
    if(d?.ranges?.some(({sp})=>sp[1]<=a&&b<=sp[2]))
      throw Error('Generated field '+key+' shares a static list body. Edit the source row or the generator.');
    const text=src.slice(0,a)+JSON.stringify(value)+src.slice(b);
    const result=checkOnly(file,{readFile:p=>resolve(file)===p?text:read(p)});
    if(result.errors.length)throw Error(result.render());
    return {key,text,before:src.slice(a,b),at:position(key)};
  }
  function refs(name){
    const paths=[name,'values.'+name,'outputs.'+name];
    return [...spans].filter(([k,[,a,b]])=>{
      if(k.split('.').includes(name))return true;
      const text=d?.iterations&&!k.startsWith('input.')?pick(d.value,k):
        src[a]==='"'?JSON.parse(src.slice(a,b)):undefined;
      if(typeof text!=='string')return false;
      return text.includes('.'+name+'}')||paths.some(ref=>text===ref||text.includes('{'+ref+'.'));
    }).map(([key])=>({key,...position(key)}));
  }
  return {edit,refs,position};
}
const pick=(state,path)=>path.split('.').reduce((a,k)=>a!=null&&Object.hasOwn(a,k)?a[k]:undefined,state);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function verifyStory(file,{readFile=defaultRead,cases,validate}={}){
  const c=compile(file,{readFile,verify:validate}),spec=c.meta.presentation;
  if(!spec)throw Error('No presentation');
  const source=author(resolve(file),{read:readFile});
  const results=[];
  for(const [i,scenario] of (cases??spec.contracts??[]).entries()){
    const {story,step}=headless(c),{api}=story,ops=[];
    let checked=0,failure=null,kind='sample-pass';
    function assert(pred,phase,before){
      const state={...api.state(),events:api.events().map(e=>e.id)};
      for(const [key,want] of Object.entries(pred??{})){
        const actual=pick(state,key);
        const expected=want==='$unchanged'?pick(before,key):want?.equalsPath?pick(state,want.equalsPath):want;
        checked++;
        if(expected!==undefined&&eq(actual,expected))continue;
        const v=key.startsWith('outputs.')?key.split('.')[1]:null;
        const f=c.diags.files[c.prog.main.file],l=v?f.text.split('\n').findIndex(line=>line.trim().startsWith(v+'+=')||line.includes(' '+v+'+=')):-1;
        failure={phase,object:key,source:l>=0?{path:f.path,line:l+1}:source.position('contracts.'+i),
          expected:expected??(expected===null?null:'undefined'),actual:actual??(actual===null?null:'undefined'),
          step:state.step,time:state.time,replay:structuredClone(ops)};
        kind=actual===undefined||expected===undefined?'unknown':'failed';return false;
      }
      return true;
    }
    if(assert(scenario.before,'pre',{})&&assert(scenario.invariant,'invariant',api.state())){
      for(const op of scenario.steps??[]){
        const before=api.state();
        if(!assert(op.before,'pre',before))break;
        if(op.action){
          const {after,before:pre,ticks,expect='applied',...cmd}=op;
          ops.push(cmd);
          const result=story.send(cmd.action,cmd);
          if(expect!==result.status&&expect!==result.code){
            failure={phase:'command',object:op.key??op.action,expected:expect,actual:result,source:source.position('contracts.'+i),replay:ops};
            kind='failed';break;
          }
          if(!assert(scenario.invariant,'invariant',before))break;
        }
        const n=op.ticks??0;
        if(!Number.isInteger(n)||n<0||n>1000000)throw Error('Invalid tick count');
        if(n)ops.push({ticks:0});
        for(let j=0;j<n;j++){
          step(1);ops.at(-1).ticks++;
          if(!assert(scenario.invariant,'invariant',before))break;
          if(op.after&&Object.values(op.after).includes('$unchanged')){
            const fixed=Object.fromEntries(Object.entries(op.after).filter(([,x])=>x==='$unchanged'));
            if(!assert(fixed,'post',before))break;
          }
        }
        if(failure||!assert(op.after,'post',before))break;
      }
      if(!failure)assert(scenario.after,'post',{});
    }
    results.push({id:scenario.id,status:checked?kind:failure?kind:'unknown',checks:checked,failure});
    story.destroy();
  }
  return {compile:'passed',ir:c.proof?.ok?'proved':'unknown',behaviour:results,visual:'unverified',ok:results.length>0&&results.every(r=>r.status==='sample-pass')};
}
