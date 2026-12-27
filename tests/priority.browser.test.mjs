import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
import {ROOT,overlay} from './util.mjs';

test('05.01.07 + .09: native slider above gearbox routes clicks, double clicks and drags exclusively',async t=>{
  const main=join(ROOT,'examples/mechanism/main.wl');
  const readFile=overlay({[main]:s=>s.replace('{id:"drive",','{id:"drive",nodes:[{kind:"control",id:"speed",control:"rpm",label:"转速"}],')});
  const dir=mkdtempSync(join(tmpdir(),'wl-priority-')),file=join(dir,'index.html');
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(file,webPage(compile(main,{readFile,portable:true,release:true})));
  const browser=await launch({width:1280,height:720,developer:false});
  t.after(()=>browser.close());
  const p=await browser.page('about:blank');
  await p.cdp('Network.enable');
  await p.cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await p.cdp('Page.navigate',{url:pathToFileURL(file).href});
  await p.ready(30000);
  const state=()=>p.ev('wl.io.state()');
  async function command(action,args,expected='applied'){
    const {generation,revision,branch}=await state();
    const m={source:'user',id:crypto.randomUUID(),generation,revision,branch,expires:Date.now()+30000,action,...args};
    const result=await p.ev('wl.io.command('+JSON.stringify(m)+')');
    assert.equal(result.status,expected,JSON.stringify(result));
    return result;
  }
  const stop=()=>command('set',{changes:{rpm:0},units:{rpm:'rpm'}});
  await stop();
  assert.ok(await p.until('wl.io.state().outputs.massKg>0 && wl.io.state().outputs.speeds[0]===0'));
  const base=(await state()).outputs;
  // Center the real range input on the cover's projection, using only public geometry.
  const [x,y,position]=await p.ev(`(()=>{
    const b=document.querySelector('#gpu').getBoundingClientRect(),[u,v]=wl.io.state().outputs.coverPoint;
    const x=Math.round(b.left+(b.width+u*b.height)/2),y=Math.round(b.top+(1-v)*b.height/2);
    const r=document.querySelector('[data-id=speed] input[type=range]').getBoundingClientRect();
    return [x,y,[x-r.left-r.width/2,y-r.top-r.height/2]];
  })()`);
  await command('object',{key:'speed',changes:{position}});
  const hit=()=>p.ev(`document.elementFromPoint(${x},${y}).id`);
  assert.equal(await hit(),'field-speed');
  // Observe the actual phases as well as the composed path. Never consume events here.
  await p.ev(`(()=>{
    const events=new WeakMap(),slider=document.querySelector('#field-speed'),gpu=document.querySelector('#gpu');
    window.trace=[];
    const name=n=>n.id||n.dataset?.id||n.nodeName||'window';
    for(const type of ['pointerdown','pointermove','pointerup','click','dblclick']){
      document.addEventListener(type,e=>{
        const row={type,target:name(e.target),path:e.composedPath().map(name),phases:[e.eventPhase],trusted:e.isTrusted};
        events.set(e,row);window.trace.push(row);
      },true);
      const record=e=>events.get(e).phases.push(e.eventPhase);
      for(const n of [slider,gpu,document])n.addEventListener(type,record);
    }
  })()`);
  async function checkPath(target,types){
    const rows=await p.ev('window.trace.splice(0)');
    const path=target==='gpu'?['gpu']:['field-speed','speed','DIV','SECTION','story'];
    for(const row of rows){
      assert.equal(row.trusted,true);
      assert.equal(row.target,target,row.type);
      assert.deepEqual(row.path,[...path,'stage','BODY','HTML','#document','window'],row.type);
      assert.deepEqual(row.phases,[1,2,3],row.type);
    }
    t.diagnostic(JSON.stringify({at:[x,y],events:rows.map(r=>r.type),path:rows[0]?.path,phases:rows[0]?.phases}));
    // Chrome may also synthesize a click after releasing a captured drag.
    if(types.includes('pointermove')&&rows.at(-1)?.type==='click')rows.pop();
    assert.deepEqual(rows.map(r=>r.type),types);
  }
  const down=(count=1)=>p.mouse('mousePressed',x,y,{button:'left',buttons:1,clickCount:count});
  const up=(count=1,dx=0)=>p.mouse('mouseReleased',x+dx,y,{button:'left',buttons:0,clickCount:count});
  const drag=()=>p.mouse('mouseMoved',x-110,y,{button:'left',buttons:1});
  const click=async count=>{await down(count);await up(count);};
  const single=['pointerdown','pointerup','click'],double=[...single,...single,'dblclick'],move=['pointerdown','pointermove','pointerup'];
  async function untouched(){
    // Allow the fixed-step queue to drain, including while the button is held.
    const {step}=await state();
    assert.ok(await p.until('wl.io.state().step>'+step));
    const s=await state();
    for(const key of ['actions','picked','hover','behind','captured','activePart','positions','cameraEye'])
      assert.deepEqual(s.outputs[key],base[key],key);
    return s.values.rpm;
  }

  await click(1);
  await checkPath('field-speed',single);
  const rpm=await untouched();
  assert.equal(rpm,30);
  await stop();
  await click(1);await click(2);
  await checkPath('field-speed',double);
  assert.equal(await untouched(),rpm);
  await command('grant',{key:'rpm'});
  await down();
  assert.equal(await untouched(),rpm);
  await drag();
  const reduced=await untouched();
  assert.ok(reduced>0 && reduced<rpm);
  assert.equal((await state()).owners.rpm,'user');
  // Keep the native pointer down while an authorized host tries the same field.
  const ai={source:'ai',changes:{rpm:54},units:{rpm:'rpm'}};
  const collision=await command('set',ai,'rejected');
  assert.equal(collision.code,'CONFLICT');
  assert.equal((await command('claim',{source:'ai',key:'rpm'},'rejected')).code,'CONFLICT');
  assert.equal(await untouched(),reduced);
  assert.equal((await state()).owners.rpm,'user');
  await up(1,-110);
  await checkPath('field-speed',move);
  assert.equal(await untouched(),reduced);
  assert.equal((await state()).owners.rpm,null);
  await command('claim',{source:'ai',key:'rpm'});
  await command('set',ai);
  assert.equal(await untouched(),54);
  await command('release',{source:'ai',key:'rpm'});
  await command('set',{changes:{rpm:reduced},units:{rpm:'rpm'}});
  t.diagnostic(JSON.stringify({whileHeld:collision.code,preserved:reduced,afterRelease:54}));

  // Same pixel, no intervening camera change. Only the cover, in front of the gear, responds.
  await command('object',{key:'speed',changes:{visible:false}});
  assert.equal(await hit(),'gpu');
  await down();
  assert.ok(await p.until('wl.io.state().outputs.captured===1 && wl.io.state().outputs.behind===2'));
  await up();
  await checkPath('gpu',single);
  assert.ok(await p.until('wl.io.state().outputs.picked===1 && wl.io.state().outputs.actions===1'));
  await down();
  await drag();
  assert.ok(await p.until('wl.io.state().outputs.positions[0]>.72'));
  const {positions}=(await state()).outputs;
  assert.deepEqual(positions.slice(1),[0,0]);
  await up(1,-110);
  await checkPath('gpu',move);
  assert.ok(await p.until('wl.io.state().outputs.positions[0]<.361 && !wl.io.state().outputs.captured'));
  assert.equal((await state()).outputs.actions,1);
  await click(1);await click(2);
  await checkPath('gpu',double);
  assert.ok(await p.until('wl.io.state().outputs.activePart===1 && wl.io.state().outputs.actions===3'));
  const {values,outputs}=await state();
  assert.equal(values.rpm,reduced);
  t.diagnostic(JSON.stringify({rpm,reduced,positions,actions:outputs.actions,activePart:outputs.activePart}));
  assert.deepEqual(p.errors(),[]);
});
