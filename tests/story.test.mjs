import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {ROOT,diagnose,overlay,mem,src} from './util.mjs';
import {verifyStory,author,headless} from '../src/contracts.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
const file=resolve(ROOT,'examples/annual/main.wl');
test('F02 reject ill-typed authoring before packaging',()=>{
  for(const [chapter,regex] of [
    ['duration:3m',/time needs/],['duration:-1',/duration/],['next:"other"',/Unknown next/],
    ['title:"twice"',/duplicate/],['nodes:[{id:"card",kind:"control",control:"bad"}]',/unknown control/],
    ['nodes:[{id:"card",kind:"chart",type:"old"}]',/invalid chart/],['set:{xx:1}',/not writable/]]){
      const result=diagnose('presentation {chapters:[{id:"x",title:"标题",'+chapter+'}]}');
      assert.match(JSON.stringify(result),regex);
  }
  assert.equal(diagnose('input x:f32=1.0\npresentation {controls:{x:{bind:"time"}},chapters:[{id:"t",title:"一",duration:200ms}]}').length,0);
});
test('F02 unchanged check catches the first violating step even with valid optimized IR',()=>{
  const negative=verifyStory(file,{readFile:overlay({[file]:s=>s.replace('if !stopped { elapsed+=dt }','elapsed+=dt')})});
  assert.equal(negative.ir,'proved');
  const f=negative.behaviour[0].failure;
  assert.equal(f.object,'outputs.elapsed');assert.equal(f.replay.at(-1).ticks,1);assert.equal(f.source.line,12);
  assert.notEqual(f.actual,f.expected);
  const correct=verifyStory(file);
  assert.equal(correct.ok,true);assert.equal(correct.visual,'unverified');
  const a=author(file),e=a.edit('budget','title','特别预算');
  assert.equal(e.text.replace('"特别预算"',e.before),readFileSync(file,'utf8'));
  assert.ok(a.refs('rise').length>=3);
});
test('F01/B5 restored and uninterrupted event streams, inputs, simulation and state agree',()=>{
  const {story,step}=headless(compile(file));
  const {api,send}=story;
  send('jump',{key:'half',at:14});send('resume');step(8);
  send('select',{key:'EA'});send('save',{key:'S1'});
  const fingerprint=()=>{
    step(72);
    const {values,outputs,step:at,selected,focus,chapter,tracks,totals,time}=api.state();
    return {values,outputs,at,selected,focus,chapter,tracks,totals,time,events:api.events()};
  };
  const baseline=fingerprint();assert.equal(baseline.chapter,'startYear');
  for(let i=0;i<5;i++){
    send('restore',{key:'S1'});send('pause');step(25);
    send('fork',{key:'variant'});send('set',{changes:{rise:'11.3404'}});step(90);
    send('restore',{key:'S1'});assert.equal(api.state().selected,'EA');assert.equal(api.state().focus,'adjust');
    assert.deepEqual(fingerprint(),baseline);
  }
});
test('F01 atomic local + WASM + ledger writes, wrong dimensions, revoked grants and expiry',()=>{
  const {story}=headless(compile(file)),{api,send}=story;
  const status=api.state();
  assert.equal(send('set',{changes:{rise:'7'},units:{rise:'kg'}}).code,'UNIT');
  assert.equal(send('set',{changes:{rise:'7',dolly:5}}).code,'CONFLICT');
  assert.equal(send('set',{changes:{rise:'7',settled:0}}).status,'rejected');
  assert.equal(send('set',{changes:{rise:'7'},expires:0}).code,'EXPIRED');
  assert.deepEqual(api.state(),status);
  send('grant',{key:'rise'});send('claim',{source:'ai',key:'rise'});
  send('revoke',{key:'rise'});
  assert.equal(api.state().owners.rise,null);assert.equal(send('set',{source:'ai',changes:{rise:'7'}}).code,'DENIED');
  send('cancel',{key:'delayed'});assert.equal(send('set',{id:'delayed',changes:{rise:'7'}}).status,'cancelled');
});
test('F02 feature selection in portable output, embedded input never becomes script',()=>{
  const page=webPage(compile(mem,{...src('presentation {chapters:[{id:"a",title:"</script>"}]}'),portable:true,release:true}));
  for(const fn of ['function createChart','function createLedger','function createRenderer','get prog()'])assert.ok(!page.includes(fn));
  assert.equal(page.match(/<\/script>/g).length,2);
});
