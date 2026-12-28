// CPU-only checks of the witness. Do not turn these into benchmark samples.
import assert from 'node:assert/strict';
import {compare,passes,quality} from './verify.mjs';

const image=(hdr,rgba)=>({hdr:Uint32Array.of(hdr),rgba:Uint8Array.from(rgba)});
const black=image(0,[0,0,0,255]);
const test=image((16<<6)|((14<<6)<<11)|((15<<5)<<22),[2,3,4,255]);
const diff=compare(black,test);
assert.equal(diff.hdr.max,2);
assert.equal(diff.hdr.square,5.25);
assert.equal(diff.rgba.max,4);
assert.equal(diff.rgba.square,29);
assert.equal(compare(test,test).hdr.pixels,0);
assert.equal(compare(black,image(1,[0,0,0,255])).hdr.max,2**-20);
assert.throws(()=>compare(black,image(31<<6,[0,0,0,255])),/Non-finite/);
assert.throws(()=>compare(black,image(0,[0,0,0,0])),/alpha/);
for(const w of [1920,3840]){
  const {data}=await quality(w,false,process.argv[2]);
  for(const [id,r] of Object.entries(data.engines)){
    const main=x=>x.find(p=>p.depth&&p.targets[0]?.[0][0]==='rg11b10ufloat');
    for(const change of [
      p=>p.draws[0][2]--,
      p=>p.draws[0][1]-=3,
      p=>p.depth[3]=1,
      p=>p.targets[0][0][3]=1,
      p=>p.targets[1][0][0]='rg8unorm',
      p=>p.targets[0][1][1]/=2
    ]){
      const fake=structuredClone(r.work);
      change(main(fake));
      assert.throws(()=>passes(w,id,fake),assert.AssertionError);
    }
    const noAO=r.work.filter(p=>p.targets[0]?.[0][0]!=='rg16float');
    assert.throws(()=>passes(w,id,noAO),assert.AssertionError);
  }
}
console.log('Packed-color, depth, geometry and sample guards passed.');
