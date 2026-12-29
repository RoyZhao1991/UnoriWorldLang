// Audit a spelling match, then require bound symbol identity and executable
// parity. No source is rewritten outside this process.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {archive,base,root,declarations,source,sha} from './source.mjs';
import {explainImpact} from '../../../src/impact.mjs';
const out=fileURLToPath(new URL('../../../evidence/optimization-24h/language/restore.json',import.meta.url));
const encoding='o200k_base',tokenizer=createRequire(import.meta.url)('js-tiktoken').getEncoding(encoding);
const size=s=>tokenizer.encode(s).length;
const at=(s,e)=>s.slice(e.sp[1],e.sp[2]);
const canon=s=>s.replace(/\s+/g,'');
function migrate(file,text){
  const ds=declarations(file,text),edits=[],groups=[];
  const states=new Map(ds.filter(d=>d.k==='state'&&d.port!=='input').map(d=>[d.name,d]));
  for(const d of ds){
    if(d.k!=='on'||d.name!=='key'||d.sub!=='down')continue;
    if(/[{}]/.test(at(text,d.body).slice(1,-1)))continue;
    const blocks=[],names=[],body=d.body.body;
    let adjacent=false;
    for(const s of body){
      const name=s.target?.k==='name'&&s.target.name,decl=states.get(name);
      if(s.k!=='assign'||s.op!=='='||!decl||canon(at(text,s.e))!==canon(at(text,decl.e))){
        adjacent=false;
        continue;
      }
      // A comment and every unrelated statement interrupt coalescing.
      if(!adjacent||text.slice(blocks.at(-1).end,s.sp[1]).includes('//'))
        blocks.push({start:s.sp[1],end:s.sp[2],targets:[]});
      adjacent=true;
      const block=blocks.at(-1);
      block.end=s.sp[2];block.targets.push(name);
      names.push(name);
    }
    if(names.length<2)continue;
    assert.equal(new Set(names).size,names.length);
    const start=d.sp[1],prior=text.slice(start,d.body.sp[2]);
    let next=prior;
    for(const {start:i,end:j,targets} of blocks.reverse()){
      assert.ok(!text.slice(i,j).includes('//'));
      const replacement='restore '+targets.join(',');
      edits.push({i,j,replacement});
      next=next.slice(0,i-start)+replacement+next.slice(j-start);
    }
    groups.push({code:d.arg,line:text.slice(0,start).split('\n').length,complete:names.length===body.length,
      targets:names,blocks:blocks.length,before:size(prior),after:size(next)});
  }
  if(!groups.length)return;
  let candidate=text;
  for(const {i,j,replacement} of edits.sort((a,b)=>b.i-a.i))candidate=candidate.slice(0,i)+replacement+candidate.slice(j);
  return {candidate,groups};
}
function verifyTargets(c,groups,candidate){
  for(const {code,targets} of groups){
    const handlers=c.prog.handlers.filter(h=>h.fn.mod===c.prog.main&&h.on==='key'&&h.down&&c.meta.keys[code]===h.slot);
    assert.equal(handlers.length,1,code);
    const body=handlers[0].fn.body.body;
    for(const key of targets){
      const target=c.prog.main.syms.get(key);
      const assignments=body.filter(s=>s.target?.ref===target);
      assert.equal(assignments.length,1,key);
      const [s]=assignments;
      assert.equal(s.op,'=');
      assert.equal(!!s.restore,candidate);
      assert.equal(s.e.ty,target.ty);
      const info=explainImpact(c.prog,c.diags,c.prog.main.name+'.'+key);
      if(candidate){
        const {line,col}=c.diags.pos(s.target.sp);
        assert.ok(info.restores.some(p=>p.line===line&&p.col===col));
      }
    }
  }
}
function executable(wasm){
  const parts=[wasm.subarray(0,8)];
  let pos=8;
  while(pos<wasm.length){
    const from=pos,id=wasm[pos++];
    let len=0,shift=0,byte;
    do{byte=wasm[pos++];len+=(byte&127)*2**shift;shift+=7;}while(byte&128);
    pos+=len;
    if(id!==0)parts.push(wasm.subarray(from,pos));
  }
  assert.equal(pos,wasm.length);
  return Buffer.concat(parts);
}
function compare(path,text,{candidate,groups},opt){
  const file=join(root,path);
  const [a,b]=[text,candidate].map(s=>compile(file,{portable:true,opt,readFile:p=>p===file?s:defaultRead(p)}));
  verifyTargets(a,groups,false);verifyTargets(b,groups,true);
  assert.deepEqual(a.meta.keys,b.meta.keys);
  assert.deepEqual(a.meta.state,b.meta.state);
  assert.deepEqual(a.meta.presentation,b.meta.presentation);
  assert.equal(sha(a.wgsl),sha(b.wgsl));
  const sameStandard=executable(a.wasm).equals(executable(b.wasm));
  assert.ok(sameStandard,path+' Wasm standard sections');
  const pair=[a,b].map(instantiate),[p,q]=pair,trace=createHash('sha256');
  const equal=()=>{
    const bytes=vm=>{const [start,end]=vm.meta.stateRange;return new Uint8Array(vm.i32.buffer,start,end-start);};
    assert.ok(Buffer.from(bytes(p)).equals(bytes(q)),path);
    const x=p.drain(),y=q.drain();
    assert.deepEqual(x,y,path);
    trace.update(p.hash()+' '+sha(JSON.stringify(x))+'\n');
  };
  for(const vm of pair)vm.init();
  equal();
  let targetsChecked=0,wordsChecked=0;
  for(const {code,targets} of groups){
    // Establish a reference result, then perturb every selected word and
    // prove that a second actual key dispatch reinstates all expected bits.
    for(const vm of pair){vm.key(code,1);vm.key(code,0);}
    equal();
    const cells=targets.map(n=>p.meta.state[a.prog.main.name+'.'+n]);
    const words=cells.flatMap(s=>Array.from({length:s.words},(_,i)=>(s.addr>>2)+i));
    const expected=words.map(i=>p.i32[i]);
    for(const vm of pair){
      for(const i of words)vm.i32[i]^=1;
      vm.key(code,1);
      assert.deepEqual(words.map(i=>vm.i32[i]),expected,path+' '+code);
      vm.key(code,0);
    }
    equal();
    wordsChecked+=words.length;
    targetsChecked+=targets.length;
  }
  const steps=16,codes=groups.map(g=>g.code),other=Object.keys(a.meta.keys).filter(k=>!codes.includes(k));
  for(let i=0;i<steps;i++){
    const code=i%2&&other.length?other[(i>>1)%other.length]:codes[(i>>1)%codes.length];
    for(const vm of pair){
      vm.key(code,1);vm.key(code,1);vm.tick();
      vm.view((i%4)/4);
      vm.key(code,0);
    }
    equal();
  }
  return {opt,steps,targetsChecked,wordsChecked,sameStandard,trace:trace.digest('hex'),sameWasm:sha(a.wasm)===sha(b.wasm),
    wgsl:sha(a.wgsl),gpuWork:!!(a.meta.compute||a.meta.checkpoint||a.meta.residency)};
}
const rows=[];
const requested=process.argv.find(s=>s.startsWith('--only='))?.slice(7);
const audit=process.argv.includes('--audit');
for(const {path,original,kind} of JSON.parse(readFileSync(join(archive,'tokens.json'))).files){
  if(kind!=='sample'||requested&&!path.includes('/'+requested+'/'))continue;
  const text=source(path,original);
  if(!text.includes('on key'))continue;
  const trial=migrate(path,text);
  if(!trial)continue;
  const {candidate,groups}=trial;
  const detail={path,original,candidate:sha(candidate),before:size(text),after:size(candidate),groups};
  console.log(path,groups.map(g=>g.code+':'+g.targets.length+' '+g.before+'/'+g.after).join(' '));
  if(!audit)detail.tests=[true,false].map(opt=>compare(path,text,trial,opt));
  rows.push(detail);
}
const groups=rows.flatMap(r=>r.groups);
const sum=(items,read)=>items.reduce((a,e)=>a+read(e),0);
console.log({files:rows.length,groups:groups.length,complete:groups.filter(g=>g.complete).length,
  targets:sum(groups,g=>g.targets.length),handlersBefore:sum(groups,g=>g.before),handlersAfter:sum(groups,g=>g.after),
  before:sum(rows,r=>r.before),after:sum(rows,r=>r.after),ticks:sum(rows,r=>sum(r.tests??[],t=>t.steps))});
if(!requested&&!audit){
  assert.equal(groups.length,28);
  assert.equal(sum(groups,g=>g.targets.length),163);
  const result={encoding,base,rows};
  if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  else if(process.argv.includes('--frozen'))assert.deepEqual(JSON.parse(readFileSync(out)),result);
}
