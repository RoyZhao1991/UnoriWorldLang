import assert from 'node:assert/strict';
import {scenePool} from '../../runtime/scene-pool.js';

function sample(){
  const queue=[],destroyed=[];
  const pool=scenePool({queue:{onSubmittedWorkDone(){
    const fence=Promise.withResolvers();
    queue.push(fence);
    return fence.promise;
  }}},128);
  const make=id=>({destroy:()=>destroyed.push(id)});
  return {pool,queue,destroyed,make};
}
for(const order of ['published-first','checked-first']){
  const {pool,queue,destroyed,make}=sample();
  const a=pool.scene(64),b=pool.scene(64),tiny=pool.scene(63);
  const h=a.reserveLocal(64),texture=make('shared');
  if(order==='published-first')a.commit();
  assert.equal(b.hasAttachment('color',64),false);
  assert.equal(a.publishAttachment(h,'color',texture),true);
  if(order==='checked-first'){
    assert.equal(b.hasAttachment('color',64),false);
    a.commit();
  }
  assert.equal(a.capacity().worldCharged,64);
  assert.equal(a.hasAttachment('color',64),false);
  assert.equal(b.attachment('color',32),undefined);
  assert.equal(b.attachment('distance',64),undefined);
  assert.equal(b.hasAttachment('color',64),true);
  assert.throws(()=>tiny.attachment('color',64),e=>e.code==='WORLD_BUDGET'&&e.details.shortfall===1);
  assert.equal(tiny.capacity().worldCharged,0);
  const borrowed=b.attachment('color',64);
  assert.equal(borrowed.attachment,texture);
  assert.equal(b.hasAttachment('color',64),false);
  assert.equal(b.capacity().worldCharged,64);
  assert.equal(pool.report().refs,2);
  assert.equal(pool.report().bytes,64);
  a.retire([h]);
  assert.equal(queue.length,0);
  assert.equal(a.capacity().worldCharged,0);
  assert.equal(borrowed.attachment,texture);
  // Closing the first owner must not destroy a texture in use.
  a.close();
  b.retire([borrowed]);
  assert.throws(()=>borrowed.attachment,/invalid lease/);
  assert.equal(b.capacity().worldCharged,64);
  assert.equal(pool.report().retiring,64);
  assert.equal(tiny.hasAttachment('color',64),false);
  assert.deepEqual(destroyed,[]);
  assert.equal(queue.length,1);
  queue.shift().resolve();await pool.settled();
  assert.deepEqual(destroyed,['shared']);
  assert.equal(b.capacity().worldCharged,0);
  assert.equal(pool.report().bytes,0);
  assert.equal(pool.report().idle,0);
  tiny.close();b.close();
}
{
  const {pool,queue,make,destroyed}=sample();
  const a=pool.scene(),b=pool.scene();
  const late=a.reserveLocal(64);
  a.retire([late]);a.commit();
  assert.equal(a.publishAttachment(late,'depth',make('raced')),false);
  assert.equal(b.hasAttachment('depth',64),false);
  const ready=a.reserveLocal(64);
  a.publishAttachment(ready,'depth',make('new'));
  b.attachment('depth',64);
  b.close();a.close();
  assert.equal(pool.report().retiring,128);
  queue.pop().resolve();await Promise.resolve();
  assert.equal(pool.report().bytes,64);
  assert.deepEqual(destroyed,['new']);
  queue.pop().resolve();await pool.settled();
  assert.equal(pool.report().entries,0);
}
for(const lose of [true,false]){
  const {pool,queue,destroyed,make}=sample();
  const a=pool.scene(),b=pool.scene(),h=a.reserveLocal(64);
  a.publishAttachment(h,'depth',make('lost'));a.commit();
  const k=b.attachment('depth',64);
  if(lose){
    pool.invalidate();
    assert.throws(()=>k.attachment,/lost/);
  }else{
    b.close();a.close();
    queue[0].reject(Error('failed'));await pool.settled();
    assert.throws(()=>pool.scene(),/queue failed/);
    assert.equal(pool.report().bytes,64);
    pool.invalidate();
  }
  assert.equal(pool.report().bytes,0);
  assert.deepEqual(destroyed,[]);
  assert.equal(pool.report().entries,0);
}

// A caller may already be awaiting the old queue when loss is delivered.
// Clearing the live set does not settle a previously captured Promise.all.
for(const reject of [false,true]){
  const {pool,queue,destroyed,make}=sample();
  const a=pool.scene(),h=a.reserveLocal(64);
  a.publishAttachment(h,'depth',make('retired'));a.commit();a.close();
  assert.equal(pool.report().retiring,64);
  let done=0;
  const drains=[pool.settled(),pool.settled()].map(p=>p.then(()=>done++));
  await new Promise(ok=>setImmediate(ok));
  assert.equal(done,0);
  pool.invalidate();
  await new Promise(ok=>setImmediate(ok));
  assert.equal(done,2);
  await Promise.all(drains);
  if(reject)queue[0].reject(Error('late'));else queue[0].resolve();
  await new Promise(ok=>setImmediate(ok));
  assert.equal(pool.report().closed,'lost');
  assert.equal(pool.report().bytes,0);
  assert.deepEqual(destroyed,[]);
}
