import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runtimeSection} from '../src/web.mjs';

// Exercise the same sections that the standalone player ships.
const source=readFileSync(new URL('../runtime/ink-match.js',import.meta.url),'utf8');
const build=(large,field)=>runtimeSection(runtimeSection(source,'inkradix',large),'inkfield',field);
const load=async code=>(await import('data:text/javascript,'+encodeURIComponent(code))).matchInk;
const plain=await load(build(false,false)),previous=await load(build(true,false)),fast=await load(build(true,true));

// Synthetic seven-segment numerals. Dense horizontal bands give many equal
// x and y keys. A coprime stride mimics the previous target's reassignment.
function digits(text,stride=1){
  const masks=[63,6,91,79,102,109,125,7,127,111],ink=[];
  for(let g=0;g<text.length;g++)for(let y=0;y<320;y++)for(let x=0;x<160;x++){
    const bar=y<24?1:y>=296?8:Math.abs(y-160)<12?64:
      x<24?(y<160?32:16):x>=136?(y<160?2:4):0;
    if(masks[text[g]]&bar)ink.push((160*g+x)*320+y);
  }
  const n=12288,points=new Float32Array(4*n+8).subarray(8);
  for(let i=0;i<n;i++){
    const cell=ink[Math.floor((i+.5)*ink.length/n)],x=Math.floor(cell/320),k=4*((i*stride)%n);
    points[k]=(x+.5)/(160*text.length);
    points[k+1]=(cell%320+.5)/320;
    points[k+2]=1;
    points[k+3]=Math.floor(x/160);
  }
  return points;
}

test('large field assignments retain every index through unequal, repeated and changing digits',t=>{
  assert.equal(build(false,true),build(false,false));
  assert.doesNotMatch(build(true,false),/wideRadix/);
  for(const [beforeText,afterText] of [['31','30'],['29','30'],['38','33']]){
    const args=[digits(beforeText,4117),digits(afterText),{beforeText,afterText,aspect:.81}];
    const expected=plain(...args);
    assert.deepEqual(previous(...args),expected);
    assert.deepEqual(fast(...args),expected);
    if(process.env.WL_INK_MATCH_BENCH==='1'){
      const times=[[],[]],runs=[previous,fast];
      for(let i=-6;i<16;i++)for(let j=0;j<2;j++){
        const id=(i+j)&1,start=performance.now();
        const map=runs[id](...args),elapsed=performance.now()-start;
        assert.deepEqual(map,expected);
        if(i>=0)times[id].push(elapsed);
      }
      const [previousMs,fieldMs]=times.map(a=>{
        a.sort((x,y)=>x-y);return (a[7]+a[8])/2;
      });
      t.diagnostic(JSON.stringify({beforeText,afterText,count:expected.length,previousMs,fieldMs}));
    }
  }
});

test('wide bins cover positive finite binary32 keys and preserve the zero and negative fallback',()=>{
  const a=digits('12',4117),b=digits('13');
  for(let i=0;i<a.length;i+=52){
    a[i]=2**-149;b[i+1]=3.4028234663852886e38;
  }
  for(const k of [1,-0,-1]){
    a[0]=k;
    const opt={aspect:1.35};
    assert.deepEqual(fast(a,b,opt),plain(a,b,opt));
  }
});
