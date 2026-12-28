// Independent diagnostic only. The Node atlas never enters a response.
// Front and tail padding, indexing, chart metadata and polynomial words
// are distinguished so near-zero coefficient noise cannot mask drift.
import assert from 'node:assert/strict';
import {prepare} from '../equation/inverse-band.mjs';
import {digest} from '../scatter-beam.mjs';

function difference(a,b,records){
  assert.equal(a.length,b.length);
  const start=a[6]*4;
  assert.equal(start,b[6]*4);
  assert.equal((a.length-start)%(4*records),0);
  const kinds=['index','bounds','anchor','shape','matrix','radius','coeff'];
  const counts=Object.fromEntries(kinds.map(k=>[k,0]));
  let relative=0,relativeAbove=0,changed=0,peak=0,sum=0,nearZero=0,signChanges=0,worst,largest=0;
  for(let i=0;i<a.length;i++){
    if(Object.is(a[i],b[i]))continue;
    assert.ok(Number.isFinite(a[i])&&Number.isFinite(b[i]));
    changed++;
    const pos=(i-start)%(4*records);
    const kind=i<start?'index':kinds[1+Math.min(5,Math.floor(pos/4))];
    counts[kind]++;
    const magnitude=Math.max(Math.abs(a[i]),Math.abs(b[i]));
    largest=Math.max(largest,magnitude);
    if(magnitude<=1e-10)nearZero++;
    if(Math.sign(a[i])!==Math.sign(b[i]))signChanges++;
    const error=Math.abs(a[i]-b[i]);sum+=error;
    if(magnitude>0)relative=Math.max(relative,error/magnitude);
    if(magnitude>1e-10)relativeAbove=Math.max(relativeAbove,error/magnitude);
    if(!worst||error>peak){peak=error;worst={i,kind,node:a[i],browser:b[i]};}
  }
  return {words:a.length,changed,nearZero,signChanges,counts,peak,largest,relative,relativeAbove,mean:sum/a.length,worst:worst??null};
}

export function compare(expected,bytes,tableSize){
  const {map}=prepare(expected.t);
  const node=map.atlas;
  assert.equal(digest(node),expected.raw);
  assert.equal(node.byteLength,bytes.byteLength);
  const padded=Buffer.alloc(tableSize);
  padded.set(bytes);
  const browser=new Float32Array(padded.buffer,padded.byteOffset,bytes.byteLength/4);
  const delta=difference(node,browser,map.stats.records);
  return {t:expected.t,node:expected.raw,browser:digest(bytes),padded:digest(padded),...delta};
}
