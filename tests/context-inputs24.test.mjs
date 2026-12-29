import assert from 'node:assert/strict';
import test from 'node:test';
import {createCheckSession} from '../src/compile.mjs';
import {editSession} from '../src/edit-session.mjs';
import {pngFixture} from './png-fixture.mjs';
import {mem,overlay,src,VIEW} from './util.mjs';

function modules(){
  return {'main.wl':'use v from "value.wl"\nstate n=0\non tick(dt){n=v.next(n)}'+VIEW,
    'value.wl':'pub fn next(x:i32)->i32{return x+1}'};
}
test('the second view can reuse the same checked tree across focus, paging, and positions',()=>{
  const files=modules(),opts={semantic:true,readFile:overlay(files)};
  const session=editSession(mem,opts);
  const ask=context=>session({context});
  const first=ask('v.next');
  assert.ok(first.context.ok);
  assert.equal(first.incremental.contextReused,undefined);
  first.files.forEach(s=>{s.path='changed';s.text='broken';});
  first.context.sites[0].text='broken';first.list.push({sev:'error'});
  for(const q of ['main.n',{at:['value.wl',1,8]},{symbol:'main.n',limit:420},{symbol:'main.n',offset:1},'v.next']){
    const d=ask(q),cold=editSession(mem,opts)({context:q});
    assert.equal(d.incremental.contextReused,true);
    assert.deepEqual(d.json(),cold.json());
    assert.deepEqual(d.context,cold.context);
    assert.deepEqual(d.files,cold.files);
    d.files.pop();d.list.push({sev:'error'});
  }
  assert.deepEqual(session({replace:[['state n=0','state n=1']]}).json(),[]);
  const update=ask('n');
  assert.ok(!update.incremental.contextReused);
  assert.equal(update.context.sites[0].text,'state n=1');
  session({text:null});
  assert.equal(ask('n').context.sites[0].text,'state n=0');
});

test('stale imports are never read speculatively and every observed dependency is read once',()=>{
  const files=modules(),reader=overlay(files),seen=[];
  const run=createCheckSession(mem,{semantic:true,readFile:p=>{
    seen.push(p);return reader(p);
  }});
  const reset=()=>seen.splice(0);
  run.context('v.next');
  const expected=reset();
  const repeat=run.context('n');
  assert.equal(repeat.incremental.contextReused,true);
  assert.deepEqual(reset(),expected);
  files['value.wl']=files['value.wl'].replace('+1','+3');
  const fresh=run.context('v.next');
  assert.ok(!fresh.incremental.contextReused);
  assert.match(fresh.context.sites[0].text,/x\+3/);
  assert.deepEqual(reset(),expected);
  delete files['value.wl'];
  const err=run.context('v.next');
  assert.equal(err.context.ok,false);assert.equal(err.context.code,'E0200');
  const reads=reset();
  assert.equal(reads.filter(p=>p.endsWith('/value.wl')).length,1);
  Object.assign(files,modules());run.context('v.next');reset();
  files['main.wl']='state n=7'+VIEW;
  delete files['value.wl'];
  const changed=run.context('n');
  assert.equal(changed.context.sites[0].text,'state n=7');
  assert.ok(!reset().some(p=>p.endsWith('/value.wl')));
});

test('an old query cannot authorize stale same-path font or sliced image contents',()=>{
  const code='state n=0\npresentation {font:"Local", fonts:[{family:"Local",src:"f.woff2"}], chapters:[{id:"a",title:"页",nodes:[{kind:"image",id:"icon",src:"icon.svg"}]}]}';
  const font=Buffer.alloc(18,17),outer=Buffer.alloc(128);
  const image=Buffer.from('<svg opacity="1"></svg>');
  const slice=outer.subarray(20,20+image.length);
  slice.set(image);
  const counts=[0,0];
  const check=createCheckSession(mem,{...src(code),semantic:true,readAsset:path=>{
    if(path.endsWith('woff2')){counts[0]++;return font;}
    counts[1]++;return slice;
  }});
  function ask(hit,n){
    const d=check.context('n');
    assert.equal(d.context.ok,true,JSON.stringify(d.context));
    assert.equal(!!d.incremental.contextReused,hit);
    assert.deepEqual(counts,[n,n]);
  }
  ask(false,1);ask(true,2);
  font[0]=12;ask(false,3);ask(true,4);
  slice[14]=48;ask(false,5);
  outer[0]=1;ask(true,6);
  slice.set(Buffer.from('<script>'));
  const bad=check.context('n');
  assert.ok(!bad.context.ok&&bad.errors.length);
  assert.deepEqual(counts,[7,7]);
});

test('a changed, malformed or unreadable texture invalidates context without replaying a loader twice',()=>{
  let raw=pngFixture(1,1,3,8,[0,2,3,4]),count=0;
  const check=createCheckSession(mem,{...src('texture Chart from "chart.png" nearest\nstate n=0'+VIEW),
    semantic:true,readImage:()=>{count++;if(!raw)throw Error('cannot read');return raw;}});
  assert.ok(check.context('n').context.ok);
  assert.equal(check.context('n').incremental.contextReused,true);
  raw=pngFixture(1,1,3,8,[0,2,3,5]);
  assert.ok(!check.context('n').incremental.contextReused);
  assert.equal(check.context('n').incremental.contextReused,true);
  raw=new Uint8Array(raw);
  assert.equal(check.context('n').context.code,'E0251');
  raw=pngFixture(1,1,3,8,[0,2,3,6]);assert.ok(check.context('n').context.ok);
  raw=null;
  assert.equal(check.context('n').context.code,'E0251');
  assert.equal(count,7);
});

test('lexical sessions and input sets outside the retention limits always recheck',()=>{
  for(const config of [{semantic:false},{maxCachedFiles:1},{maxCachedChars:32},{maxCachedChars:0}]){
    const check=createCheckSession(mem,{semantic:true,readFile:overlay(modules()),...config});
    const d=check.context('n');assert.ok(d.context.ok);
    const q=check.context('n');
    assert.deepEqual(q.context,d.context);assert.ok(!q.incremental.contextReused);
  }
});

test('replaying an unchanged prefix is safe when the host reuses one binary buffer for two assets',()=>{
  const code='state x=0\npresentation {chapters:[{id:"a",title:"test",nodes:[{kind:"image",id:"a1",src:"a.svg"},{kind:"image",id:"b1",src:"b.svg"}]}]}';
  const first=Buffer.from('<svg opacity="1"></svg>'),shared=Buffer.alloc(first.length);
  let corrupt=false;
  const order=[];
  const run=createCheckSession(mem,{semantic:true,...src(code),readAsset:path=>{
    const a=path.endsWith('/a.svg');
    order.push(a?'a':'b');
    first.copy(shared);
    if(!a&&corrupt)shared.write('<script>');
    return shared;
  }});
  assert.ok(run.context('x').context.ok);
  assert.equal(run.context('x').incremental.contextReused,true);
  corrupt=true;
  const d=run.context('x');
  assert.equal(d.context.ok,false);
  assert.equal(d.errors.length,1);
  assert.equal(d.context.sites[0].text,'"b.svg"');
  assert.deepEqual(order,['a','b','a','b','a','b']);
});
