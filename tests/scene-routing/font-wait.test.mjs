// A detached font decoder must not keep the scene pump waiting. Run the
// generated player unchanged, holding the native promise inside the VM.
import assert from 'node:assert/strict';
import {setImmediate as turn} from 'node:timers/promises';
import {webPage} from '../../src/web.mjs';
import {linked} from '../vector-font.mjs';
import {player} from './player.mjs';

async function until(ready,why){
  for(let i=0;i<3000;i++){if(ready())return;await turn();}
  assert.fail(why);
}
for(const release of [false,true]){
  const html=webPage(linked({first:null,second:'B',release}));
  const {wl,context,document,nodes,key,dispatch,step}=await player(html,{manual:false});
  const faces=[],fonts=document.fonts=new Set();
  context.FontFace=class {
    constructor(family){this.family=family;this.gate=Promise.withResolvers();}
    load(){faces.push(this);return this.gate.promise;}
  };
  async function tap(code){
    key(code);dispatch('keyup',{code,preventDefault(){}});await step();
  }
  async function settled(){
    let done=false;
    const task=wl.scenes.settled().then(()=>{done=true;});
    await until(()=>done,'withdrawn font is still blocking scene selection');
    await task;
  }
  const report=()=>wl.scenes.report(),root=nodes.gpu;
  await tap('Digit1');
  await until(()=>faces.length===1,'missing first decoder');
  assert.equal(report().staging,1);
  await tap('KeyR');
  await settled();
  assert.equal(report().current,0);
  assert.equal(report().staging,null);
  assert.strictEqual(nodes.gpu,root);
  assert.equal(fonts.size,0);

  // A genuine failure still belongs to the current transaction.
  await tap('Digit1');
  await until(()=>faces.length===2,'retry blocked by unfinished decoder');
  faces[1].gate.reject(Error('current decoder failed'));
  await settled();
  assert.equal(report().current,0);
  assert.equal(report().lastError.code,'E_FONT');
  assert.equal(report().rejected,1);
  assert.strictEqual(nodes.gpu,root);
  assert.equal(fonts.size,0);

  await tap('KeyR');await tap('Digit1');
  await until(()=>faces.length===3,'missing third decoder');
  faces[2].gate.resolve(faces[2]);
  await settled();
  assert.equal(report().current,1);
  const active=nodes.gpu;
  assert.notStrictEqual(active,root);
  assert.deepEqual([...fonts],[faces[2]]);
  if(release)faces[0].gate.reject(Error('obsolete decoder failed'));
  else faces[0].gate.resolve(faces[0]);
  await turn();await settled();
  assert.equal(report().current,1);
  assert.equal(report().changes,1);
  assert.equal(report().rejected,1);
  assert.strictEqual(nodes.gpu,active);
  assert.deepEqual([...fonts],[faces[2]]);
  if(!release)assert.equal(wl.trap,null);
  dispatch('pagehide',{persisted:false});await turn();
  assert.equal(fonts.size,0);
}
