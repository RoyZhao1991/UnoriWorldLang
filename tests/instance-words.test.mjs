import assert from 'node:assert/strict';
import test from 'node:test';
import {lightSpace} from '../runtime/cinema.js';
import {WordSpan} from '../runtime/vector.js';
import {compile} from '../src/compile.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {mem,src} from './util.mjs';

test('light word traversal preserves ascending candidates across every table width',t=>{
  // Reuse the same backing buffer so a stale final group cannot be hidden
  // by a fresh zero-filled allocation. The two vec4 headers precede bits.
  const buf=new Float32Array(8+96*(128+4)),grid=new Uint32Array(buf.buffer,32);
  let seed=0x12a9bf,queries=0,skips=0,bit31=0;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(let words=1;words<=128;words++)for(const tail of [1,31,32]){
    const count=(words-1)*32+tail,lights=new Float32Array(count*8);
    for(let i=0;i<count;i++){
      for(let k=0;k<3;k++)lights[i*8+k]=random()*180-90;
      lights[i*8+3]=random()+.5;
    }
    const bytes=lightSpace(buf,lights),groups=(words+31)>>5;
    assert.equal(bytes,4*(8+96*(words+(words>8?groups:0))));
    for(let j=0;j<256;j++){
      const i=j===0?count-1:Math.floor(random()*count);
      const cells=[0,1,2].map(k=>{
        const cell=Math.floor((lights[i*8+k]-buf[k])*buf[k+4]);
        return words*(32*k+Math.max(0,Math.min(31,cell)));
      });
      const mask=w=>grid[cells[0]+w]&grid[cells[1]+w]&grid[cells[2]+w];
      // CPU model of rayWord. Bit 31 of the returned index flags a skip.
      // Bit 31 of pending, by contrast, names an ordinary candidate word.
      let pending=0;
      function rayWord(w){
        if(words<=8)return w;
        if((w&31)===0){
          const slots=cells.map(k=>96*words+(w>>5)+k/words*groups);
          assert.ok(Math.max(...slots)<(bytes-32)/4);
          pending=grid[slots[0]]&grid[slots[1]]&grid[slots[2]];
        }
        if(pending===0)return (w|0x8000001f)>>>0;
        const bit=31-Math.clz32(pending&-pending);
        if(bit===31)bit31++;
        pending&=pending-1;
        return (w&0xffffffe0)+bit;
      }
      const expected=[],actual=[];
      for(let w=0;w<words;w++)if(mask(w))expected.push(w);
      for(let w=0;w<words;w++){
        const next=rayWord(w);
        assert.ok((next&0x7fffffff)>=w);
        w=next&0x7fffffff;
        if(next&0x80000000){skips++;continue;}
        assert.ok(w<words);
        if(mask(w))actual.push(w);
      }
      assert.deepEqual(actual,expected);
      assert.ok(mask(i>>5)&(1<<(i&31)));
      queries++;
    }
  }
  assert.equal(queries,98304);
  assert.ok(skips>0&&bit31>0);
  t.diagnostic(JSON.stringify({queries,skips,bit31}));
});

function tile(draw){
  return `use s from "std/form"
mesh Block {s.box(vec3(0.0),vec3(1.0),NO_ROTATION)}
material Tile display {
  varying(v){return v.tint}
  surface(f){return Surface{albedo:f.attr.wxy,normal:f.normal}}
}
input count:i32=0
on view(a){
  camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}
  for i in 0..count {
    let t=f32(i)*a
    draw Block with Tile at ${draw}
  }
}`;
}

function records(program,n){
  program.i32[program.meta.state['main.count'].addr>>2]=n;
  program.view(n%2?-0:.5);
  const {n_dyn,insts}=program.meta.layout;
  assert.equal(program.i32[n_dyn.addr>>2],n);
  const start=insts.addr>>2;
  return program.i32.subarray(start,start+16*n);
}

test('dirty column uploads reconstruct instance and tint words after shrinking, clearing and growing',t=>{
  // Offsets into the 16-word canonical record, in column order.
  const cases=[
    ['Transform{} tint vec4(t,a,t+1.0,a*0.5)',[12,13,14,15]],
    ['Transform{scale:vec3(t,t,t)} tint vec4(t,t,t,a)',[8,9,10,15]],
    ['Transform{pos:vec3(t,a,t)} tint vec4(t,a,t,a)',[0,1,2]],
    ['Transform{rot:quat(t,a,t,a)} tint vec4(t,a,t,a)',[4,5,6,7]]
  ];
  let instances=0;
  for(const [draw,words] of cases){
    const source=tile(draw);
    const build=tintColumns=>compile(mem,{...src(source),verify:validate,tintColumns});
    const packed=build(true),full=build(false);
    assert.ok(packed.proof.ok&&full.proof.ok);
    assert.equal(full.meta.layout.columns,undefined);
    const col=packed.meta.layout.columns;
    assert.equal(col.count,words.length);
    // Follow the actual shader's alias mapping back to the simulated
    // buffer, including repeated references to a single transform lane.
    const tint=packed.wgsl.match(/let instanceTint=vec4f\(([^)]+)\)/)[1];
    const offsets=tint.split(',').map(arg=>{
      const offset=Number(arg.match(/^morph\[(\d+)u\+index\]$/)[1]);
      assert.ok(offset%col.stride===0&&offset<col.count*col.stride);
      return offset;
    });
    assert.equal(offsets.length,4);
    const a=instantiate(packed),b=instantiate(full);
    a.init();b.init();
    const spans=words.map(()=>new WordSpan()),mirror=new Int32Array(col.words);
    for(const n of [4096,4095,0,257,1,4096,32,0,4096]){
      const expected=records(b,n);
      assert.deepEqual(records(a,n),expected);
      for(const [j,span] of spans.entries()){
        const offset=j*col.stride;
        if(span.update(a.i32,(col.addr>>2)+offset,n)&&span.length){
          mirror.set(span.data.subarray(span.first,span.first+span.length),offset+span.first);
        }
        for(let i=0;i<n;i++)assert.equal(mirror[offset+i],expected[16*i+words[j]]);
      }
      for(let k=0;k<4;k++)for(let i=0;i<n;i++){
        assert.equal(mirror[offsets[k]+i],expected[16*i+12+k]);
      }
      instances+=n;
    }
  }
  assert.equal(instances,66692);
  t.diagnostic(JSON.stringify({instances}));
});
