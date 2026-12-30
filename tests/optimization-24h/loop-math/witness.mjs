import{compile}from'../../../src/compile.mjs';
import{instantiate}from'../../../wl.mjs';
import{encode}from'../../../src/wasm.mjs';
import{validate}from'../../../verify/index.mjs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from'node:assert/strict';

// Logical dynamic instructions in successful Wasm steps, not JIT/CPU counters.
// Every IR expression in a statement is evaluated when that statement runs.
// The encoder expands i32 min/max into two evaluations of each input.
// A counted loop re-reads hi on every back edge. Restrict hi to constants
// and locals so the instrumentation never undercounts its floating work.
const fields={set:['e'],st:['a','e'],if:['c'],for:['lo','hi'],chk:['i'],nz:['e'],ovf:['a','b']};
const ops=['add','sub','mul','div','sqrt','nearest','floor','ceil','trunc','abs','min','max','neg','eq','ne','lt','gt','le','ge'].map(x=>'f32.'+x);
const I=v=>({o:'c',t:'i32',v});
function counter(c){
  const target=instantiate(c);
  const ir=structuredClone(c.ir),base=Math.ceil(ir.memBytes/4)*4;
  function rewrite(list){
    return list.flatMap(s=>{
      const counts=new Int32Array(ops.length);
      function expr(e){
        const i=ops.indexOf(e.op);
        if(i>=0)counts[i]++;
        for(const k of ['a','b','c'])if(e[k]?.o)expr(e[k]);
        if(['i32.min','i32.max'].includes(e.op)){expr(e.a);expr(e.b);}
      }
      for(const k of fields[s.o]??[]){
        if(k==='hi'||k==='lo')assert.ok(['l','c'].includes(s[k].o));
        expr(s[k]);
      }
      for(const e of s.args??s.es??[])expr(e);
      for(const k of ['th','el','body'])if(s[k])s[k]=rewrite(s[k]);
      const out=[];
      counts.forEach((n,i)=>{
        if(!n)return;
        const dst={t:'i32',a:I(0),off:base+4*i};
        out.push({o:'st',...dst,e:{o:'b',t:'i32',op:'i32.add',a:{o:'ld',...dst},b:I(n)}});
      });
      return out.concat(s);
    });
  }
  for(const f of ir.funcs)f.body=rewrite(f.body);
  const wasm=encode(ir,{memBytes:base+4*ops.length});
  const w=instantiate({...c,wasm});w.i32.set(target.i32.subarray(0,base/4));
  const data=w.i32.subarray(base/4,base/4+ops.length);
  const read=()=>{
    const a=Object.fromEntries(ops.map((op,i)=>[op.slice(4),data[i]]));
    a.total=data.subarray(0,13).reduce((s,n)=>s+n,0);
    a.compare=data.subarray(13).reduce((s,n)=>s+n,0);
    data.fill(0);
    return a;
  };
  return Object.assign(w,{read});
}
export function build(n,mode){
  const file=fileURLToPath(new URL('../../../examples/'+n+'/main.wl',import.meta.url));
  const c=compile(file,{portable:true,verify:validate,...(mode?{}:{loopMath:false})});
  assert.equal(c.proof.ok,true,JSON.stringify(c.proof.errors).slice(0,250));
  if(!mode)assert.equal(c.report.ir.loopMath,undefined);
  return c;
}
export function world(c,probe){
  const w=probe?counter(c):instantiate(c);
  w.init();
  // Synthetic host layout and point samples. The motion tick reads neither.
  for(const b of c.meta.imprints??[]){
    const {fit,box,status,points,progress}=b.addresses;
    w.f32.set([.23,.12,.45,.54],fit/4);w.f32.set([.1,.2,.85,.65],box/4);
    w.i32[status/4]=1;w.f32[progress/4]=1;
    for(let i=0;i<b.count;i++)w.f32.set([i%43/43,(i*91)%71/71,.38+i%21/46,.52],points/4+4*i);
  }
  function set(name,value){
    const s=c.meta.state['main.'+name];if(s)(s.type==='f32'?w.f32:w.i32)[s.addr/4]=value;
  }
  w.read?.();
  return Object.assign(w,{set});
}
const sha=value=>createHash('sha256').update(value).digest('hex');
export function witness(n) {
  const modes=[false,true];
  const blocks=modes.map(mode=>build(n,mode));
  const active=blocks.map(c=>world(c,true));
  const checks=blocks.map(c=>world(c,false));
  const all=[...active,...checks];
  for(const c of blocks){
    assert.equal(c.wgsl,blocks[0].wgsl);assert.deepEqual(c.meta.layout,blocks[0].meta.layout);
  }
  const samples=[];
  const bytes=blocks[0].ir.memBytes;
  const memory=createHash('sha256');
  assert.equal(bytes,blocks[1].ir.memBytes);
  const eq=()=>{
    const b=Buffer.from(checks[0].i32.buffer,0,bytes);
    for(const w of all)assert.ok(b.equals(Buffer.from(w.i32.buffer,0,bytes)),n+' memory drift');
    memory.update(b);
  };
  eq();
  for(let i=0;i<18;i++) {
    for(const w of all){
      if(n==='letter-laws'){
        w.set('scene',i===0?0:i===16?2:1);w.set('elapsed',i*.25);w.set('finish',i%4);
      }else if(n==='beijing')w.set('chapter',i%2?0:4); else if(n==='form-order')w.set('beat',i*70);
      else if(n==='grain'){w.pointer(1,0,0,0,0,1);w.pointer(0,0,0,i*.001,.004,1);}
      w.read?.();w.tick();
    }
    eq();
    const tick=active.map(w=>w.read());
    for(const w of all)w.view(.15+i/30,i%2?1920:3840,i%2?1080:2160);
    eq();
    const view=active.map(w=>w.read());
    const commands=all.map(w=>w.drain());
    for(const x of commands)assert.deepEqual(x,commands[0]);
    for(const [old,newer] of [tick,view]){
      assert.ok(old.total>=newer.total,n+' increased f32 arithmetic');
      assert.ok(old.compare>=newer.compare,n+' increased f32 comparisons');
    }
    const delta=xx=>xx.map(c=>c.total);
    samples.push({i,tick:delta(tick),view:delta(view),...([0,8].includes(i)?{details:{tick,view}}:{})});
  }
  const sites=blocks[1].report.ir.loopMath??[];
  if(n==='letter-laws'){
    assert.ok(sites.length);
    assert.equal(samples[0].tick[0],samples[0].tick[1]);
    assert.deepEqual(samples[8].details.tick.map(x=>x.floor),[4608,1]);
    assert.equal(samples[8].tick[0]-samples[8].tick[1],36*4607);
  }else if(n==='beijing'||n==='gyre'){
    assert.ok(sites.length);
    assert.ok(samples[8].view[0]>samples[8].view[1]);
    if(n==='beijing')assert.equal(samples[7].view[0],samples[7].view[1]);
  }else if(n==='grain'||n==='binary'){
    assert.deepEqual(sites,[]);
    assert.deepEqual(blocks[0].wasm,blocks[1].wasm);
  }
  return {n,bytes,sites,wasm:blocks.map(c=>({size:c.wasm.length,sha:sha(c.wasm)})),
    wgsl:sha(blocks[0].wgsl),memory:memory.digest('hex'),samples};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const requested=process.argv.slice(2);
  for(const n of requested.length?requested:['letter-laws','gyre','beijing','grain','binary']){
    console.log(JSON.stringify(witness(n)));
  }
}
