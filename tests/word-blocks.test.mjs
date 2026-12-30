import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {WordSpan} from '../runtime/vector.js';
import {createCompute} from '../runtime/compute.js';
import {build,rng} from './util.mjs';
import {webPage} from '../src/web.mjs';

test('large word mirrors preserve exact first/last writes, payloads and pre-update callbacks',()=>{
  const size=131079,offset=13;
  const source=new Int32Array(size+offset+7),other=new WordSpan();
  const view=source.subarray(7);
  let previous,expected;
  const span=new WordSpan((old,src,start,lo,hi)=>{
    assert.equal(start,offset-7);
    assert.equal(src,view);
    assert.deepEqual([lo,hi],expected);
    assert.deepEqual(old.subarray(0,previous.length),previous);
    return lo%2===0;
  });
  function check(n=size){
    const next=source.slice(offset,offset+n);
    let lo=0,hi=n;
    if(previous){
      while(lo<n&&next[lo]===previous[lo])lo++;
      while(hi>lo&&next[hi-1]===previous[hi-1])hi--;
    }
    const changed=previous?.length!==n||lo!==n;
    expected=[lo,hi];
    assert.equal(span.update(view,offset-7,n),changed);
    assert.equal(span.length,hi-lo);
    if(changed){
      assert.equal(span.first,lo);
      assert.equal(span.significant,previous?.length!==n||lo%2===0);
    }
    assert.deepEqual(span.data.subarray(0,n),next);
    previous=next;
  }
  check();check();
  for(const i of [0,1,2,3,4,16383,16384,32767,32768,32769,65535,65536,size-5,size-1]){
    for(const value of [0x7fc00001,0x7fc00002,-2147483648,0]){
      source[offset+i]=value;
      check();
    }
  }
  const random=rng(581);
  for(let j=0;j<96;j++){
    for(let k=0;k<j%5;k++)source[offset+Math.floor(size*random())]^=Math.floor(random()*2**32);
    other.update(source,0,size);
    check(j%3===0?Math.floor(size*random()):size);
  }
  check(0);check(1);check(16384);check(16383);check(16384);check(size);
});

test('standalone and release packages retain lazy, bounded SIMD and scalar fallback',()=>{
  for(const release of [false,true]){
    const html=webPage(build('output x:i32=0',{portable:true,release}));
    assert.ok(!html.includes('dualBlocks')&&!html.includes('WordSpan.attachMemory'));
    const a=html.indexOf('let spanBlocks;'),b=html.indexOf('export function drainCommands',a);
    assert.ok(a>=0&&b>a);
    const source=html.slice(a,b).replace('export class WordSpan','class WordSpan');
    for(const enabled of [false,true]){
      let attempts=0,instance;
      function Module(code){
        attempts++;
        if(!enabled)throw new WebAssembly.CompileError('SIMD disabled');
        return new WebAssembly.Module(code);
      }
      function Instance(module){return instance=new WebAssembly.Instance(module);}
      const Klass=runInNewContext(source+'\nWordSpan',{Int32Array,ArrayBuffer,
        WebAssembly:{Module,Instance}});
      const input=new Int32Array(70003),a=new Klass(),b=new Klass();
      a.update(input,0,64);a.update(input,0,64);
      b.update(input,0,input.length);
      assert.equal(attempts,0);
      assert.equal(b.update(input,0,input.length),false);
      a.update(input,0,input.length);a.update(input,0,input.length);
      input[40001]=-2147483648;
      assert.equal(b.update(input,0,input.length),true);
      assert.deepEqual([b.first,b.length],[40001,1]);
      assert.equal(attempts,1);
      assert.deepEqual(b.data,input);
      if(enabled){
        const {mem,scan}=instance.exports;
        assert.equal(mem.buffer.byteLength,256*1024);
        assert.throws(()=>mem.grow(1),RangeError);
        const scratch=new Int32Array(mem.buffer);
        scratch.fill(0);scratch[17]=1;
        assert.equal(scan(0,131072,16),64);
        assert.equal(scan(131056,-16,-16),64);
      }else assert.equal(instance,undefined);
    }
  }
});

test('direct and portable mirrors agree on unaligned views, changed tails and restored arrays',t=>{
  const source=new WebAssembly.Memory({initial:8,maximum:9});
  const n=65533,m=49157,start=13;
  const spans=[new WordSpan(),new WordSpan(),new WordSpan()];
  WordSpan.attachMemory(source,[[spans[0],n],[spans[1],m],[spans[2],37]]);
  assert.equal(spans[2].direct,undefined);
  if(spans[0].direct){
    assert.equal(spans[0].data.buffer,spans[1].data.buffer);
    assert.equal(spans[1].data.byteOffset,4*n);
    assert.equal(spans[0].data.buffer.byteLength,65536*Math.ceil((n+m)/16384));
    assert.throws(()=>spans[0].direct.shadow.grow(1),RangeError);
  }else t.diagnostic('No multi-memory SIMD. Checking portable fallback.');
  const random=rng(129);
  for(const [span,length,offset] of [[spans[0],n,5],[spans[1],m,n+24]]){
    const cpu=new Int32Array(source.buffer,4*offset,length+start);
    const reference=new WordSpan();
    function check(view=cpu,count=length){
      const before=view.slice();
      const changed=reference.update(view,start,count);
      assert.equal(span.update(view,start,count),changed);
      assert.deepEqual([span.first,span.length],[reference.first,reference.length]);
      assert.deepEqual(span.data.subarray(0,count),reference.data.subarray(0,count));
      assert.deepEqual(view,before);
    }
    check();check();
    for(const i of [0,1,2,3,4,15,16,17,16383,16384,16385,length-17,length-16,length-5,length-2,length-1]){
      for(const value of [0x7fc12345,0x7fc12346,-2147483648,0]){
        cpu[start+i]=value;
        check();
      }
    }
    for(let i=0;i<43;i++){
      cpu[start+Math.floor(random()*length)]^=13;
      check(cpu,i%3===0?length-i:length);
    }
    const restored=cpu.slice();
    restored[start+18236]=93;
    check(restored);check();check();
    const stable=spans[0].data.slice();
    source.grow(span===spans[0]?1:0);
    check(new Int32Array(source.buffer,4*offset,length+start));
    assert.deepEqual(spans[0].data,stable);
  }
});

test('packaged direct checks probe support once and keep bounded fallback on missing multi-memory',()=>{
  const code=`universe {adaptive:false}
    state driver:[f32;65536]=[0.0;65536]
    storage input_:[f32;65536] from driver
    storage out:[f32;65536]
    compute run(i) frame -> out {return input_[i]*0.36}`;
  for(const release of [false,true]){
    const html=webPage(build(code,{portable:true,release}));
    assert.ok(html.includes('m.frameRanges,prog.mem'));
    const a=html.indexOf('let spanBlocks;'),b=html.indexOf('export function drainCommands',a);
    assert.ok(a>=0&&b>a);
    const script=html.slice(a,b).replace('export class WordSpan','class WordSpan');
    for(const enabled of [true,false]){
      let attempts=0,compiled=0;
      function Module(bytes){
        if(bytes[10]===1&&bytes[12]===5){
          attempts++;
          if(!enabled)throw new WebAssembly.CompileError('unsupported multi-memory');
          const module=new WebAssembly.Module(bytes);
          compiled++;
          return module;
        }
        return new WebAssembly.Module(bytes);
      }
      const Klass=runInNewContext(script+'\nWordSpan',{Int32Array,ArrayBuffer,
        WebAssembly:{Module,Instance:WebAssembly.Instance,Memory:WebAssembly.Memory}});
      const mem=new WebAssembly.Memory({initial:4,maximum:4}),src=new Int32Array(mem.buffer);
      Klass.attachMemory(mem,[[new Klass(),16]]);
      assert.equal(attempts,0);
      for(let i=0;i<2;i++){
        const span=new Klass();
        Klass.attachMemory(mem,[[span,src.length]]);
        assert.equal(!!span.direct,compiled!==0);
        assert.ok(span.update(src,0,src.length));
        assert.equal(span.update(src,0,src.length),false);
        src[17239]^=0x7fc00001;
        assert.ok(span.update(src,0,src.length));
        assert.deepEqual([span.first,span.length],[17239,1]);
      }
      assert.equal(attempts,1);
    }
  }
});

test('scanner preflight rejects incorrect results before exposing any mirror and never edits the source',()=>{
  const html=webPage(build(`universe {adaptive:false}
    state signal:[i32;16384]=[0;16384]
    storage input_:[i32;16384] from signal
    storage out:[i32;16384]
    compute run(i) frame -> out {return input_[i]+1}`,{portable:true,release:true}));
  const a=html.indexOf('let spanBlocks;'),b=html.indexOf('export function drainCommands',a);
  assert.ok(a>=0&&b>a);
  const script=html.slice(a,b).replace('export class WordSpan','class WordSpan');
  for(const fault of ['equal','forward','backward','trap',null]){
    const mem=new WebAssembly.Memory({initial:4,maximum:4});
    const src=new Int32Array(mem.buffer);
    for(let i=0;i<src.length;i++)src[i]=Math.imul(i+1,0x9e3779b1);
    const before=src.slice(),dual={},probes=new Set();
    let injected=false,checking=true,liveCalls=0,portable=0;
    // Model the two-memory instruction on hosts without multi-memory too.
    // Leave the portable implementation (including its SIMD probe) intact.
    function Module(bytes){
      if(bytes[10]===1&&bytes[12]===5)return dual;
      portable++;
      return new WebAssembly.Module(bytes);
    }
    function Instance(module,imports){
      if(module!==dual)return new WebAssembly.Instance(module,imports);
      const shadow=new Int32Array(imports.m.a.buffer),input=new Int32Array(imports.m.b.buffer);
      function scan(i,end,step,x,y){
        let mismatch=-1;
        if(!checking)liveCalls++;
        outer:for(;i!==end;i+=step){
          for(let k=0;k<16;k++){
            if(shadow[(x+i)/4+k]!==input[(y+i)/4+k]){
              mismatch=i/4+k;
              break outer;
            }
          }
        }
        if(checking){
          const direction=step>0?'forward':'backward';
          probes.add([y/4,direction,mismatch].join('/'));
          // Corrupt the last alignment. Earlier successful probes must not
          // leave a partially attached mirror when a later probe fails.
          if(y===60&&fault==='equal'&&mismatch===-1){injected=true;return 0;}
          if(y===60&&mismatch===31&&(fault===direction||fault==='trap')){
            injected=true;
            if(fault==='trap')throw new WebAssembly.RuntimeError('scanner trap');
            return end;
          }
        }
        return i;
      }
      return {exports:{scan}};
    }
    const Klass=runInNewContext(script+'\nWordSpan',{Int32Array,ArrayBuffer,
      WebAssembly:{Module,Instance,Memory:WebAssembly.Memory}});
    const one=new Klass(),two=new Klass(),small=new Klass();
    Klass.attachMemory(mem,[[one,16385],[small,16383],[two,16384]]);
    checking=false;
    assert.equal(injected,!!fault);
    assert.deepEqual(src,before);
    assert.equal(small.direct,undefined);
    if(fault){
      for(const span of [one,two]){
        assert.equal(span.direct,undefined);
        assert.equal(span.data.length,0);
      }
    }else{
      for(let start=0;start<16;start++)for(const direction of ['forward','backward'])
        for(let i=-1;i<32;i++)assert.ok(probes.has([start,direction,i].join('/')));
      assert.ok(one.direct&&one.direct===two.direct);
      assert.equal(two.data.byteOffset,4*16385);
      assert.ok(one.data.every(x=>x===0)&&two.data.every(x=>x===0));
    }
    for(const [span,start,n] of [[one,15,16385],[two,16413,16384]]){
      assert.ok(span.update(src,start,n));
      assert.equal(span.update(src,start,n),false);
      src[start+15]=before[start+15]^=0x80000000;
      src[start+n-16]=before[start+n-16]^=1;
      assert.ok(span.update(src,start,n));
      assert.deepEqual([span.first,span.length],[15,n-30]);
      assert.deepEqual(src,before);
      assert.deepEqual(span.data,src.subarray(start,start+n));
    }
    assert.equal(liveCalls>0,!fault);
    assert.equal(portable,Number(!!fault));
    assert.deepEqual(one.data,src.subarray(15,15+16385));
  }
});

test('compute mirrors still see writes between tick and frame, and after a snapshot restore',async t=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,'GPUBufferUsage');
  Object.defineProperty(globalThis,'GPUBufferUsage',{configurable:true,value:{STORAGE:1,COPY_SRC:2,COPY_DST:4}});
  t.after(()=>{if(prior)Object.defineProperty(globalThis,'GPUBufferUsage',prior);else delete globalThis.GPUBufferUsage;});
  const n=32769,offset=3,mem=new WebAssembly.Memory({initial:3,maximum:3}),cpu=new Int32Array(mem.buffer);
  const plan={buffers:[{name:'a',width:1,count:n,addr:offset*4,type:'i32',source:'input'}]};
  const writes=[];
  const device={limits:{maxStorageBufferBindingSize:4*n},
    createBuffer:({size})=>({size,words:new Int32Array(size/4),destroy(){}}),
    queue:{writeBuffer(dst,byte,src,first=0,length=src.length){
      dst.words.set(src.subarray(first,first+length),byte/4);
      writes.push([byte/4,length]);
    }}};
  const c=await createCompute(device,plan,cpu,false,[],[],{},mem);
  t.after(()=>c.destroy());
  cpu[offset+6]=8;c.upload();c.tick(.1);
  cpu[offset+n-3]=-2147483648;c.upload();c.frame(.1);
  const mirror=c.buffer('a',true).words;
  assert.deepEqual(mirror,cpu.slice(offset,offset+n));
  assert.deepEqual(writes,[[0,n],[6,1],[n-3,1]]);
  const backup=mirror.slice();
  backup[17384]=23;
  c.restore({schema:JSON.stringify(plan),steps:{start:0,tick:1,frame:1,manual:0},data:[backup]});
  assert.equal(mirror[17384],23);
  c.upload();c.upload();
  assert.deepEqual(writes.slice(3),[[0,n],[17384,1]]);
  assert.deepEqual(mirror,cpu.slice(offset,offset+n));
});
