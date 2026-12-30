import assert from 'node:assert/strict';
import {webcrypto,createHash} from 'node:crypto';
import {setImmediate as turn} from 'node:timers/promises';
import {player} from './player.mjs';
import {contactPage} from './contacts.mjs';

const finger=(pointerId,clientX=8)=>({pointerId,pointerType:'touch',clientX,clientY:12,button:0,buttons:1,preventDefault(){}});
const until=async fn=>{
  for(let i=0;i<3000;i++){if(fn())return;await turn();}
  assert.fail('Unresolved transition');
};
async function open(a,b,release=false,stream=false,fromContact=false){
  const pages=new Map();
  function put(bytes){
    const key=createHash('sha256').update(bytes).digest('hex')+'.wlp';
    pages.set(key,bytes);return key;
  }
  const {meta,html}=contactPage(a,b,{release,store:stream?put:undefined,fromContact});
  assert.equal(!!meta.scenes.plan.touch,a||b);
  assert.equal(html.includes('function touchInput('),a||b);
  const page=await player(html,{manual:!release});
  page.context.crypto=webcrypto;
  page.context.fetch=async name=>new Response(pages.get(name));
  const {nodes,wl,dispatch}=page;
  const down=id=>nodes.gpu.send('pointerdown',finger(id));
  const move=id=>dispatch('pointermove',finger(id,21));
  const up=id=>dispatch('pointerup',finger(id,34));
  const read=()=>wl.io.read();
  const step=async()=>release?await page.step():await wl.step(1);
  const tap=async code=>{
    page.key(code);dispatch('keyup',{code,preventDefault(){}});
    await step();
  };
  return {...page,down,move,up,read,step,tap,settled:()=>wl.scenes.settled()};
}
for(const [a,b] of [[true,false],[false,true],[true,true],[false,false]]){
  const p=await open(a,b,false,b);
  const {wl,nodes,down,move,up,step,tap,read,settled}=p;
  const old=nodes.gpu,prior=wl.io;
  const gate=Promise.withResolvers();p.opened[0].dev.pipelineGate=gate.promise;
  await tap('Digit1');await until(()=>wl.scenes.report().device.scenes===2);
  down(34);move(34);down(51);
  gate.resolve();await until(()=>wl.scenes.report().waitingFor==='input');
  assert.equal(nodes.gpu,old);
  await step();await settled();
  assert.equal(prior.read().legacy,a?0:12);
  if(a){assert.equal(prior.read().starts,2);assert.equal(prior.read().balance,2);}
  assert.equal(wl.scenes.report().current,1);
  assert.ok(!old.hasPointerCapture(34)&&!old.hasPointerCapture(51));
  move(51);up(34);up(51);old.send('pointerdown',finger(34));
  await step();
  assert.equal(read().legacy,0);
  if(b)assert.equal(read().balance+read().ended+read().moved,0);
  down(34);down(51);
  old.send('lostpointercapture',finger(34));
  nodes.gpu.send('lostpointercapture',finger(34)); // queued loss, still captured
  move(34);up(51);await step();
  if(b){
    assert.equal(read().balance,1);assert.equal(read().legacy,0);
    assert.equal(read().owner,2);assert.equal(read().moved,1);
    assert.equal(read().ended,1);assert.equal(read().cancelled,0);
  }else assert.equal(read().legacy,112);
  nodes.gpu.releasePointerCapture(34);
  nodes.gpu.send('lostpointercapture',finger(34));
  p.dispatch('blur');up(34);await step();
  if(b){assert.equal(read().cancelled,1);assert.equal(read().owner,1);assert.equal(read().balance,0);}
  else assert.equal(read().legacy,212);
  await tap('Digit0');await settled();
  assert.equal(wl.scenes.report().current,0);
  down(34);await step();
  if(a){assert.equal(read().owner,1);assert.equal(read().starts,1);assert.equal(read().balance,1);}
  else assert.equal(read().legacy,1);
}
// Scene publication fails before changing the owner. The old contact
// can still move and end, and its physical capture remains intact.
{
  const p=await open(true,false);
  const old=p.nodes.gpu;
  old.replaceWith=()=>{throw Error('surface swap refused');};
  p.down(1);await p.tap('Digit1');await p.settled();
  assert.equal(p.wl.scenes.report().rejected,1);
  assert.equal(p.wl.scenes.report().current,0);
  assert.ok(old.hasPointerCapture(1));
  p.move(1);p.up(1);await p.step();
  assert.equal(p.read().balance,0);
  assert.equal(p.read().ended,1);
  assert.equal(p.read().moved,1);
}
// Child contacts participate in the child's own checkpoint. Restoring a
// native capture is impossible, so one cancellation follows the saved queue.
{
  const p=await open(false,true);
  await p.tap('Digit1');await p.settled();
  p.down(7);await p.step();p.move(7);
  const saved=await p.wl.world.snapshot();
  p.up(7);await p.step();
  assert.equal(p.read().balance,0);
  p.wl.world.restore(saved);await p.step();
  assert.equal(p.read().moved,1);assert.equal(p.read().cancelled,1);
  assert.equal(p.read().ended,0);assert.equal(p.read().balance,0);
  p.down(7);await p.step();
  assert.equal(p.read().owner,2);
  p.dispatch('orientationchange');p.dispatch('resize');
  await p.step();
  assert.equal(p.read().balance,0);assert.equal(p.read().cancelled,2);
  p.down(11);await p.step();
  p.opened[0].dev.destroy();
  await until(()=>p.wl.recovered===1);
  await p.step();
  assert.equal(p.read().balance,0);assert.equal(p.read().cancelled,3);
}
for(const release of [true,false]){
  const p=await open(true,true,release,true,true);
  p.down(44);await p.step();await p.settled();
  assert.equal(p.wl.scenes.report().current,1);
  p.up(44);await p.step();
  assert.equal(p.read().balance+p.read().legacy+p.read().ended,0);
  p.down(44);await p.step();
  assert.equal(p.read().balance,1);
}
console.log('Touch ownership across mixed scene switches, failures, snapshots, recovery and streams passed');
