import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {dirname,join,resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {editSession} from '../src/edit-session.mjs';
import {ROOT,mem,overlay,VIEW} from './util.mjs';

function fixture(src,extra={}){
  const files={'main.wl':src,...extra};
  const check=editSession(mem,{readFile:overlay(files),semantic:true});
  const query=context=>check({context}).context;
  return {check,query,files};
}
function assertSites(c,files){
  assert.equal(c.ok,true,JSON.stringify(c));
  for(const {at:[file,line,col],text,repeated,role}of c.sites){
    assert.equal(typeof text,'string');
    const raw=role==='library signature'?readFileSync(resolve(dirname(mem),file),'utf8'):files[file];
    const prior=raw.split('\n').slice(0,line-1);
    const offset=prior.reduce((n,row)=>n+row.length+1,col-1);
    assert.equal(raw.slice(offset,offset+text.length),text);
    if(!repeated)assert.equal(raw.indexOf(text),raw.lastIndexOf(text));
  }
}

test('read-only context preserves session edits and checks actual callees and defaults',()=>{
  const {check,query,files}=fixture(`use a from "tools.wl"
state scaled=0
on tick(dt){scaled=a.scale(scaled)}
`+VIEW,{'tools.wl':`pub fn scale(x:i32,factor:i32=3)->i32{return x*factor}`});
  const old=check({});
  assert.deepEqual(old.json(),[]);assert.ok(!('context'in old));
  const c=query('a.scale');assertSites(c,files);
  const call=c.sites.find(v=>v.role==='call');
  assert.equal(call.text,'scaled=a.scale(scaled)');
  assert.equal(c.focus[0].public,true);
  const edit={file:'tools.wl',replace:[['factor:i32=3','factor:i32=4']]};
  assert.throws(()=>check({...edit,context:'a.scale'}),/read-only/);
  assert.deepEqual(query('a.scale'),c);
  assert.deepEqual(check(edit).json(),[]);
  const e=query('a.scale');
  assert.match(e.sites[0].text,/factor:i32=4/);
  assert.equal(e.sites.find(v=>v.role==='call').text,call.text);
  e.sites[0].text='bad';e.focus[0].name='bad';
  assert.equal(query('a.scale').focus[0].name,'tools.scale');
  assert.deepEqual(check({file:'tools.wl',text:null}).json(),[]);
  assert.deepEqual(query('a.scale'),c);
});

test('configured instances share physical source but keep call sites and distinct aliases',()=>{
  const {query,files}=fixture(`use cold from "line.wl" with {gain:2}
use warm from "line.wl" with {gain:7}
state result=1
on tick(dt){
  let a=cold.scale(result)
  result=warm.scale(a)
}`+VIEW,{'line.wl':`@option pub const gain:i32=1
pub fn scale(x:i32)->i32{return x*gain}`});
  const f=query('cold.scale');assertSites(f,files);
  assert.match(f.risks.join(' '),/shared/);
  const calls=f.sites.filter(s=>s.role==='call');
  assert.equal(calls.length,1);assert.match(calls[0].text,/cold\.scale/);
  assert.equal(query({at:['line.wl',2,8]}).reason,'ambiguous');
  assert.equal(query('scale').reason,'ambiguous');
  const rate=query('warm.gain');
  assert.ok(rate.sites.some(s=>s.role==='import'&&s.text.includes('gain:7')));
  assert.equal(query({at:['missing.wl',1,1]}).reason,'unbound position');
});

test('a source column resolves Unicode and same-spelled locals without borrowing sibling scopes',()=>{
  const {query,files}=fixture(`fn left(x:i32)->i32{let size=x+1;return size}
fn right(x:i32)->i32{let size=x*2;return size}
state value=0
on tick(dt){print("温度🌊 {value}"); value=left(right(value))}`+VIEW);
  const q=query('size');
  assert.equal(q.reason,'ambiguous');
  assert.deepEqual(q.sites.map(s=>s.name).sort(),['main.left.size','main.right.size']);
  const c=query('left.size');assertSites(c,files);
  assert.equal(c.focus[0].type,'i32');
  assert.ok(!c.sites.some(s=>s.text.includes('x*2')));
  const col=files['main.wl'].split('\n')[3].indexOf('{value}')+2;
  assert.equal(query({at:['main.wl',4,col]}).focus[0].name,'main.value');
  assert.equal(query('missing').reason,'unknown binding');
});

test('stage and enclosing guards are taken from the bindings of the selected occurrence',()=>{
  const {query,files}=fixture(`uniform brightness=1.0
fn tint(v:f32)->vec3{
  let amount=v*brightness
  return vec3(amount)
}
sky(d){return tint(d.y)}
state x=0
on key "KeyC" down {restore x}
on tick(dt){if x<4{x+=1}}`+VIEW);
  const c=query('tint.amount');assertSites(c,files);
  assert.match(c.risks.join(' '),/GPU/);
  const state=query('main.x');assertSites(state,files);
  assert.ok(state.sites.some(s=>s.role==='restore'));
  assert.ok(state.sites.some(s=>s.role==='update'));
  assert.ok(state.sites.some(s=>s.role==='if'&&s.text==='if x<4'));
  assert.match(state.risks.join(' '),/KeyC/);
});

test('label projection follows the original table even when both tables intern identical text',()=>{
  const {query,files}=fixture(`const a:[i32]=["开":3,"关":4]
const b:[i32]=["开":5,"关":6]
@choices(a.labels) @keys("KeyX") state choice=0
on tick(dt){
  print("{a.labels[choice]}")
  print("{b.labels[choice]}")
}`+VIEW);
  const c=query('main.a');assertSites(c,files);
  assert.ok(c.sites.some(s=>s.text.includes('@choices(a.labels)')));
  assert.deepEqual(c.sites.filter(s=>s.role==='label').map(s=>s.at[1]),[5]);
  assert.deepEqual(query('main.b').sites.filter(s=>s.role==='label').map(s=>s.at[1]),[6]);
  assert.equal(query({at:['main.wl',5,20]}).focus[0].name,'main.choice');
});

test('layout_fit is a view measurement only when the resolved call is the intrinsic',()=>{
  const {query,files}=fixture(`presentation {chapters:[{id:"start",title:"页",nodes:[{id:"item",kind:"text",text:"标题"}]}]}
on view(a){let room=layout_fit(2.0);rect(room.xy,room.zw,vec4(1.0),1.0)}`);
  const c=query('room');assertSites(c,files);
  assert.match(c.risks.join(' '),/layout_fit/);
  assert.ok(query('presentation.item').ok);
  const other=fixture('fn layout_fit(x:i32)->i32{return x+1}\nstate i=0\non tick(dt){i=layout_fit(i)}'+VIEW);
  const regular=other.query('main.i');
  assert.equal(regular.ok,true);
  assert.doesNotMatch(regular.risks.join(' '),/measured presentation space/);
});

test('invalid edits show current diagnostics and notes, never a stale successful binding',()=>{
  const src=`@keys("KeyA") state a=false
@keys("KeyB") state b=false`+VIEW;
  const {check,query}=fixture(src);
  const valid=query('main.b');assert.equal(valid.ok,true);
  const invalid=check({replace:[['KeyB','KeyA']]});
  assert.ok(invalid.errors.length);
  const first=query('main.b');
  assert.equal(first.code,'E0482');
  assert.equal(first.ok,false);
  assert.ok(!first.focus);
  assert.deepEqual(first.sites.map(s=>s.at[1]).sort(),[1,2]);
  assert.deepEqual(query({diagnostic:first.diagnostic}),first);
  assert.deepEqual(check({text:null}).json(),[]);
  assert.deepEqual(query('main.b'),valid);
});

test('paging keeps whole spans, exposes repeated anchors and bounds the serialized answer',()=>{
  const code='state item=0\non tick(dt){\n'+'item+=1\n'.repeat(20)+'}'+VIEW;
  const {query}=fixture(code);
  let offset=0,total,found=0;
  do{
    const c=query({symbol:'main.item',limit:550,offset});
    assert.equal(c.ok,true,JSON.stringify(c));
    assert.ok(JSON.stringify(c).length<=550);
    total=c.total;found+=c.sites.length;
    for(const s of c.sites.filter(s=>s.role==='update'))assert.equal(s.repeated,true);
    if(c.next!==undefined)assert.ok(c.next>offset);
    offset=c.next;
  }while(offset!==undefined);
  assert.equal(found,total);assert.equal(total,21);
  const big=fixture('const cells:[i32]=['+'1,'.repeat(350)+']'+VIEW);
  const limited=big.query({symbol:'cells',limit:512});
  assert.ok(limited.sites[0].required>512);
  assert.ok(!('text'in limited.sites[0]));
  assert.equal(big.query({symbol:'cells',limit:10}).reason,'context limit');
});

test('one-shot JSON matches the existing line session without mutating its normal response',()=>{
  const file=join(ROOT,'examples/gauge/main.wl'),cli=join(ROOT,'wl.mjs');
  const invoke=(args,input)=>spawnSync(process.execPath,[cli,'check',file,...args],{input,encoding:'utf8'});
  const once=invoke(['--context','dial.height']);
  assert.equal(once.status,0,once.stderr+once.stdout);
  const two=invoke(['--session'],'{}\n{"context":"dial.height"}\n{}\n');
  assert.equal(two.status,0,two.stderr);
  const [before,c,after]=two.stdout.trim().split('\n').map(JSON.parse);
  assert.deepEqual(JSON.parse(once.stdout),c);
  assert.ok(before.ok&&after.ok&&c.ok);
  assert.deepEqual(before.diagnostics,after.diagnostics);
  assert.ok(before.lexed.length&&after.reused.length);
  assert.ok(!('lexed'in c));
});

test('malformed queries cannot change the session or reach files outside the loaded graph',()=>{
  const {check,query}=fixture('state x=1'+VIEW);
  for(const bad of [null,[],{symbol:'x',extra:1},{at:['x',0,1]},{symbol:'x',at:['x',1,1]},
      {symbol:[]},{symbol:'x',limit:0},{symbol:'x',offset:-1},{diagnostic:-2}])
    assert.throws(()=>query(bad),/context expects/);
  assert.throws(()=>check({text:'',context:'x'}),/read-only/);
  assert.equal(query({at:['other/not-loaded.wl',1,1]}).reason,'unbound position');
  assert.equal(query('x').ok,true);
});

test('groups stay balanced in exact anchors and failed checks retain the offending token position',()=>{
  const {check,query}=fixture('state a=0\non tick(dt){let b=(a+1);a=(b*2)}'+VIEW);
  const c=query('main.a');
  assert.ok(c.sites.some(x=>x.text==='let b=(a+1)'));
  assert.ok(c.sites.some(x=>x.text==='a=(b*2)'));
  check({replace:[['a=(b*2)','a=1.5']]});
  const invalid=query('main.a');
  assert.equal(invalid.code,'E0203');
  assert.equal(invalid.sites[0].at[1],2);
  assert.equal(invalid.sites[0].text,'1.5');
});

test('an imported control projection binds forward and reverses to the actual port',()=>{
  const {query,files}=fixture(`use data from "data.wl"
input mode=1 with {choices:data.entries.indices}
`+VIEW,{'data.wl':'pub const entries:[i32]=["开":4,"关":8]'});
  const port=query('mode'),table=query('data.entries');
  assertSites(port,files);assertSites(table,files);
  assert.ok(port.sites.some(s=>s.text.startsWith('pub const entries')));
  assert.ok(table.sites.some(s=>s.text.startsWith('input mode')));
  assert.ok(!table.sites.some(s=>s.text.includes('0,1')));
  assert.equal(query({at:['main.wl',2,35]}).focus[0].name,'data.entries');
});

test('indirect layout measurement through a public helper preserves its module boundary',()=>{
  const {query,files}=fixture(`use frame from "frame.wl"
presentation {chapters:[{id:"experiment",title:"页",nodes:[{id:"left",kind:"text",text:"说明"}]}]}
uniform same=vec4(0.0)
on view(a){same=frame.chart()}`,{'frame.wl':'pub fn chart()->vec4{return layout_fit(8.0/4.0)}'});
  const c=query('same');assertSites(c,files);
  assert.match(c.risks.join(' '),/layout_fit/);
  const measurement=c.sites.find(s=>s.role==='measurement');
  assert.equal(measurement.text,'return layout_fit(8.0/4.0)');
  assert.equal(measurement.at[0],'frame.wl');
});

test('type options remain distinct from other aliases with the same resolved type',()=>{
  const {query,files}=fixture(`use numbers from "helpers.wl" with {Item:i32}
state v:numbers.Item=1
on tick(t){v=numbers.keep(v)}`+VIEW,{'helpers.wl':`@option pub type Item=f32
type Local=i32
pub fn keep(x:Item)->Item{return x}
fn unused(x:Local)->Local{return x}`});
  const c=query('numbers.Item');assertSites(c,files);
  assert.ok(c.sites.some(v=>v.role==='annotation'&&v.text.startsWith('pub fn keep')));
  assert.ok(c.sites.some(v=>v.role==='annotation'&&v.text.startsWith('state v')));
  assert.ok(c.sites.some(v=>v.role==='import'&&v.text.includes('Item:i32')));
  assert.ok(!c.sites.some(v=>v.text.includes('unused')));
});

test('an event query includes senders and subscriber signatures',()=>{
  const {query,files}=fixture(`event amount(x:i32)
state count=0
on tick(t){emit amount(2)}
on amount(x){count+=x}`+VIEW);
  const c=query('amount');assertSites(c,files);
  assert.ok(c.sites.some(v=>v.role==='handler'&&v.text.startsWith('on amount(')));
  assert.ok(c.sites.some(v=>v.role==='emit'&&v.text.startsWith('emit amount(')));
});

test('shared resets and keyboard guards show the other bindings without inventing a hint',()=>{
  const {query,files}=fixture(`@keys("KeyL") @reset("Digit0") state lit=false
@keys("KeyP") @reset("Digit0") state paused=false
state n=0
on tick(t){
  if key("KeyX"){n+=1}
  print("{lit.keys} {lit.reset} 作者备注")
}`+VIEW);
  const a=query('lit'),b=query('n');
  assertSites(a,files);assertSites(b,files);
  assert.ok(a.sites.some(s=>s.role==='shared reset'&&s.text.includes('paused')));
  assert.ok(a.sites.some(s=>s.role==='derived key'&&s.text.includes('KeyL')));
  assert.ok(a.sites.some(s=>s.role==='hint'&&s.text.includes('lit.keys')));
  assert.match(b.risks.join(' '),/KeyP/);
  assert.ok(b.sites.some(s=>s.role==='if'&&s.text.includes('key("KeyX")')));
});

test('resizing a page cannot reorder the sites behind an oversized declaration',()=>{
  const {query}=fixture('fn heavy(v:i32)->i32{var total=v;\n'+'total+=v\n'.repeat(150)+
    'return total}\nstate a=1\non tick(dt){a=heavy(a)}'+VIEW);
  const short=query({symbol:'heavy',limit:465});
  const full=query({symbol:'heavy',limit:8192});
  assert.ok(short.ok);
  assert.equal(short.sites[0].signature,'fn heavy(v:i32)->i32');
  assert.ok(short.sites[0].required>465);
  assert.equal(short.total,full.total);
  const again=query({symbol:'heavy',limit:short.sites[0].required});
  assert.deepEqual(again.sites[0],full.sites[0]);
  const tail=query({symbol:'heavy',offset:1,limit:4096});
  assert.deepEqual(tail.sites,full.sites.slice(1));
});

test('distinguish enclosing nodes, exact declarations, references and unrelated diagnostics',()=>{
  const {check,query}=fixture('state n=32\non tick(dt){let v=n+4;n=v}'+VIEW);
  const at=(line,col)=>query({at:['main.wl',line,col]});
  assert.equal(at(1,7).match,'definition');
  assert.equal(at(1,9).match,'enclosing');
  assert.equal(at(2,19).match,'reference');
  assert.equal(at(2,19).focus[0].name,'main.n');
  assert.equal(at(2,21).match,'enclosing');
  assert.equal(at(2,21).focus[0].name,'main.on tick.v');
  check({replace:[['n=v','n=false']]});
  assert.equal(at(1,7).match,'first error');
  assert.equal(at(1,7).errors,1);
});

test('repeated source sites never expand to neighboring comments',()=>{
  const {query}=fixture('state n=0\non tick(dt){\nn+=1 // adjacent-a\nn+=1 // adjacent-b\n}'+VIEW);
  const c=query('main.n');
  const updates=c.sites.filter(s=>s.role==='update');
  assert.equal(updates.length,2);
  for(const s of updates){
    assert.equal(s.text,'n+=1');
    assert.equal(s.repeated,true);
  }
});

test('module option forwarding follows the source option in the owning instance',()=>{
  const {query,files}=fixture('use layer from "layer.wl" with {Factor:i32,Samples:9}\n'+VIEW,{
    'layer.wl':'@option pub type Factor=f32\n@option pub const Samples:i32=2\nuse leaf from "leaf.wl" with {Element:Factor,Count:Samples}',
    'leaf.wl':'@option pub type Element=f32\n@option pub const Count:i32=4'
  });
  for(const key of ['Factor','Samples']){
    const c=query('layer.'+key);assertSites(c,files);
    assert.equal(c.sites.filter(s=>s.role==='forward').length,1);
    const col=files['layer.wl'].split('\n')[2].indexOf(key)+1;
    const at=query({at:['layer.wl',3,col]});
    assert.equal(at.match,'reference');
    assert.equal(at.focus[0].name,c.focus[0].name);
  }
});

test('position queries only use the already loaded sources and ignore unrelated files',()=>{
  const files={'main.wl':'use ops from "code.wl"\nstate value=0\non tick(dt){value=ops.add(value)}'+VIEW,
    'code.wl':'pub fn add(x:i32)->i32{return x+1}'};
  const reads=[],source=overlay(files);
  const session=editSession(mem,{semantic:true,readFile:path=>{
    reads.push(path);return source(path);
  }});
  session({});
  const normal=reads.splice(0);
  const at=path=>session({context:{at:[path,1,8]}}).context;
  const rel=at('code.wl');
  assert.deepEqual(reads.splice(0),normal);
  assert.equal(rel.match,'definition');
  assert.deepEqual(at(resolve(dirname(mem),'code.wl')),rel);
  assert.deepEqual(reads.splice(0),normal);
  const missing=at('../other/vacant.wl');
  assert.equal(missing.reason,'unbound position');
  assert.doesNotMatch(JSON.stringify(missing),/vacant/);
  assert.deepEqual(reads.splice(0),normal);
});

test('a local can be disambiguated by position even inside two branches of the same handler',()=>{
  const {query}=fixture('state n=0\non tick(dt){\nif n>1{let y=n-1;n=y}\nelse{let y=n+1;n=y}\n}'+VIEW);
  const names=query('y');
  assert.equal(names.reason,'ambiguous');
  assert.equal(names.total,2);
  assert.equal(names.sites[0].name,names.sites[1].name);
  for(const {at}of names.sites){
    const branch=query({at});
    assert.equal(branch.match,'definition');
    assert.equal(branch.focus[0].at[1],at[1]);
    assert.ok(branch.sites.some(s=>s.text==='n=y'&&s.at[1]===at[1]));
    assert.ok(!branch.sites.some(s=>s.text==='n=y'&&s.at[1]!==at[1]));
  }
});
