import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {measure} from '../projection/cert/archive.mjs';
import {color} from '../continuation/forward-map.mjs';
import {digest} from '../scatter-beam.mjs';

export function samples(){
  const table=new Map();
  const result=measure(({t,x,y,a,b,rgb,roots})=>{
    if(!table.has(t))table.set(t,[]);
    const expected=rgb??roots.reduce((v,r)=>color(r,a,b).map((e,i)=>e+v[i]),[0,0,0]);
    table.get(t).push({x,y,expected});
  });
  const stored=JSON.parse(readFileSync(new URL('../../evidence/projection/certificate.json',import.meta.url)));
  assert.deepEqual(result,stored);
  return table;
}

// Preserve original binary16 words for independent re-analysis.
export function gather(points){
  const {hdr}=capture;
  const src=new Uint16Array(hdr.buffer,hdr.byteOffset,hdr.byteLength/2);
  const dst=new Uint16Array(points.length*3);
  for(const [i,[x,y]] of points.entries()){
    const start=4*(1920*y+x);
    dst.set(src.subarray(start,start+3),i*3);
  }
  return new Uint8Array(dst.buffer).toBase64();
}
function half(word){
  const e=(word>>10)&31,m=word&1023;
  assert.ok(!(word&32768)&&e!==31);
  return e?(1+m/1024)*2**(e-15):m*2**-24;
}
export function analyze(table,rows,k){
  const sum=v=>v.reduce((a,b)=>a+b,0);
  const errors=[],records=[];
  for(const [t,points] of table){
    const row=rows.find(p=>p.w===1920&&p.t===t&&p.k===k);
    const bytes=Buffer.from(row.triples,'base64');
    assert.equal(bytes.length,points.length*6);
    const fixed=points.map(({x,y,expected},i)=>{
      const rgb=[0,2,4].map(offset=>half(bytes.readUInt16LE(6*i+offset)));
      const err=sum(rgb)/sum(expected)-1;
      errors.push(err);
      const pinned=row.points.find(p=>p.x===x&&p.y===y);
      if(pinned)assert.deepEqual(rgb,pinned.rgb);
      return {x,y,t,expected,rgb,err};
    });
    records.push(...fixed);
  }
  assert.equal(errors.length,11516);
  const abs=errors.map(Math.abs).sort((a,b)=>a-b);
  const p=q=>abs[Math.ceil(q*abs.length)-1];
  const worst=records.sort((a,b)=>Math.abs(b.err)-Math.abs(a.err)).slice(0,5);
  return {k,n:abs.length,under:errors.filter(v=>v<-.01).length,over:errors.filter(v=>v>.01).length,
    p50:p(.5),p95:p(.95),p99:p(.99),mean:sum(abs)/abs.length,max:abs.at(-1),worst,hash:digest(JSON.stringify(errors))};
}
