import assert from 'node:assert/strict';
import test from 'node:test';
import {inkLookahead} from '../runtime/ink-warm.js';

function harness(){
  const abort=new AbortController(),idle=new Map(),calls=[];
  let next=0,worker;
  const host={
    requestIdleCallback(cb){idle.set(++next,cb);return next;},
    cancelIdleCallback(n){idle.delete(n);},
    Worker:class{
      constructor(){worker=this;}
      postMessage({key}){calls.push(key);}
      terminate(){calls.push('stopped');}
    },
    Blob,URL:{createObjectURL:()=>'blob:fake',revokeObjectURL:url=>calls.push(url)}
  };
  const forecast=inkLookahead(abort.signal,host);
  const flush=(time=8)=>{
    for(const [id,cb] of [...idle]){idle.delete(id);cb({timeRemaining:()=>time});}
  };
  return {host,abort,forecast,idle,flush,calls,get worker(){return worker;}};
}

test('digit hints preserve cell count, direction, idle budget and lifecycle',()=>{
  const {forecast:f,idle,flush,abort}=harness(),guesses=[];
  for(const text of ['','-1','99','10 °C','6.2','三','1234567890123456'])
    f.schedule(text,'',s=>guesses.push(s));
  assert.equal(idle.size,0);
  f.schedule('019','018',s=>guesses.push(s));
  flush(1);assert.deepEqual(guesses,[]);
  flush();
  f.schedule('010','011',s=>guesses.push(s));flush();
  f.schedule('00','01',s=>guesses.push(s));flush();
  assert.deepEqual(guesses,['020','009']);
  f.schedule('12','11',s=>guesses.push(s));
  abort.abort();assert.equal(idle.size,0);
  f.schedule('12','11',s=>guesses.push(s));assert.equal(idle.size,0);
});

test('one pending worker result is private until an exact live key is consumed once',()=>{
  const a=harness(),f=a.forecast;
  const job=k=>f.run({key:k,mask:new Uint8Array(4)},()=>{},()=>{},()=>{},()=>{});
  job('live');job('ignored');
  assert.deepEqual(a.calls,['live']);assert.equal(f.take('live'),undefined);
  const data={key:'live',out:{status:1}};
  a.worker.onmessage({data});
  assert.equal(f.take('different font or layout'),undefined);
  assert.equal(f.take('live'),data);
  assert.equal(f.take('live'),undefined);
  job('cancel');a.abort.abort();
  a.worker.onmessage({data});
  assert.equal(f.take('live'),undefined);
  assert.deepEqual(a.calls,['live','cancel','stopped','blob:fake']);
});

test('blocked and failing workers leave synchronous rendering available',()=>{
  assert.equal(inkLookahead(undefined,{}),undefined);
  const a=harness();
  a.host.Worker=class{constructor(){throw Error('workers blocked');}};
  a.forecast.schedule('1','0',()=>a.forecast.run({key:'2',mask:new Uint8Array(4)},()=>{},()=>{},()=>{},()=>{}));
  assert.doesNotThrow(()=>a.flush());
  assert.deepEqual(a.calls,['blob:fake']);
  assert.equal(a.forecast.take('2'),undefined);
  a.forecast.schedule('2','1',()=>assert.fail('disabled'));
  assert.equal(a.idle.size,0);
});
