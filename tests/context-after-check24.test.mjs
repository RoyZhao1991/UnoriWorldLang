import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {createCheckSession,checkOnly} from '../src/compile.mjs';
import {editSession} from '../src/edit-session.mjs';
import {pngFixture} from './png-fixture.mjs';
import {mem,overlay,src,VIEW,ROOT} from './util.mjs';

const retain={semantic:true,contextCache:'checks'};
function match(result,fresh,reused=true){
  assert.equal(!!result.incremental.contextReused,reused);
  assert.deepEqual(result.files,fresh.files);
  assert.deepEqual(result.list,fresh.list);
  assert.deepEqual(result.context,fresh.context);
  return result.context;
}

test('the first query sees a new successful edit, but ordinary checks always run',()=>{
  const files={'main.wl':'use m from "m.wl"\noutput count=0\non tick(dt){count=m.f(1)}'+VIEW,
    'm.wl':'pub fn f(x:i32)->i32{return x+1}'};
  const readFile=overlay(files);
  const run=editSession(mem,{...retain,readFile});
  const check=run({});
  assert.equal(check.context,undefined);
  assert.deepEqual(check.json(),[]);
  check.files[0].text='mutated';check.list.push({sev:'error'});
  const view=context=>match(run({context}),editSession(mem,{readFile})({context}));
  view('m.f');
  const d=run({edits:[{file:'m.wl',replace:[['fn f','fn g']]},{replace:[['m.f(1)','m.g(3)']]}]});
  assert.deepEqual(d.json(),[]);
  files['m.wl']=files['m.wl'].replace('fn f','fn g');
  files['main.wl']=files['main.wl'].replace('m.f(1)','m.g(3)');
  view('m.g').sites[0].text='not the checked value';
  for(const context of [['m.g','count'],{at:['m.wl',1,8]},{symbol:'count',limit:340}]){
    const current=run({});
    assert.deepEqual(current.list,checkOnly(mem,{readFile}).list);
    assert.ok(current.incremental.semantic&&!current.incremental.contextReused);
    view(context);
  }
  for(const q of [{lines:['main.wl',1,5],outline:true},{find:['m.g','fn g']}]){
    run({});
    match(run(q),editSession(mem,{readFile})(q));
  }
});

test('a forwarded option and labeled rows have the same use sites with or without a preceding request',()=>{
  const files={'main.wl':'use sub from "sub.wl" with {N:3}\noutput rank=0\non tick(dt){rank=sub.rows.index.b\n print("{sub.rows.labels[rank]}") }'+VIEW,
    'sub.wl':'@option pub const N:i32=2\nuse leaf from "leaf.wl" with {size:N}\npub const rows:[i32]=[a "甲":1,b "乙":2]',
    'leaf.wl':'@option pub const size:i32=4'};
  const readFile=overlay(files),s=createCheckSession(mem,{...retain,readFile});
  for(const q of ['sub.N','sub.rows',{at:['sub.wl',2,36]}]){
    const d=s();
    assert.equal(d.errors.length,0,d.render());
    const result=match(s.context(q),createCheckSession(mem,{readFile}).context(q));
    assert.ok(result.ok);
    if(q==='sub.N')assert.ok(result.sites.some(site=>site.role==='forward'));
    if(q==='sub.rows')assert.ok(result.sites.some(site=>site.text.includes('index.b')));
  }
});

test('checks never preserve a failed import or use old input after an asset revision',()=>{
  const source='state x=1\npresentation {font:"Local", fonts:[{family:"Local",src:"x.woff2"}], chapters:[{id:"a",title:"页",nodes:[{kind:"image",id:"one",src:"one.svg"}]}]}';
  const files={'main.wl':source},font=Buffer.alloc(17,4),svg=Buffer.from('<svg opacity="1"></svg>');
  const reads=[];
  const readAsset=p=>{reads.push(p);return p.endsWith('woff2')?font:svg;};
  const run=createCheckSession(mem,{...retain,readFile:overlay(files),readAsset});
  function update(){
    reads.length=0;
    const d=run();
    assert.equal(d.errors.length,0,d.render());
    assert.equal(reads.length,2);
    reads.length=0;
  }
  update();font[9]++;
  assert.ok(!run.context('x').incremental.contextReused);
  assert.equal(reads.length,2);
  update();svg.write('<script>');
  const d=run.context('x');
  assert.ok(!d.incremental.contextReused&&d.errors.length>0);
  assert.equal(reads.length,2);
  files['main.wl']='use bad from "gone.wl"\nstate x=0'+VIEW;
  assert.ok(run().errors.length);
  assert.equal(run.context('x').context.code,'E0200');
  files['main.wl']='state x=5'+VIEW;
  const fresh=run.context('x');
  assert.ok(!fresh.incremental.contextReused);
  assert.equal(fresh.context.sites[0].text,'state x=5');
});

test('a changing texture loader runs once on hit, mismatch and thrown read',()=>{
  let raw=pngFixture(1,1,3,8,[0,2,3,4]),calls=0;
  const opts={...src('texture Panel from "a.png" nearest\nstate x=1'+VIEW),...retain,
    readImage:()=>{calls++;if(!raw)throw Error('unreadable');return raw;}};
  const s=createCheckSession(mem,opts);
  for(const mode of ['same','changed','throw']){
    assert.equal(s().errors.length,0);
    if(mode==='changed')raw=pngFixture(1,1,3,8,[0,2,3,5]);
    if(mode==='throw')raw=null;
    const d=s.context('x');
    assert.equal(!!d.incremental.contextReused,mode==='same');
    assert.equal(d.context.ok,mode!=='throw');
  }
  assert.equal(calls,6);
});

test('normal editing and small retention limits preserve the previous behavior',()=>{
  for(const config of [{semantic:false},{contextCache:true},{contextCache:false},{maxCachedChars:8},{maxCachedFiles:0}]){
    const opts={...src('state x=0'+VIEW),...retain,...config};
    const run=createCheckSession(mem,opts);
    run();
    match(run.context('x'),createCheckSession(mem,opts).context('x'),false);
  }
});

test('CLI check retention keeps edit and compact query replies wire compatible',()=>{
  const input=[{},{context:'dial.height'},{find:'dial.height'},
    {edits:[{replace:[['dial.height(','dial.read(']]},{file:'dial.wl',
      replace:[['fn height(','fn read('],['level=height(','level=read(']]}]},
    {context:'dial.read'},{lines:['dial.wl',1,12],outline:true},
    {replace:[['speed:f32','speed:bad']]},{context:{diagnostic:0}},
    {text:null},{context:'height'},{file:'dial.wl',text:null},{context:'dial.height'}];
  const run=mode=>{
    const c=spawnSync(process.execPath,[join(ROOT,'wl.mjs'),'check',join(ROOT,'examples/gauge/main.wl'),
      '--session','--reuse-lines',mode],{input:input.map(v=>JSON.stringify(v)).join('\n')+'\n',encoding:'utf8'});
    assert.equal(c.status,0,c.stderr);
    const replies=c.stdout.trim().split('\n').map(JSON.parse);
    assert.equal(replies.length,input.length);
    assert.ok(replies[0].semantic);
    assert.ok(replies[1].ok&&replies[3].ok&&replies[4].ok);
    assert.ok(!replies[6].ok&&!replies[7].ok&&!replies[8].ok);
    assert.ok(replies[10].ok&&replies[11].ok);
    return replies;
  };
  assert.deepEqual(run('--semantic-cache=checks'),run('--semantic-cache'));
});
