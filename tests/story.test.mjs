import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {ROOT,diagnose,overlay,mem,src} from './util.mjs';
import {verifyStory,author,headless} from '../src/contracts.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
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
  const negative=verifyStory(file,{validate,readFile:overlay({[file]:s=>s.replace('if !stopped { elapsed+=dt }','elapsed+=dt')})});
  assert.equal(negative.ir,'proved');
  const f=negative.behaviour[0].failure;
  assert.equal(f.object,'outputs.elapsed');assert.equal(f.replay.at(-1).ticks,1);assert.equal(f.source.line,12);
  assert.notEqual(f.actual,f.expected);
  const correct=verifyStory(file,{validate});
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
test('review: invariant also checked at command boundaries, cue cannot target clocks',()=>{
 const cases=[{id:'single',invariant:{'totals.profit':'500'},steps:[{action:'set',changes:{rise:'20'}}]}];
 assert.equal(verifyStory(file,{cases}).behaviour[0].status,'failed');
 assert.match(JSON.stringify(diagnose('input x:f32=0.0\npresentation {controls:{x:{bind:"time"}},chapters:[{id:"one",title:"x",cues:[{id:"bad",at:1,set:{x:1}}]}]}')),/chapters\.0\.cues\.0\.set\.x.*Read only cue/);
});
test('review: compare baseline belongs to a branch; no mutable public vector alias',()=>{
 const {story}=headless(compile(file)),{send,api}=story;
 send('fork',{key:'A'});send('set',{changes:{rise:'20'}});send('save',{key:'keep'});
 send('fork',{key:'B'});send('switch',{key:'A'});
 assert.equal(api.state().compare.base.profit,'500');send('restore',{key:'keep'});
 assert.equal(api.state().compare.base.profit,'500');
 const p=headless(compile(mem,src('presentation {extension:true,controls:{v:{type:"vec2",value:[0,0],max:2}},chapters:[{id:"one",title:"x"}]}'))).story;
 const v=[1,2],reply=p.send('set',{changes:{v}});v[0]=10;p.api.state().values.v[0]=100;
 reply.values.v[0]=123;assert.deepEqual(p.api.result(reply.id).values.v,[1,2]);
 assert.deepEqual(p.api.state().values.v,[1,2]);p.send('grant',{key:'v'});p.send('claim',{source:'ai',key:'v'});p.send('rollback');
 assert.equal(p.api.state().owners.v,null);
});
test('review: never publish failed group totals, even if company aggregation succeeds',()=>{
 const path=resolve(ROOT,'examples/annual/ledger.json'),raw=JSON.parse(readFileSync(path));raw.formulas.growth.zero='error';
 const {story}=headless(compile(file,{readFile:overlay({[path]:JSON.stringify(raw)})}));
 story.send('filter',{value:{region:'东区'}});
 const before=story.api.state();
 assert.equal(story.send('update',{data:{patch:[{id:'EA',priorCost:'500'}]}}).status,'rejected');
 assert.deepEqual(story.api.state(),before);
});
test('review: immutable reset point, removal and replacement reconcile data selections',()=>{
 const {story:{send,api}}=headless(compile(file));
 send('set',{changes:{rise:'20'}});
 assert.equal(send('save',{key:'start'}).code,'RESERVED');
 assert.equal(send('reset').totals.profit,'500');
 const rows=JSON.parse(readFileSync(resolve(ROOT,'examples/annual/ledger.json'))).rows;
 send('select',{key:'EA'});
 assert.equal(send('update',{data:{rows:rows.filter(r=>r.id!=='EA')}}).status,'applied');
 assert.equal(api.state().selected,null);
});
test('failed live cue pauses only narration, preserves current data and can resume',()=>{
 const raw=JSON.parse(readFileSync(resolve(ROOT,'examples/annual/ledger.json')));
 raw.formulas.risk={expr:['ratio','revenue','profit'],scale:4,aggregate:'formula',zero:'error'};
 const spec={ledger:raw,autoplay:true,chapters:[{id:'opening',title:'Cue',duration:4,cues:[{id:'adjust',at:0.05,set:{rise:'20'}}]}]};
 const {story,step}=headless(compile(mem,src('presentation '+JSON.stringify(spec))));
 const {api,send}=story;
 assert.equal(send('update',{data:{patch:[{id:'EA',revenue:'360'}]}}).status,'applied');
 step(10);const s=api.state();
 assert.equal(s.issue.target,'adjust');assert.equal(s.issue.code,'ZERO');assert.equal(s.paused,true);
 assert.equal(s.values.rise,'0');assert.equal(s.totals.profit,'360');
 assert.equal(send('resume').status,'applied');step(12);
 assert.equal(api.state().issue,null);assert.ok(api.state().time>s.time);assert.equal(api.events().filter(e=>e.type==='rejected').length,1);
});
test('object mutation targets only actual writable properties',()=>{
 const {story:{send,api}}=headless(compile(file));
 const s=api.state();
 assert.equal(send('object',{key:'camera',changes:{opacity:1}}).code,'FIELD');
 assert.equal(send('object',{key:'distribution',changes:{text:'bad'}}).code,'FIELD');assert.deepEqual(api.state(),s);
});
test('state subscribers receive changes for commands and advancing tracks, then unsubscribe',async()=>{
 const {story:{api,send},step}=headless(compile(file));
 const changes=[],stop=api.subscribe(['values.rise','values.dolly'],event=>changes.push(event));
 const r=send('set',{changes:{rise:'13'}});
 send('resume');step(1);await Promise.resolve();
 assert.equal(changes.length,2);assert.equal(changes[0].id,r.id);assert.equal(changes[0].current['values.rise'],'13');
 assert.equal(changes[1].origin,'frame');assert.ok(changes[1].current['values.dolly']>0);
 stop();step(1);await Promise.resolve();assert.equal(changes.length,2);
});
test('final review: static track reservations cover duplicate tracks, chapter entries and cues',()=>{
 const t='{control:"x",keys:[[0,0],[1,1]]}';
 for(const [tracks,extra,expected] of [[t+','+t,'',/duplicate track/],[t,',set:{x:0.5}',/Track controls/],[t,',cues:[{id:"cue",at:0.1,set:{x:0.5}}]',/Track controls/]]){
   const src='input x:f32=0.0\npresentation {tracks:['+tracks+'],chapters:[{id:"one",title:"a"'+extra+'}]}';
   assert.match(JSON.stringify(diagnose(src)),expected);
 }
});
test('final review: filtered feed edits cannot leave invalid hidden regional aggregates',()=>{
 const path=resolve(ROOT,'examples/annual/ledger.json'),model=JSON.parse(readFileSync(path));
 model.formulas.growth.zero='error';
 const {story:{send,api}}=headless(compile(file,{readFile:overlay({[path]:JSON.stringify(model)})}));
 send('filter',{value:{region:'西区'}});
 const old=api.state();
 assert.equal(send('update',{data:{patch:[{id:'EA',priorCost:'500'}]}}).code,'ZERO');
 assert.deepEqual(api.state(),old);
 for(const key of ['half','regions'])assert.equal(send('jump',{key}).status,'applied');
 assert.equal(api.query({op:'groups',key:'region'}).length,2);
});
