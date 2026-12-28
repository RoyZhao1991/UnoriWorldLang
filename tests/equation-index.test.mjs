import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {ROOT} from './util.mjs';
import {equationModel} from '../src/equation-model.mjs';
import {patchMap} from '../src/equation-patches.mjs';
import {packIndex} from '../src/equation-index.mjs';

// Retain the original list-based layout as a byte oracle, including padding.
function compare(block,id,records,bins,header){
  const cells=Array.from({length:bins*bins},()=>[]);
  const idx=(p,i,side)=>{
    const s=(p-header[i])*header[i+2];
    const guard=16*2**-23*(1+Math.abs(s)+Math.abs(p)*header[i+2]);
    return Math.min(bins-1,Math.max(0,Math.floor(s+side*guard)));
  };
  let links=0;
  for(let i=0;i<id;i++){
    const n=i*records*4;
    const x0=idx(block[n],0,-1),x1=idx(block[n+1],0,1);
    const y0=idx(block[n+2],1,-1),y1=idx(block[n+3],1,1);
    for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
      cells[y*bins+x].push(i);
      links++;
    }
  }
  const start=1+cells.length+Math.ceil(links/4);
  const expected=new Float32Array(start*4+block.length);
  expected.set(header);
  let next=4*(1+cells.length);
  for(const [i,cell] of cells.entries()){
    expected[4+4*i]=next;expected[5+4*i]=cell.length;
    for(const j of cell)expected[next++]=j;
  }
  expected[6]=start;
  expected.set(block,start*4);
  const checks=[];
  const result=packIndex(block,id,records,bins,header,n=>checks.push(n));
  assert.deepEqual(checks,[links]);
  assert.equal(result.links,links);
  assert.deepEqual(new Uint8Array(result.atlas.buffer),new Uint8Array(expected.buffer));
  return result;
}

for(const [path,name,params,domain] of [
  ['tests/equation/search.wl','law.refract',[[0,0],[-.6,0],.75],[-.12,.12,-.1,.1]],
  ['examples/equation/main.wl','reach',[1.5],[-2.6,.1,-1.3,1.3]]
])test(name+' index matches the original atlas at the exact storage budget',()=>{
  const model=equationModel(join(ROOT,path),name,params),options={nx:7,ny:5,bins:13};
  const {atlas,stats}=patchMap(model,domain,options);
  const result=compare(atlas.subarray(4*atlas[6]),stats.tiles,stats.records,options.bins,atlas.slice(0,4));
  assert.equal(result.links,stats.links);
  assert.deepEqual(new Uint8Array(result.atlas.buffer),new Uint8Array(atlas.buffer));
  assert.equal(patchMap(model,domain,{...options,budget:stats.bytes}).stats.bytes,stats.bytes);
  assert.throws(()=>patchMap(model,domain,{...options,budget:stats.bytes-1}),/GPU storage budget/);
});

test('clamped extrema, guarded boundaries, empty bins and stable repeated owners',()=>{
  const header=Float32Array.of(-0,0,1,1);
  const block=Float32Array.of(-1,0,0,0, 4,5,4,5, 2,2,2,2, 2,2,2,2, 2,2,2,2);
  const {links,atlas}=compare(block,5,1,4,header);
  assert.equal(links,14);
  assert.equal(atlas[9],0);
  assert.equal(compare(block,5,1,1,header).links,5);
});

test('the exact link cap reaches the budget check, overflow takes precedence',()=>{
  const header=Float32Array.of(0,0,1,1);
  const block=Float32Array.from(Array(4).fill([0,1024,0,1024]).flat().concat([0,0,0,0]));
  const reject=n=>{assert.equal(n,4194304);throw RangeError('budget');};
  assert.throws(()=>packIndex(block.subarray(0,16),4,1,1024,header,reject),/budget/);
  assert.throws(()=>packIndex(block,5,1,1024,header,reject),/Chart index too large/);
});
