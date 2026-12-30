import test from 'node:test';
import assert from 'node:assert/strict';
import {editSession} from '../src/edit-session.mjs';
import {revision} from '../src/source-query.mjs';
import {reader} from './compact-reader.mjs';
import {mem,overlay,VIEW} from './util.mjs';

const file='main.wl';
const code=['// 说明','state total=0','fn scale(','  k:i32',')->i32{',
  '  let n=k*2','  // 内部注释 }','  let q=n+1','  return q // 保留这一行','}',
  'pub fn plus(x:i32)->i32{','  return x+2','}','on tick(dt){total=scale(total)}'
].join('\r\n')+VIEW;
const base={lines:[file,1,99]},outline={...base,outline:true},version=revision(code);
const modes=[{}, {compact:true},{reuseLines:true}];
function session(source,mode={},more={}){
  const run=editSession(mem,{semantic:true,...mode,readFile:overlay({[file]:source,...more})});
  const decode=reader();
  function ask(q){
    const wire=run(q).context;
    if(wire.sites||wire.files)assert.ok(JSON.stringify(wire).length<=(q.limit??2600));
    return decode(JSON.parse(JSON.stringify(wire)));
  }
  return {run,ask};
}
function checkPartition(page,source){
  const lines=source.split(/\r?\n/),got=[];
  for(const s of page.sites){
    assert.equal(s.text,lines[s.at[1]-1]);
    got.push(s.at[1]);
  }
  for(const [a,b]of page.folds??[])for(let i=a;i<=b;i++){
    assert.ok(!lines[i-1].includes('//'));
    got.push(i);
  }
  assert.deepEqual(got.sort((a,b)=>a-b),lines.map((_,i)=>i+1));
}

test('source projection preserves complete headers, spans and comments without changing ordinary reads',()=>{
  for(const mode of modes)for(const semantic of [true,false]){
    const {ask}=session(code,{...mode,semantic});
    assert.equal(ask({context:'scale'}).ok,true);
    const first=ask(outline);
    assert.equal(first.ok,true,JSON.stringify(first));
    assert.equal(first.versions[file],version);
    assert.deepEqual(first.folds,[[6,6],[8,8],[12,12]]);
    checkPartition(first,code);
    assert.deepEqual(ask({...outline,open:[4],version}).folds,[[12,12]]);
    assert.deepEqual(ask({...outline,open:[6,12],version}),ask(base));
    assert.equal(ask({...outline,lines:[file,3,10]}).folds,undefined);
    assert.equal(ask({...outline,lines:[file,6,11]}).folds,undefined);
    assert.equal(ask({lines:[file,6,6],version}).sites[0].text,'  let n=k*2');
    assert.equal(ask({find:'n=k*2'}).sites[0].at[1],6);
    checkPartition(ask({...base,version}),code);
    assert.deepEqual(ask({context:outline}),first);
  }
});

test('fold markers belong to their own page, including when the whole list exceeds the budget',()=>{
  const defs=Array.from({length:64},(_,i)=>'fn item'+i+'()->i32{\n  return '+i+'\n}').join('\n');
  const source=defs+VIEW,lines=[file,1,999],digest=revision(source);
  for(const mode of modes){
    const {ask}=session(source,mode),all={sites:[],folds:[]};
    let offset=0;
    for(;;){
      const part=ask({lines,outline:true,limit:280,take:5,offset,version:digest});
      assert.equal(part.ok,true,JSON.stringify(part));
      assert.ok(part.sites.length>0&&part.sites.length<=5);
      assert.equal(part.versions[file],digest);
      for(const gap of part.folds??[]){
        assert.ok(part.sites.some(s=>s.at[1]===gap[0]-1));
        all.folds.push(gap);
      }
      all.sites.push(...part.sites);
      if(!part.next)break;
      assert.equal(part.next,offset+part.sites.length);
      offset=part.next;
    }
    assert.equal(all.folds.length,64);
    assert.ok(JSON.stringify(all.folds).length>280);
    checkPartition(all,source);
  }
});

test('a cached snapshot and a reused checked block keep the same source coordinates',()=>{
  const {run}=session(code);
  assert.equal(run({find:'n=k'}).context.ok,true);
  const first=run(outline);
  assert.equal(first.incremental.contextReused,true);
  assert.deepEqual(first.context.folds,[[6,6],[8,8],[12,12]]);
  // Mutating a public response must not write into the cached ranges.
  first.context.folds[0][0]=99;
  assert.deepEqual(run(outline).context.folds,[[6,6],[8,8],[12,12]]);
  run({});
  const reused=run(outline);
  assert.ok(reused.incremental.semantic.skippedBlocks>0);
  assert.deepEqual(reused.context.folds,[[6,6],[8,8],[12,12]]);
});

test('an oversized function header retains its gap on exact retry, even on a fresh dictionary',()=>{
  const header='fn x()->i32{ // '+'👩🏽‍🔧'.repeat(500);
  const source=header+'\n  return 1\n}'+VIEW,digest=revision(source);
  for(const mode of modes){
    const {ask}=session(source,mode);
    const small=ask({...outline,limit:88});
    assert.equal(small.reason,'context limit');
    assert.ok(small.minimum>88);
    const notice=ask({...outline,limit:290,full:true});
    assert.ok(notice.sites[0].required>290);
    assert.deepEqual(notice.folds,[[2,2]]);
    const retry=ask({...outline,full:true,take:1,limit:notice.sites[0].required,version:digest});
    assert.equal(retry.sites[0].text,header);
    assert.deepEqual(retry.folds,notice.folds);
    assert.equal(retry.next,1);
    assert.equal(ask({...outline,offset:1,version:digest}).sites[0].at[1],3);
    assert.equal(ask({lines:[file,2,2],version:digest}).sites[0].text,'  return 1');
  }
});

test('syntax and binding errors keep conflicting definitions and all their bodies',()=>{
  for(const invalid of [
    'fn x()->i32{\n return 1\n}\nfn x()->i32{\n return 2\n}',
    'state x=1\nfn x()->i32{\n return 3\n}',
    'state q=1\nfn x()->i32{\n let n=3\n let n=2\n return n\n}',
    'state q=1\nfn x()->i32{\n return 2\n'
  ]){
    const source=invalid+VIEW,answer=session(source).ask(outline);
    assert.equal(answer.ok,false);
    assert.equal(answer.outline,false);
    assert.equal(answer.folds,undefined);
    checkPartition(answer,source);
  }
  const annotated='@equation(4)\nfn residual(x:f32)->f32{\n  return x*x-2.0\n}'+VIEW;
  const out=session(annotated).ask(outline);
  assert.equal(out.ok,true);
  assert.equal(out.folds,undefined);
  checkPartition(out,annotated);
});

test('configured modules share physical locations, and edits invalidate previous reads',()=>{
  const main='use a from "tools.wl" with {n:1}\nuse b from "tools.wl" with {n:2}'+VIEW;
  const path='tools.wl',src='@option pub const n=0\npub fn value()->i32{\n return n\n}';
  const {run,ask}=session(main,{reuseLines:true},{[path]:src});
  const q={lines:[path,1,4],outline:true};
  const first=ask(q);
  assert.deepEqual(first.folds,[[3,3]]);
  const rev=first.versions[path];
  assert.equal(ask({context:{at:[path,2,9]}}).reason,'ambiguous');
  assert.equal(ask({...q,open:[3],version:rev}).sites[2].text,' return n');
  assert.equal(run({file:path,version:rev,replace:[[[3,3],' return n+1']]}).errors.length,0);
  assert.equal(ask({...q,offset:1,version:rev}).reason,'stale source');
  assert.equal(ask({lines:[path,3,3],version:rev}).reason,'stale source');
  const next=ask(q).versions[path];
  assert.notEqual(next,rev);
  assert.equal(ask({lines:[path,3,3],version:next}).sites[0].text,' return n+1');
  assert.ok(run({file,text:'state x=1\nstate x=2\n'+main}).errors.length);
  assert.equal(ask({...q,offset:1,version:next}).reason,'outline unavailable');
});

test('bad options fail before file access, source projection does not affect manual reads',()=>{
  let reads=0;
  const read=overlay({[file]:code});
  const run=editSession(mem,{readFile:p=>{reads++;return read(p);},reuseLines:true});
  for(const q of [{...outline,offset:1},{...outline,open:[0]},{...outline,open:1},
    {...base,open:[1]},{...outline,outline:false},{find:'x',outline:true},{...base,version:7},
    {docs:{lines:['LANGUAGE.md',1,3],outline:true}},{docs:{lines:['LANGUAGE.md',1,3],version}}]){
    assert.throws(()=>run(q));
  }
  assert.equal(reads,0);
  const decode=reader(),docs={docs:{lines:['LANGUAGE.md',1,3]}};
  const initial=decode(run(docs).context);
  checkPartition(decode(run(outline).context),code);
  assert.deepEqual(decode(run(docs).context),initial);
});
