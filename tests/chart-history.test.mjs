import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {compile} from '../src/compile.mjs';
import {headless} from '../src/contracts.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {ROOT,diagnose,mem,src} from './util.mjs';

const file=join(ROOT,'tests/chart-history.wl'),source=readFileSync(file,'utf8');
const read=(n,out,k)=>n.rows.map(r=>out[r[k].slice(9,-1)]);

test('rolling successful samples share rings and preserve scalar types, vector channels and event-only records',()=>{
  const c=compile(file,{portable:true,verify:validate});
  assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();
  const {api}=ports(p);
  const [long,short,event]=c.meta.presentation.chapters[0].nodes;
  assert.deepEqual(long.rows.map(r=>r.label),['−1000 ms','−750 ms','−500 ms','−250 ms','现在']);
  assert.equal(short.rows.at(-1).label,'当前');
  assert.equal(short.rows.at(-1).thermometer,long.rows.at(-1).temp);
  assert.deepEqual(read(long,api.read(),'probe'),[2,2,2,2,2]);
  const accepted=[{count:0,temp:24,probe:2}];
  let temp=24;
  for(let i=0;i<168;i++){
    const paused=i%11===0,reject=i%7===0;
    api.write({paused,reject});
    p.tick();
    if(!paused){
      temp+=0.25;
      if(!reject)accepted.push({count:accepted.length,temp,probe:2*temp});
    }
    const out=api.read(),series=(key,stride,n)=>Array.from({length:n},(_,j)=>
      accepted[Math.max(0,accepted.length-1-(n-1-j)*stride)][key]);
    for(const key of ['count','temp','probe'])assert.deepEqual(read(long,out,key),series(key,10,5));
    assert.deepEqual(read(short,out,'thermometer'),series('temp',2,3));
    const hash=p.hash();
    p.view(0,1280,720);p.view(0.3,360,640);
    assert.equal(p.hash(),hash);
  }
  assert.deepEqual(read(event,api.read(),'count'),[0,0]);
  api.write({paused:true});
  p.key('KeyR',1);p.key('KeyR',0);p.tick();
  assert.deepEqual(read(event,api.read(),'count'),[0,accepted.length-1]);
});

test('selected slot, inputs and state restore across aspect changes, pause and multi-step batches',()=>{
  const {story,step}=headless(compile(file));
  const {send,api}=story;
  step(73);
  assert.equal(send('select',{key:'ago1',changes:{chosen:63}}).status,'applied');
  const before=api.state();
  assert.equal(before.values.chosen,63);
  send('save',{key:'at73'});
  step(114);
  const after=api.state();
  assert.equal(after.outputs.count,187);
  send('restore',{key:'at73'});
  story.setAspect(0.6);
  assert.equal(api.state().selected,'ago1');
  assert.deepEqual(api.state().outputs,before.outputs);
  send('set',{changes:{paused:true}});step(5);
  assert.deepEqual(api.state().outputs,before.outputs);
  send('set',{changes:{paused:false}});step(114);
  assert.deepEqual(api.state().outputs,after.outputs);
});

test('multiple accepted calls per tick, exact seconds and large i32 values',()=>{
  const c=compile(mem,src(`
    const rate:f32=60hz
    program "Count"{tick_rate:rate}
    output n:i32=16777216
    on tick(dt){n+=1;push();n+=1;push()}
    presentation{chapters:[{id:"d",title:"count",nodes:[
      {id:"x",kind:"chart",type:"line",history:{record:"push",every:1s,count:3},series:["n"]}]}]}
  `));
  const {step,story}=headless(c);
  step(71);
  const [chart]=story.chapter.nodes;
  assert.deepEqual(chart.rows.map(r=>[r.key,r.label]),[['ago2','−2 s'],['ago1','−1 s'],['now','现在']]);
  assert.deepEqual(read(chart,story.api.state().outputs,'n'),[16777238,16777298,16777358]);
});

test('diagnose invalid bindings, units, lengths, calls and conflicting data sources',()=>{
  for(const [from,to,why] of [
    ['250ms','20ms',/whole number/],['250ms','1m',/positive step/],['count:5','count:1',/integer/],
    ['count:5','count:12345678',/visible values/],['outputs.sensor.1','outputs.sensor.3',/nonnumeric/],
    ['outputs.sensor.1','outputs.reject',/nonnumeric/],['output temp:f32=24.0','output temp:f32=24.0',null],
    ['"count","temp"','"temp","temp"',/unique series/],['  sample()','',/no reachable/],
    ['  sample()','  sample(1)',/argument/],['every:250ms','every:1s,typo:1',/unknown history field/],
    ['type:"line"','type:"line",rows:[]',/own rows/],['record:"sample"','record:"temp"',/conflicts/],
    ['on tick(_dt)','on view(_dt)',/cannot call/]
  ]){
    const errors=diagnose(source.replace(from,to));
    if(!why)assert.deepEqual(errors,[]);
    else assert.match(errors.map(e=>e.message).join(' '),why);
  }
});
