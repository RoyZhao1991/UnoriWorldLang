import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {editSession} from '../src/edit-session.mjs';
import {sourceQuery,sourceSites,revision} from '../src/source-query.mjs';
import {compactPages} from '../src/compact-pages.mjs';
import {ROOT,mem,overlay,VIEW,rng} from './util.mjs';

import {reader} from './compact-reader.mjs';

const roundtrip=o=>JSON.parse(JSON.stringify(o));
const files=new Map([['a.wl','aa match c\nmatch twice match\r\n  upper\n👩🏾‍🚒 hi\n'],
  ['__proto__','// match\n// 2\nmatch \t\u0000 😀'],['b.wl','MATCH\nmatch \nmatch "quote"\\char']]);
function checkQueries(sequence,history,corpus=files){
  const pack=compactPages(history),decode=reader();
  for(const req of sequence){
    const q=sourceQuery(req);
    const page=sourceSites(q,corpus,undefined,pack),raw=roundtrip(page);
    const rebuilt=decode(raw),control=sourceSites({...q,limit:Number.MAX_SAFE_INTEGER},corpus);
    assert.equal(page.ok,true,JSON.stringify(page));
    assert.equal(page.total,control.total);
    assert.ok(JSON.stringify(page).length<=q.limit);
    const keys=new Set(rebuilt.sites.map(s=>s.at[0]));
    assert.deepEqual(rebuilt.versions,Object.fromEntries([...keys].map(k=>[k,control.versions[k]])));
    for(let j=0;j<rebuilt.sites.length;j++){
      const a=rebuilt.sites[j],b=control.sites[j];
      if(!a.required)assert.deepEqual(a,b);
      else assert.deepEqual(a.at,b.at);
    }
    assert.ok(rebuilt.sites.length<=q.take);
    assert.equal(page.next,q.offset+rebuilt.sites.length<page.total?q.offset+rebuilt.sites.length:undefined);
  }
}

test('compact search and range pages decode to exactly the original hits and columns within budget',()=>{
  const rand=rng(3210834),keys=[...files.keys()];
  const seq=Array.from({length:450},(_,i)=>({
    ...(i%3?{find:['match','👩🏾','aa']}: {lines:[keys[i/3%keys.length],1,9]}),
    ...(i%7===0?{full:true}:i%3===1?{around:i%6}:{}),
    offset:Math.floor(rand()*5),take:1+Math.floor(rand()*9),limit:148+Math.floor(rand()*285)
  }));
  for(const reuse of [true,false])checkQueries(seq,reuse);
});

test('an abbreviated or over-budget match is never treated as transmitted source',()=>{
  const map=new Map([['a','match'+'.'.repeat(3000)]]);
  const pack=compactPages(true),decode=reader();
  const read=q=>sourceSites(sourceQuery({find:'match',...q}),map,undefined,pack);
  assert.equal(read({limit:1}).reason,'context limit');
  const first=read({around:2});
  assert.equal(decode(first).sites[0].length,3005);
  const notice=read({});
  const required=decode(notice).sites[0].required;
  assert.ok(required>2600);
  const line=read({limit:required});
  assert.equal(decode(line).sites[0].text,map.get('a'));
  assert.deepEqual(read({}).files,[['a',first.files[0][3],[[1,1]]]]);
  assert.deepEqual(decode(read({})).sites[0],{at:['a',1,1],text:map.get('a')});
  assert.throws(()=>reader()(read({})),/prior version/);
  const fresh=read({full:true,limit:5000});
  assert.equal(reader()(fresh).sites[0].text,map.get('a'));
});

test('content, name and explicit refresh delimit the reference history',()=>{
  const file='main.wl';
  const a='state value=1\non tick(dt){value=value+1}'+VIEW;
  const src={[file]:a};
  const session=editSession(mem,{semantic:true,reuseLines:true,readFile:overlay(src)});
  const decode=reader(),request={lines:[file,1,3]};
  const send=q=>roundtrip(session(q).context);
  const first=send(request);
  assert.deepEqual(first.files,[[file,revision(a),[[1,a.split('\n').slice(0,3).join('\n')]],1]]);
  const body=decode(first);
  for(const _ of [0,1]){
    const again=send(request);
    assert.deepEqual(again.files,[[file,1,[[1,3]]]]);
    assert.deepEqual(decode(again),body);
  }
  const hit=send({find:'+1'});
  assert.deepEqual(hit.files,[[file,1,[[2,24,0]]]]);
  assert.equal(decode(hit).sites[0].text,a.split('\n')[1]);
  const fresh=send({...request,full:true});
  assert.equal(fresh.files[0][3],2);
  assert.deepEqual(decode(fresh),body);
  const old=revision(a);
  src[file]=a.replace('value=1','value=2');
  const next=send(request);
  assert.equal(next.files[0][1],revision(src[file]));
  assert.equal(decode(next).sites[0].text,'state value=2');
  assert.throws(()=>session({version:old,replace:[[[1,1],'state other=1']]}),/changed/);
  const query=send({context:'value'});
  assert.ok(query.sites.length&&!query.files);
  session({version:next.files[0][1],replace:[[[1,1],'state value=3']]});
  assert.equal(decode(send(request)).sites[0].text,'state value=3');
  session({text:'state value=unknown'+VIEW});
  const broken=send(request);
  assert.equal(broken.ok,false);assert.ok(broken.errors>0);
  assert.equal(decode(broken).sites[0].text,'state value=unknown');
});

test('omitted versions and delayed replies cannot silently reuse a different source',()=>{
  const pack=compactPages(true),decode=reader();
  const map=new Map([['file.wl','a previous line']]);
  const read=(full=false,ok=true)=>sourceSites(sourceQuery({lines:['file.wl',1,2],full}),map,{ok},pack);
  const initial=read();
  decode(initial);
  const late=read();
  map.set('file.wl','a different line');
  const lost=read(false,false);
  assert.equal(lost.ok,false);
  assert.throws(()=>decode(read()),/prior version/);
  const repaired=read(true);
  assert.equal(decode(repaired).sites[0].text,'a different line');
  assert.throws(()=>decode(late),/prior version/);
  decode(lost);
  assert.throws(()=>decode(read()),/prior version/);
  decode(repaired);
  assert.equal(decode(read()).sites[0].text,'a different line');
});

test('source and manual may have the same name without sharing unrelated lines',()=>{
  const file='LANGUAGE.md';
  const session=editSession(join(ROOT,'mem',file),{reuseLines:true,readFile:overlay({[file]:'state value=1'+VIEW})});
  const decode=reader();
  const q={lines:[file,1,1]};
  const first=decode(session(q).context);
  const manual=decode(session({docs:q}).context);
  assert.notDeepEqual(first.versions,manual.versions);
  assert.deepEqual(decode(session(q).context),first);
  assert.deepEqual(decode(session({docs:q}).context),manual);
});

test('the last row fits exactly without a next field, including empty final ranges',()=>{
  const pack=compactPages();
  const map=new Map([['f','text'.repeat(70)]]);
  for(const offset of [0,1]){
    const ask=limit=>sourceSites(sourceQuery({lines:['f',1,1],limit,offset}),map,undefined,pack);
    const entire=ask(1000);
    const length=JSON.stringify(entire).length;
    assert.deepEqual(ask(length),entire);
    if(offset)assert.equal(ask(length-1).minimum,length);
    else assert.equal(ask(length-1).files[0][2][0][3],length);
  }
});

test('line and filename caps fall back to full content, including after eviction',()=>{
  const pack=compactPages(true),decode=reader();
  const corpus=new Map(Array.from({length:36},(_,i)=>[String(i),'line of text']));
  const req=sourceQuery({find:'text',limit:8000});
  const first=sourceSites(req,corpus,undefined,pack);
  decode(first);
  assert.equal(first.files.length,36);
  const again=sourceSites(req,corpus,undefined,pack);
  assert.deepEqual(decode(again),sourceSites(req,corpus));
  assert.equal(typeof again.files[0][1],'string');
  const lots=new Map([['large','row\n'.repeat(4200)]]);
  const many=sourceQuery({lines:['large',1,4200],limit:200000});
  const initial=sourceSites(many,lots,undefined,pack);
  const old=decode(initial);
  const all=sourceSites(many,lots,undefined,pack);
  assert.deepEqual(all.files[0][2][0],[1,4096]);
  assert.deepEqual(decode(all),old);
});

test('CLI line reuse is opt-in, leaves a recoverable stream and supports manual lookups',()=>{
  const path=join(ROOT,'examples/gauge/main.wl');
  const q={lines:['dial.wl',1,3]},doc={docs:{file:'LANGUAGE.md',find:'tick_rate',take:1,full:true}};
  const commands=[q,q,doc,{context:{at:['dial.wl',2,8]}},q];
  const run=(...opts)=>{
    const c=spawnSync(process.execPath,[join(ROOT,'wl.mjs'),'check',path,'--session',...opts],{
      input:commands.map(s=>JSON.stringify(s)).join('\n')+'\n',encoding:'utf8'});
    assert.equal(c.status,0,c.stderr);
    return c.stdout.trimEnd().split('\n').map(s=>JSON.parse(s));
  };
  const plain=run(),compact=run('--compact'),delta=run('--reuse-lines','--semantic-cache');
  assert.deepEqual(compact.map(reader()),plain);
  assert.deepEqual(delta.map(reader()),plain);
  assert.equal(delta[1].files[0][1],delta[0].files[0][3]);
  assert.equal(compact[1].files[0][1],compact[0].files[0][1]);
  assert.ok(JSON.stringify(delta).length<JSON.stringify(plain).length);
  for(const x of [{take:0},{take:3.14},{full:true,around:3},{full:'no'}])
    assert.throws(()=>sourceQuery({find:'x',...x}));
});

test('a short final suffix can be cheaper than its prefix with a cursor',()=>{
  const map=new Map([['f','a\nb']]);
  const read=(compact,limit)=>sourceSites(sourceQuery({lines:['f',1,2],limit}),map,undefined,compact);
  for(const pack of [undefined,compactPages()]){
    const both=read(pack,500);
    assert.deepEqual(read(pack,JSON.stringify(both).length),both);
    const none=limit=>sourceSites(sourceQuery({find:'absent',limit}),map,undefined,pack);
    assert.deepEqual(none(JSON.stringify(none(500)).length),none(500));
  }
});

test('required with a refresh accounts for the next revision id across a decimal boundary',()=>{
  const map=new Map([['f','word'.repeat(700)]]);
  const pack=compactPages(true);
  const ask=limit=>sourceSites(sourceQuery({lines:['f',1,1],full:true,limit}),map,undefined,pack);
  for(let i=1;i<=8;i++)assert.equal(ask(9000).files[0][3],i);
  const notice=ask(500).files[0];
  assert.equal(notice[3],9);
  const retry=ask(notice[2][0][3]);
  assert.equal(retry.files[0][3],10);
  assert.equal(reader()(retry).sites[0].text,map.get('f'));
});
