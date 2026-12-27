import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {launch} from './browser.mjs';
test('07-A1 audio, captions, live feedback, seeking and restore on an offline release',async t=>{
  const d=mkdtempSync(resolve(tmpdir(),'wl-audio-'));
  t.after(()=>rmSync(d,{recursive:true,force:true}));
  // Generated test noise, or a local Chinese system voice on macOS. No speech asset is distributed.
  const wav=resolve(d,'sound.wav'),speech='当演示暂停时，字幕和解说也应停在相同的位置。现在可以比较两个方案。';
  const b=Buffer.alloc(44+16000*7);
  b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);
  b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);
  b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(b.length-44,40);
  for(let i=44;i<b.length;i+=2)b.writeInt16LE((Math.imul(i,57658)%317)-158,i);
  writeFileSync(wav,b);
  if(process.platform==='darwin')execFileSync('/usr/bin/say',['-v','Tingting','--data-format=LEI16@22050','-o',resolve(d,'voice.wav'),speech]);
  writeFileSync(resolve(d,'main.wl'),'presentation '+JSON.stringify({media:[
    {id:'voice',start:0,end:5,kind:'voice',src:process.platform==='darwin'?'voice.wav':'sound.wav',text:'比较方案'},
    {id:'room',start:0,end:8,kind:'ambient',src:'sound.wav',volume:0.1,loop:true},
    {id:'fx',start:1,end:2,kind:'effect',src:'sound.wav',volume:0.15},
    {id:'caption',chapter:'after',start:0,end:2,kind:'caption',text:'结论'}
  ],chapters:[{id:'before',duration:5,title:'验证'},{id:'after',duration:3,title:'结论'}]}));
  const html=resolve(d,'media.html');
  writeFileSync(html,webPage(compile(resolve(d,'main.wl'),{release:true,portable:true})));
  const browser=await launch({developer:false,flags:['--autoplay-policy=no-user-gesture-required']});t.after(()=>browser.close());
  const p=await browser.page(pathToFileURL(html).href);await p.ready();
  await p.ev('window.act=(action,key,at)=>{const {generation,branch,revision}=wl.io.state();return wl.io.command({generation,branch,revision,action,key,at,id:crypto.randomUUID(),source:"user",expires:Date.now()+15000})}');
  const act=(a,k,v)=>p.ev('act('+[a,k,v].map(i=>JSON.stringify(i??null)).join(',')+')');
  const sample=()=>p.ev('({media:wl.io.media(),time:wl.io.state().time})');
  await act('resume');await p.ev('new Promise(r=>setTimeout(r,520))');
  const live=await sample(),voice=live.media.tracks[0];
  assert.equal(voice.error,null);assert.ok(voice.time>0&&!voice.paused);assert.ok(Math.abs(voice.time-live.time)<0.12);
  await act('pause');await act('save','mark');const paused=await sample();
  await p.ev('new Promise(r=>setTimeout(r,200))');const same=await sample();
  assert.equal(paused.time,same.time);assert.ok(Math.abs(same.media.tracks[0].time-paused.time)<0.04);
  await act('jump','before',1.5);assert.ok((await sample()).media.tracks[2].active);
  await act('jump','after',0.3);assert.equal((await sample()).media.subtitle,'结论');
  await p.ev('wl.io.feedback({...wl.io.state(),id:"spoken",text:"现场补充",duration:2})');
  assert.match((await sample()).media.subtitle,/现场补充/);
  await act('restore','mark');const restored=await sample();
  assert.equal(restored.media.subtitle,'比较方案');assert.equal(restored.time,same.time);
  assert.ok(Math.abs(restored.media.tracks[0].time-same.time)<0.08);
  assert.equal(restored.media.events.filter(x=>x.id==='fx'&&x.event==='start').length,1);
  t.diagnostic(JSON.stringify({live,paused,restored}));assert.deepEqual(p.errors(),[]);
});
