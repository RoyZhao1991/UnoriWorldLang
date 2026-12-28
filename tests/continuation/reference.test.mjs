// node --test tests/continuation/reference.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {rangeFor,reference,compare} from './reference.mjs';

const seconds60=.9999997019767761;
const rows=(a,n)=>Array.from({length:n},(_,i)=>a+i);

test('seams follow the projected apertures at two widths and times',()=>{
  assert.deepEqual(rangeFor(960,0),[...rows(118,73),...rows(349,73)]);
  assert.deepEqual(rangeFor(960,seconds60),[...rows(137,73),...rows(368,73)]);
  assert.equal(rangeFor(320,0).length,50);
  assert.equal(rangeFor(320,seconds60).length,48);
  assert.throws(()=>rangeFor(960,NaN));
  assert.throws(()=>reference(960,0,[540]));
  assert.throws(()=>reference(960,0,[1,1]));
});

function checkRows(seconds,range,totals,probes){
  const {rgb,...summary}=reference(960,seconds,range);
  assert.ok(rgb instanceof Float32Array);
  assert.equal(rgb.length,range.length*960*4);
  assert.deepEqual(summary,{count:960*range.length,unresolved:0,...totals});
  for(const [x,y,...expected] of probes){
    const i=4*(960*range.indexOf(y)+x);
    assert.deepEqual(rgb.slice(i,i+4),Float32Array.from(expected));
  }
}

test('separate shadow, direct light and a bright refracted path at tick 0',()=>{
  checkRows(0,[137,140,149,153],{zero:949,side:0,many:540},[
    [10,140,0,0,0,0],
    [100,153,1.08273661,1.08273661,1.08273661,1],
    [480,149,.123655103,.289613158,.443222076,4],
    [896,137,.579434216,1.35709524,2.07688975,4]
  ]);
});

test('sum grazing side and front paths independently at tick 60',()=>{
  checkRows(seconds60,[401,170],{zero:0,side:1920,many:1019},[
    [10,170,.002048644,.0027749855,.0032296677,2],
    [464,170,.185456991,.43233645,.660627782,6],
    [860,401,.233144686,.580387592,.418919176,6]
  ]);
});

test('compare separates missing, dark, spurious and excess light, skipping uncertain roots',()=>{
  const rgb=new Float32Array([
    1,1,1,6, 0,0,0,0, .5,.5,.5,4, 1,1,1,-1,
    1,1,1,4, 1,1,1,1, 0,0,0,0, 1,1,1,4
  ]);
  const buf=Buffer.alloc(64);
  const words=[0,0x3800,0x3c00,0,0x3800,0x3c00,1,0x3c00];
  for(const [i,word] of words.entries())for(let j=0;j<3;j++)buf.writeUInt16LE(word,i*8+j*2);
  const {samples,...metrics}=compare(rgb,buf,4,[1,0]);
  assert.deepEqual(metrics,{n:7,zeros:1,lost:1,falseLit:2,bad:2,over:2,rare:1,dup:2,side:1,err:2.5,abs:2.5});
  assert.deepEqual(samples.lost,[{x:0,y:1,flags:6,expected:[1,1,1],actual:[0,0,0]}]);
  assert.deepEqual(samples.falseLit[1],{x:2,y:0,flags:0,expected:[0,0,0],actual:[2**-24,2**-24,2**-24]});
  assert.throws(()=>compare(rgb,buf.subarray(8),4,[1,0]),/capture size/);
  assert.throws(()=>compare(rgb.subarray(4),buf,4,[1,0]),/reference size/);
  for(const word of [0x7c00,0xfc00,0x7e00]){
    buf.writeUInt16LE(word,0);
    assert.throws(()=>compare(rgb,buf,4,[1,0]),/non-finite/);
  }
});
