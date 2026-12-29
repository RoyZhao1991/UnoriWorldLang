// Independent layout/identity probe. Inputs are explicitly authored test
// descriptors, not a parser or proposed end-user API. No emitted product.
import {strict as assert} from 'node:assert';
import {resolve} from 'node:path';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {T,arrayOf,same} from '../../../src/types.mjs';
import {work,verify} from './fixtures.mjs';
const line=source=>source+'\n';
const quote=x=>JSON.stringify(x);
function reject(where,why){throw Error(where+' '+why);}
function shape(name,el,entries){
  if(!entries.length)reject(name,'empty');
  const table=new Map(),labels=new Map(),labelled=entries[0][1]!==undefined;
  for(const [k,[id,label,init,ty]]of entries.entries()){
    const where=name+'['+k+']';
    if(!/^[A-Za-z_]\w*$/.test(id))reject(where,'bad id');
    if(table.has(id))reject(where,'same id as '+table.get(id).where);
    if((label!==undefined)!==labelled)reject(where,'mixed labels');
    if(labelled){
      if(!label.trim())reject(where,'blank label');
      if(labels.has(label))reject(where,'same label as '+labels.get(label));
      labels.set(label,where);
    }
    if(!same(el,ty)||ty===T.err)reject(where,'wrong element type');
    table.set(id,{id,label,init,where,index:k});
  }
  const records=[...table.values()];
  const type=arrayOf(el,records.length);
  function at(id){return table.get(id)??reject(name,'unknown id '+id);}
  const project=fn=>records.map(fn);
  return {name,type,records,at,project,
    ids:project(r=>r.id),labels:project(r=>r.label),
    state:'state '+name+':'+type.name+'=['+project(r=>r.init).join(',')+']',
    constant:'const '+name+':['+el.name+']=['+project(r=>(labelled?quote(r.label)+':':'')+r.init).join(',')+']',
    ref:id=>name+'['+at(id).index+']',
    views:(addr,prefix)=>project(r=>[prefix+r.id,{addr:addr+r.index*el.words*4,words:el.words,type:el.name}]),
  };
}
function load(text){
  const entry=resolve('main.wl');
  const c=compile(entry,{readFile:path=>path===entry?text:defaultRead(path)});
  return instantiate(c);
}
const view='\non view(a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0)}}\n';
function layoutOf(v,group,mode){
  const states={},ports=[],key='main.'+group.name,prefix='main.';
  const oldPorts=new Map((v.meta.ports??[]).map(p=>[p.key,p]));
  assert(Object.hasOwn(v.meta.state,key));
  for(const [name,slot] of Object.entries(v.meta.state)){
    if(name!==key){
      states[name]=slot;
      if(oldPorts.has(name))ports.push(oldPorts.get(name));
      continue;
    }
    assert.equal(slot.words,group.type.words);
    assert.equal(slot.type,group.type.name);
    for(const [id,value]of group.views(slot.addr,prefix)){
      if(Object.hasOwn(states,id)||Object.hasOwn(v.meta.state,id))reject(id,'export name collision');
      states[id]=value;
      if(mode)ports.push({name:id.slice(prefix.length),key:id,mode});
    }
  }
  return {states,ports};
}
function paired(old,next,group,mode,steps,input,verifyStep){
  const a=load(old+view),b=load(next+view);
  const flattened=layoutOf(b,group,mode);
  assert.deepEqual(a.meta.state,flattened.states);
  assert.deepEqual(Object.keys(a.meta.state),Object.keys(flattened.states));
  assert.deepEqual(a.meta.ports??[],flattened.ports);
  assert.deepEqual(a.meta.stateRange,b.meta.stateRange);
  const [lo,hi]=a.meta.stateRange;
  const eq=()=>assert.deepEqual(a.i32.subarray(lo/4,hi/4),b.i32.subarray(lo/4,hi/4));
  a.init();b.init();eq();
  const snapshot=a.i32.slice(lo/4,hi/4);
  for(let i=0;i<steps;i++){
    input(a,i);input(b,i);
    a.tick();b.tick();eq();
    verifyStep(a,i);
  }
  assert.notDeepEqual(snapshot,a.i32.subarray(lo/4,hi/4));
  a.init();b.init();eq();
  assert.deepEqual(snapshot,a.i32.subarray(lo/4,hi/4));
  return {steps,initAndReset:2,words:group.type.words,slots:group.type.n,equalByteRanges:true,flatMetadata:true};
}
const hit=(v,key)=>{v.key(key,1);v.key(key,0);};
const gain=shape('gains',T.i32,[['bass','低频','0',T.i32],['voice','中频','0',T.i32],['treble','高频','0',T.i32]]);
const original=work('signal-gain');
const start=original.split('presentation {')[0];
const projected=start.replace(/output bass:i32=0[\s\S]*?output treble:i32=0/,gain.state)
  .replace(/  bass=trim[\s\S]*?  treble=trim[^\n]*/,'  for i in 0..len(gains){gains[i]=trim+if band==i {gain} else {0}}')
  .replace(/@choices\([^)]*\)/,'@choices('+gain.labels.map(quote).join(',')+')');
const fields=gain.project(r=>({key:r.id,label:r.label,path:'outputs.'+r.id}));
const oldFields=[...original.matchAll(/\{key:"(\w+)",label:"([^"]+)",path:"([^"]+)"\}/g)].map(m=>({key:m[1],label:m[2],path:m[3]}));
assert.deepEqual(fields,oldFields);
const selected=new Set();
const signal=paired(start,projected,gain,'output',210,(v,i)=>{
  v.i32[v.meta.state['main.trim'].addr/4]=(i%7)-3;
  if(i%2===0)hit(v,'ArrowRight');
  if(i%3===0)hit(v,'ArrowUp');
  if(i%5===0)hit(v,'ArrowDown');
  if(i%17===0)hit(v,'Digit0');
},(v,i)=>{
  const current=v.state('main.band'),adjustment=v.state('main.gain');
  selected.add(current);
  for(const item of gain.records){
    assert.equal(v.state('main.'+item.id),(i%7)-3+(current===item.index?adjustment:0));
  }
});
assert.deepEqual(selected,new Set([0,1,2]));
const file=work('thermal-history');
const lag=shape('lags',T.vec2,Array.from({length:8},(_,i)=>['lag'+(i+1),'−'+(i+1)+' s','BASE',T.vec2]));
const trace=lag.project(r=>({key:'ago'+(r.index+1),label:r.label,
  hot:'{outputs.'+r.id+'.0}',cold:'{outputs.'+r.id+'.1}'})).reverse();
const prior=[...file.matchAll(/\{key:"(ago\d+)",label:"([^"]+)",hot:"([^"]+)",cold:"([^"]+)"\}/g)]
  .map(m=>({key:m[1],label:m[2],hot:m[3],cold:m[4]}));
assert.deepEqual(trace,prior);
const history='program "storage" { tick_rate:60hz }\noutput hot=24.0\noutput cold=24.0\n'+
 file.slice(file.indexOf('const ROOM:'),file.indexOf('state heaterCarry:'))+
 file.slice(file.indexOf('output lag1:'),file.indexOf('presentation {'))+
 file.slice(file.indexOf('fn ago('),file.indexOf('fn stepHeat('))+
 'on tick(dt){hot+=0.5;cold-=0.125;record()}\n';
const grouped=history.replace(/output lag1:vec2=BASE[\s\S]*?output lag8:vec2=BASE/,lag.state)
 .replace(/  lag1=ago\(1\)[\s\S]*?  lag8=ago\(8\)/,'  for i in 0..len(lags){lags[i]=ago(i+1)}');
// Closed form for the two input ramps, independent of the ring implementation.
const thermal=paired(history,grouped,lag,'output',1024,()=>{},(v,i)=>{
  for(const item of lag.records){
    const t=Math.max(0,i+1-60*(item.index+1));
    assert.deepEqual(v.state('main.'+item.id),[24+0.5*t,24-0.125*t]);
  }
});
const shutters=shape('lit',T.bool,['dial','inner','outer'].map(n=>[n,undefined,'true',T.bool]));
const keyOrder=['dial','outer','inner'];
function toggles(keys,declare,ref){
  return 'program "toggles" {tick_rate:60hz}\n'+declare+'\n'+keys.map((k,i)=>{
    const a=ref(k);return line('on key "Digit'+(i+1)+'" down {'+a+'=!'+a+'}');
  }).join('')+'on key "KeyR" down {'+keys.map(k=>ref(k)+'=true').join(';')+'}\n';
}
const expected={dial:1,inner:1,outer:1};
const switches=paired(toggles(keyOrder,shutters.ids.map(k=>'state '+k+'=true').join('\n'),k=>k),
  toggles(keyOrder,shutters.state,shutters.ref),shutters,null,48,(v,i)=>hit(v,i%7===0?'KeyR':'Digit'+(i%3+1)),(v,i)=>{
    if(i%7===0)for(const id of keyOrder)expected[id]=1;
    else expected[keyOrder[i%3]]^=1;
    for(const id of keyOrder)assert.equal(v.state('main.'+id),expected[id]);
  });
const material=[['iron','铁','7874.0',T.f32],['glass','玻璃','2460.0',T.f32],['water','水','998.0',T.f32]];
const variants=[material,[material[1],material[2],material[0]],material.map(([k,l,v,t])=>[k,'sample '+k,v,t])];
for(const rows of variants){
  const s=shape('density',T.f32,rows);
  const v=load('program "materials" {tick_rate:60hz}\n'+s.constant+
    '\noutput chosen=0.0\non tick(dt){chosen='+s.ref('water')+'}\n'+view);
  v.init();v.tick();assert.equal(v.state('main.chosen'),998);
}
for(const [entries,msg] of [
  [[],/empty/],[[material[0],material[0]],/same id/],
  [[material[0],['c','铁','2.0',T.f32]],/same label/],
  [[material[0],['c',undefined,'2.0',T.f32]],/mixed/],
  [[material[0],['c','第二','2',T.i32]],/wrong element/],
  [[['a-b','A','1.0',T.f32]],/bad id/]
])assert.throws(()=>shape('v',T.f32,entries),msg);
assert.throws(()=>gain.at('absent'),/unknown/);
const testState={'main.gains':{words:3,type:gain.type.name,addr:0},'main.bass':{words:1,type:'i32',addr:12}};
assert.throws(()=>layoutOf({meta:{state:testState}},gain,'output'),/export name collision/);
// Same keys do not promise that an old ordinal still picks the same item.
const waterIndices=variants.map(xs=>shape('density',T.f32,xs).at('water').index);
assert.deepEqual(waterIndices,[2,1,2]);
assert.notEqual(variants[1][2][0],'water');
const report={signal,thermal,switches,materialPermutations:variants.length,waterIndices,
  fieldRows:fields.length,historyRows:trace.length,rejected:8};
verify('layout',report);
