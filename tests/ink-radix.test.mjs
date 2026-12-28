import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {matchInk} from '../runtime/ink-match.js';
import {runtimeSection} from '../src/web.mjs';

const src=readFileSync(new URL('../runtime/ink-match.js',import.meta.url),'utf8');
const simple=runtimeSection(src,'inkradix',false);
const {matchInk:reference}=await import('data:text/javascript,'+encodeURIComponent(simple));
test('ink pairing preserves stable x/y ties across large groups, offsets and short tails',()=>{
  assert.ok(!simple.includes('function radix'));
  let seed=4352;
  function cloud(n){
    const points=new Float32Array(4*n+12).subarray(12);
    for(let i=0;i<n;i++){
      seed=Math.imul(seed,1664525)+1013904223>>>0;
      const k=4*i;
      points[k]=((seed&127)+1)/128;
      points[k+1]=(((seed>>>7)&31)+1)/32;
      points[k+2]=0.75;
      points[k+3]=Math.floor(3*i/n);
    }
    return points;
  }
  for(const n of [1023,1024,1025,8192,12589]){
    const a=cloud(n),b=cloud(n);
    const check=opts=>assert.deepEqual(matchInk(a,b,opts),reference(a,b,opts));
    check({aspect:1.4});
    check({beforeText:'甲甲1',afterText:'甲2甲',aspect:0.45});
    b[0]=-0;a[0]=-0.75;
    check({aspect:3});
  }
});
