import {readFileSync} from 'node:fs';
import {createHash,webcrypto} from 'node:crypto';
import {setImmediate as task} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {compile,checkOnly} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {player} from './player.mjs';

const file=name=>fileURLToPath(new URL(name,import.meta.url));
const root=file('root.wl'),child=file('entries/capacity.wl');
const read=p=>readFileSync(p,'utf8');
const linked=read(root).replace('select:', 'preload:"nextEntry",select:')+
'\noutput nextEntry:i32=-1\non key "KeyP" down {nextEntry=1}\non key "KeyQ" down {nextEntry=-1}\non key "KeyI" down {nextEntry=99}\n';
const source=(main=linked,leaf=read(child))=>p=>p===root?main:p===child?leaf:read(p);
const errors=(...args)=>checkOnly(root,{readFile:source(...args)}).errors;
assert.equal(errors().length,0);
for(const input of ['"route"','""','true','"drive"','"phase"','"absent"']){
  const ds=errors(linked.replace('"nextEntry"',input));
  assert.ok(ds.some(d=>/preload/i.test(d.msg)),JSON.stringify(ds));
}
assert.ok(errors(linked,read(child)+'\ninput nextEntry:i32=1\n').some(d=>/preload/i.test(d.msg)));
assert.equal(errors(linked,read(child)+'\noutput nextEntry:i32=-1\n').length,0);
assert.ok(!webPage(compile(root,{portable:true})).includes('createScenePreload'));

async function until(predicate){
 for(let i=0;i<3000;i++){if(predicate())return;await task();}
 assert.fail('Preload did not settle');
}
for(const release of [false,true]){
 const c=compile(root,{portable:true,readFile:source(),release});
 for(const external of [false,true]){
  const chunks=new Map();
  const html=webPage(c,external?b=>{
    const name=createHash('sha256').update(b).digest('hex')+'.wlp';
    chunks.set(name,b);return name;
  }:undefined);
  const open=async()=>{
    const p=await player(html,{manual:!release});
    p.context.crypto=webcrypto;
    let get=name=>new Response(chunks.get(name));
    p.context.fetch=(name,options)=>{assert.ok(chunks.has(name));return get(name,options.signal);};
    const report=()=>p.wl.scenes.report();
    const preload=()=>report().preload;
    const key=async code=>{
      p.key(code);p.dispatch('keyup',{code,preventDefault(){}});
      if(release)await p.step();else await p.wl.step(1);
    };
    const choose=async code=>{await key(code);await p.wl.scenes.settled();};
    return {p,preload,key,report,choose,respond:f=>{get=f;}};
  };
  const {p,key,preload,choose,report}=await open();
  const old=report(),screen=p.nodes.gpu,world=p.wl.world;
  assert.equal(preload().started,0);assert.equal(old.pages?.requests??0,0);
  await key('KeyI');
  assert.equal(preload().lastError.code,'SCENE_INDEX');assert.equal(report().rejected,0);
  await key('KeyP');await until(()=>preload().ready);
  await key('Space');
  assert.equal(p.nodes.gpu,screen);assert.equal(p.wl.world,world);
  assert.equal(p.wl.io.read().localKeys,1);
  assert.equal(preload().started,1);
  assert.equal(preload().compiled,1);
  assert.equal(preload().moduleBytes,c.meta.scenes.rows[1].bytes);
  const d=report().device;
  assert.equal(d.scenes,1);assert.equal(d.bytes,old.device.bytes);
  assert.deepEqual(d.programs,old.device.programs);
  assert.equal(report().pages?.requests??0,Number(external));
  await key('KeyQ');
  assert.equal(preload().discarded,1);assert.equal(preload().moduleBytes,0);
  await key('KeyP');await until(()=>preload().ready);
  await choose('Digit1');
  assert.equal(report().current,1,JSON.stringify(report().lastError));
  assert.equal(preload().hits,1);assert.equal(preload().id,null);
  assert.equal(p.wl.io.read().localKeys,0);
  assert.equal(report().pages?.requests??0,2*Number(external));
  await choose('Digit0');
  assert.equal(report().current,0);assert.equal(preload().started,2);
  if(external){
    // Select while the speculative request is still in transit. A changed
    // hint alone cancels the old request, but an actual demand adopts it.
    for(const action of ['join','cancel','late','bad','retire','burst','bypass','corrupt','retry']){
      const {key,preload,choose,report,p,respond}=await open();
      const gate=Promise.withResolvers(),start=Promise.withResolvers();
      let signal;
      respond((name,s)=>{signal=s;start.resolve();return gate.promise;});
      await key('KeyP');await start.promise;
      assert.equal(report().pages.requests,1);
      assert.equal(report().current,0);assert.equal(preload().ready,false);
      await p.wl.scenes.settled(); // Hints must not block ordinary input or settlement.
      if(action==='burst'||action==='bypass'){
        respond(name=>new Response(chunks.get(name)));
        for(let n=0;n<16;n++){
          await key('KeyQ');await key('KeyP');
          assert.equal(preload().queued,true);
        }
        assert.ok(signal.aborted);
        assert.equal(preload().skipped,15);
        assert.equal(report().pages.requests,1);
        if(action==='burst'){
          gate.reject(Error('old hint'));
          await until(()=>preload().ready);
          assert.equal(preload().started,2);
        }
        await choose('Digit1');
        assert.equal(report().current,1);
        if(action==='bypass'){
          assert.equal(preload().skipped,16);assert.equal(preload().started,1);
          gate.reject(Error('old request after switch'));await task();
        }
        assert.equal(report().pages.requests,2);
        assert.equal(preload().failed,0);
        assert.equal(preload().id,null);
      }else if(action==='retry'){
        await key('Digit1');
        assert.equal(preload().joined,1);
        respond(name=>new Response(chunks.get(name)));
        gate.resolve(new Response(null,{status:503}));
        await p.wl.scenes.settled();
        assert.equal(report().current,1);
        assert.equal(report().pages.requests,2);
        assert.equal(preload().failed,1);
      }else if(action==='join'||action==='cancel'){
        await key('Digit1');
        assert.equal(preload().joined,1);assert.equal(signal.aborted,false);
        if(action==='cancel'){
          await choose('KeyR');
          assert.ok(signal.aborted);
          gate.reject(Error('late transport'));await task();
          assert.equal(report().current,0);assert.equal(report().rejected,0);
        }else{
          gate.resolve(new Response([...chunks.values()][0]));
          await p.wl.scenes.settled();
          assert.equal(report().pages.requests,1);
          assert.equal(report().current,1);
        }
      }else if(action==='retire'){
        p.dispatch('pagehide',{persisted:false});await until(()=>signal.aborted);
        gate.reject(Error('retired'));await task();
        assert.equal(preload().aborted,1);
      }else{
        if(action==='bad'||action==='corrupt'){
          const wrong=new Uint8Array([...chunks.values()][0].length);
          gate.resolve(action==='bad'?new Response(null,{status:404}):new Response(wrong));
          await until(()=>preload().failed===1);
          assert.equal(preload().lastError.code,action==='bad'?'SCENE_HTTP':'SCENE_PAGE');
        }else{
          await key('KeyQ');assert.ok(signal.aborted);
          gate.reject(Error('unused'));await task();
          assert.equal(preload().aborted,1);
        }
        assert.equal(report().rejected,0);assert.equal(report().current,0);
        respond(name=>new Response(chunks.get(name)));
        await choose('Digit1');
        assert.equal(report().pages.requests,2);assert.equal(report().current,1);
      }
    }
  }
  console.log(JSON.stringify({release,external,preload:preload(),bytes:html.length}));
 }
}
