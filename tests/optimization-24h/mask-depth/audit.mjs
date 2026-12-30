import assert from 'node:assert/strict';
import {programs,dynamicNames} from './cases.mjs';

function check(updated,samples){
  const {key,release}=updated;
  assert.equal(updated.masked,!['opaque','blend'].includes(key));
  const active=dynamicNames.has(key)||key==='storage';
  if(['source','via','vary','medium','assign'].includes(key))assert.deepEqual(updated.plan.slots,[0]);
  if(key==='storage')assert.equal(updated.cells,1);
  if(key==='pattern')assert.equal(updated.plan.textures,true);
  if(key==='clock')assert.equal(updated.plan.clock,true);
  if(key==='field')assert.equal(updated.plan.field,true);
  if(key==='tinted')assert.equal(updated.plan.tint,true);
  if(key==='constant')assert.deepEqual(updated.plan,{slots:[],clock:false});
  for(const row of samples){
    if(key==='pattern'&&release){assert.equal(row.passes,undefined);continue;}
    assert.deepEqual(row.passes[0],[1,1,1,3]);
    assert.equal(row.passes.length,5);
    for(const [index,stamp] of row.passes.slice(1).entries()){
      const fresh=row.mode==='legacy'?row.masked:
        row===updated&&((active&&index<3)||key==='clock'||key==='pattern'&&index===0);
      const z=fresh||key==='medium';
      assert.deepEqual(stamp,[+z,+fresh,+fresh,0],JSON.stringify({key,mode:row.mode,release,index}));
    }
  }
}

export function verify(rows,packaging=[false,true],historical=true){
  const modes=historical?['release','current','patched','legacy']:['patched'];
  const entries=new Map(rows.map(r=>[[r.mode,r.key,r.release].join('/'),r]));
  assert.equal(entries.size,rows.length);
  assert.equal(entries.size,modes.length*packaging.length*Object.keys(programs).length);
  let pages=0,frames=0;
  const summary=[];
  for(const release of packaging)for(const key of Object.keys(programs)){
    const samples=modes.map(mode=>entries.get([mode,key,release].join('/')));
    for(const row of samples){
      assert.ok(row,key);
      assert.match(row.shader,/^[0-9a-f]{64}$/);
      assert.match(row.wasm,/^[0-9a-f]{64}$/);
      if(row.mode!=='release')assert.match(row.build,/^[0-9a-f]{64}$/);
      if(row.passes){pages++;frames+=row.passes.length;}
    }
    const updated=samples[modes.indexOf('patched')];
    check(updated,samples);
    const signature=row=>row.passes?.map(r=>r[1]).join('');
    if(historical){
      const [released,original,,legacy]=samples;
      assert.equal(updated.shader,original.shader,key+' shader unchanged');
      assert.equal(legacy.shader,original.shader);
      assert.equal(updated.wasm,original.wasm,key+' complete Wasm bytes unchanged');
      assert.equal(updated.build,original.build,key+' snapshot identity unchanged');
      assert.equal(legacy.wasm,original.wasm);
      assert.equal(legacy.build,original.build);
      assert.deepEqual(released.passes,original.passes);
      if(!release)summary.push({key,old:signature(original),now:signature(updated),legacy:signature(legacy)});
    }else summary.push({key,now:signature(updated)});
  }
  return {pages,frames,compilations:entries.size,summary};
}
