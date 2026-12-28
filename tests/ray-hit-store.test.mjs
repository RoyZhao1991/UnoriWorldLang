import assert from 'node:assert/strict';
import test from 'node:test';
import {hitStore} from '../runtime/cinema.js';

// Resolve the device's error scopes manually so a stale resize really
// finishes after the newer one. No allocation is bound speculatively.
function device(){
  const pending=[],stats={bytes:256};
  const dev={limits:{maxStorageBufferBindingSize:1<<20,maxBufferSize:1<<20},
    pushErrorScope(){},
    popErrorScope(){return new Promise(resolve=>pending.push(resolve));},
    createBindGroup:({entries})=>entries.map(e=>e.resource.buffer)};
  const store=hitStore(dev,stats,'cached',{},null,size=>({size,destroy(){this.destroyed=true;}}));
  const resize=n=>{
    const all=[],item=[null,'ordinary',null];
    store.resize(n,n,all,[{item,entries:[]}]);
    const [validation,allocation]=pending.splice(0);
    return {all,item,async finish(error=null){
      validation(null);allocation(error);
      await new Promise(resolve=>setImmediate(resolve));
    }};
  };
  return {store,stats,resize};
}

test('asynchronous allocation failures and superseded resizes never install cache bindings',async()=>{
  const {store,stats,resize}=device();
  const first=resize(5),second=resize(9),current=resize(11);
  assert.equal(stats.rayHitCacheReason,'pending');
  assert.equal(current.item[1],'ordinary');
  assert.equal(store.prepare(new Float32Array(32)),0);
  await current.finish();
  await second.finish();
  await first.finish({message:'out of memory'});
  for(const stale of [first,second]){
    assert.equal(stale.item[1],'ordinary');
    assert.ok(stale.all.every(b=>b.destroyed));
  }
  assert.equal(current.item[1],'cached');
  assert.deepEqual(current.item[2],current.all);
  assert.equal(stats.rayHitCacheReason,null);
  assert.equal(stats.bytes,256+11*11*32);
  const failed=resize(8);
  await failed.finish({message:'out of memory'});
  assert.equal(failed.item[1],'ordinary');
  assert.ok(failed.all.every(b=>b.destroyed));
  assert.equal(stats.rayHitCacheBytes,0);
  assert.equal(stats.rayHitCacheReason,'allocation');
});

test('all twelve camera words are compared exactly, including signed zero and a one-bit jitter',async()=>{
  const {store,resize}=device();
  await resize(6).finish();
  const frame=new Float32Array(64).subarray(8),words=new Uint32Array(frame.buffer,frame.byteOffset,32);
  let epoch=store.prepare(frame);
  for(let i=16;i<32;i++){
    words[i]=0x80000000;
    if(i%4!==3)epoch++;
    assert.equal(store.prepare(frame),epoch);
    words[i]^=1;
    if(i%4!==3)epoch++;
    assert.equal(store.prepare(frame),epoch);
  }
  store.invalidate();
  assert.equal(store.prepare(frame),epoch+1);
  assert.equal(store.prepare(frame),epoch+1);
});
