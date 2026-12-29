import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {editSession,replaceAnchors} from '../src/edit-session.mjs';
import {sourceQuery,sourceSites,revision} from '../src/source-query.mjs';
import {manual} from '../src/manual-query.mjs';
import {ROOT,VIEW,mem,overlay} from './util.mjs';

const main='use a from "tools.wl"\r\nstate value=1\r\non tick(dt){value=a.scale(value)}'+VIEW;
const source='pub fn scale(x:i32)->i32{return x+1}';
const files={'main.wl':main,'tools.wl':source};

test('literal discovery, checked bindings and guarded edits share the same buffer',()=>{
  for(const semantic of [false,true]){
    const run=editSession(mem,{readFile:overlay(files),semantic});
    const ask=q=>run(q).context;
    assert.equal(ask({context:'a.scale'}).ok,true);
    const result=run({find:['scale','+1']});
    if(semantic)assert.equal(result.incremental.contextReused,true);
    const {sites,versions}=result.context;
    assert.deepEqual(sites,[{at:['main.wl',3,21],text:'on tick(dt){value=a.scale(value)}'},
      {at:['tools.wl',1,8],text:source}]);
    assert.equal(ask({context:{at:sites[0].at}}).match,'reference');
    assert.equal(ask({context:{at:sites[1].at}}).match,'definition');
    const file='tools.wl',version=versions[file];
    assert.equal(version,revision(source));
    const edit={file,version,replace:[['x+1','x+true']]};
    const broken=run(edit);
    assert.ok(broken.errors.length);
    const current=ask({context:{find:'true'}});
    assert.equal(current.ok,false);
    assert.equal(current.errors,broken.errors.length);
    assert.match(current.sites[0].text,/x\+true/);
    assert.throws(()=>run({...edit,replace:[['true','9']]}),/source changed/);
    assert.throws(()=>run({version,file,text:null}),/source changed/);
    assert.deepEqual(ask({find:'true'}),current);
    assert.deepEqual(run({file,version:current.versions[file],text:null}).json(),[]);
    assert.deepEqual(ask({find:'scale'}),result.context);
  }
});

test('only loaded authored modules are searchable, deduplicating physical lines while retaining ambiguity',()=>{
  const read=overlay({'main.wl':'use a from "parts.wl" with {n:1}\nuse b from "parts.wl" with {n:2}'+VIEW,
    'parts.wl':'@option pub const n:i32=0\npub fn sample()->i32{return n}'});
  const reads=[];
  const run=editSession(mem,{readFile:p=>{reads.push(p);return read(p);}});
  const q=run({find:'pub fn'}).context;
  assert.equal(q.ok,true,JSON.stringify(q));
  assert.equal(q.total,1);
  const [file,line]=q.sites[0].at;
  assert.equal(run({context:{at:[file,line,8]}}).context.reason,'ambiguous');
  const count=reads.length;
  for(const path of ['../absent.wl','/unrelated','../lib/core.wl']){
    assert.equal(run({lines:[path,1,8]}).context.reason,'unknown source file');
    assert.equal(run({find:'pub',file:path}).context.reason,'unknown source file');
  }
  assert.equal(reads.length,4*count);
  assert.ok(!reads.some(p=>/absent|unrelated/.test(p)));
});

test('find is literal and the preview expands to grapheme boundaries, with exact line retrieval',()=>{
  const text='a 👩🏽‍🔧e\u0301 中文.{a} 末尾\r\n.fox\n';
  const docs=new Map([['__proto__',text]]);
  const read=q=>sourceSites(sourceQuery(q),docs);
  const p=read({find:['🔧','e','.{a}'],around:0});
  assert.equal(p.total,1);
  assert.deepEqual(p.sites,[{at:['__proto__',1,text.indexOf('🔧')+1],text:'👩🏽‍🔧e\u0301 中文.{a}',from:3,length:text.indexOf('\r')}]);
  assert.equal(Object.hasOwn(p.versions,'__proto__'),true);
  assert.equal(read({find:'e',around:0}).sites[0].text,'e\u0301');
  assert.equal(read({find:'.*'}).total,0);
  assert.deepEqual(read({lines:['__proto__',1,5]}).sites.map(r=>r.text),[text.split('\r')[0],'.fox','']);
  assert.notEqual(revision('\ud800'),revision('\ud801'));
});

test('budget counts filenames, escaped text, version digests and incomplete lines',()=>{
  const docs=new Map(Array.from({length:19},(_,i)=>['"\\目录/'+i,'one'.repeat(i===4?700:12)+'\n'+'two\t'.repeat(3)]));
  const read=q=>sourceSites(sourceQuery({find:['one','two'],...q}),docs);
  assert.equal(read({limit:4}).reason,'context limit');
  const expected=read({limit:40000}).sites;
  for(const limit of [235,500,850]){
    const actual=[];
    let offset=0;
    for(;;){
      const p=read({offset,limit});
      assert.ok(p.ok,JSON.stringify(p));
      assert.ok(JSON.stringify(p).length<=limit);
      assert.deepEqual(Object.keys(p.versions),[...new Set(p.sites.map(s=>s.at[0]))]);
      for(const site of p.sites){
        actual.push(site.required?read({offset:actual.length,limit:site.required}).sites[0]:site);
      }
      if(!p.next)break;
      assert.ok(p.next>offset);
      offset=p.next;
    }
    assert.deepEqual(actual,expected);
  }
});

test('reject malformed requests before applying edits or reading any source',()=>{
  let reads=0;
  const run=editSession(mem,{readFile:()=>{reads++;return main;}});
  for(const q of [{find:''},{find:[]},{find:['x',null]},{find:'\n'},{find:'\udc00'},{find:'.',text:null},
    {find:'x',around:-1},{lines:['x',2,1]},{lines:['x',1,2],around:5},
    {context:{symbol:'x',find:'y'}},{version:'abc'},{docs:'x',replace:[]}]){
    assert.throws(()=>run(q));
  }
  assert.equal(reads,0);
});

test('the installed manual has a closed list, supports expansion and never checks the project',()=>{
  let reads=0;
  const run=editSession(mem,{readFile:()=>{reads++;return main;}});
  const file='LANGUAGE.md',find='tick_rate';
  const p=run({docs:{file,find,around:0}}).context;
  assert.equal(reads,0);
  assert.deepEqual(manual({file,find,around:0}),p);
  assert.ok(p.ok&&p.sites.length);
  const [,row]=p.sites[0].at;
  assert.match(manual({lines:[file,row,row]}).sites[0].text,/program/);
  assert.equal(manual({lines:['../package.json',1,10]}).ok,false);
  assert.ok(manual().files.includes(file));
});

test('one-shot queries agree with a live session',()=>{
  const cli=(...args)=>{
    const out=spawnSync(process.execPath,[join(ROOT,'wl.mjs'),...args],{encoding:'utf8'});
    assert.equal(out.status,0,out.stderr+out.stdout);
    return JSON.parse(out.stdout);
  };
  const entry=join(ROOT,'examples/gauge/main.wl');
  assert.deepEqual(cli('check',entry,'--find','height'),editSession(entry)({find:'height'}).context);
  assert.deepEqual(cli('docs','tick_rate'),manual('tick_rate'));
});

test('versioned ranges wrap existing text without spelling it twice or changing its line endings',()=>{
  const s=['state value=1','on tick(dt){','  value=value+1','  ','  value=value*2','}',VIEW].join('\r\n');
  const run=editSession(mem,{readFile:overlay({'main.wl':s}),semantic:true});
  const before=run({find:'value'}).context;
  const version=before.versions['main.wl'];
  const range=[[3,5],{wrap:['  if value<9 {','  }'],indent:'  '}];
  const replace=[range,[[1,13,1,14],'2'],['on tick(dt)','on tick(delta)']];
  assert.throws(()=>run({replace}),/version/);
  const d=run({replace,version});
  assert.deepEqual(d.json().filter(x=>x.severity==='error'),[]);
  const actual=d.files.find(f=>f.path.endsWith('main.wl')).text;
  const expected=['state value=2','on tick(delta){','  if value<9 {','    value=value+1','  ','    value=value*2','  }','}',VIEW].join('\r\n');
  assert.equal(actual,expected);
  assert.throws(()=>run({replace:[range],version}),/source changed/);
  assert.equal(run({find:'value'}).context.versions['main.wl'],revision(expected));
});

test('ranges never split a grapheme or CRLF and support insertion at EOF',()=>{
  const s='// 👩🏽‍🔧e\u0301\r\n// ok\r\n';
  const version=revision(s);
  const edit=(a,b='')=>replaceAnchors(s,[[a,b]],version);
  assert.throws(()=>edit([1,5,1,7]),/grapheme/);
  const accent=s.indexOf('\u0301')+1;
  assert.throws(()=>edit([1,accent,2,1]),/grapheme/);
  assert.throws(()=>edit([2,1,2,7]),/column/);
  assert.equal(edit([1,4,2,1],'ä\n'),'// ä\n// ok\r\n');
  assert.equal(edit([3,1,3,1],'// end'),s+'// end');
  assert.equal(edit([2,2],'// changed'),s.replace('// ok','// changed'));
  assert.equal(edit([1,2],{wrap:['// top','// base'],indent:'\t'}),
    '// top\r\n\t// 👩🏽‍🔧e\u0301\r\n\t// ok\r\n// base\r\n');
});

test('invalid ranges, overlaps and ambiguous insertions leave the entire buffer intact',()=>{
  const run=editSession(mem,{readFile:overlay(files)});
  const before=run({find:'value'}).context;
  const version=before.versions['main.wl'];
  for(const bad of [
    [[2,2],'x'],[[2,1,2,1],'x'],[[1,3],{wrap:['a','b']}],
    [[9,10],'x'],[[1,9999],'x'],[[1,2,1,1],'x'],[[0,1],'x'],[[1.2,4],'x'],
    [[1,1,1,1],{wrap:['a','b']}],[[1,1],{wrap:['a','b'],indent:'x'}],
    [[3,3],{wrap:['a\nb','c']}],[[3,3],{wrap:['a','b'],other:true}]
  ]){
    assert.throws(()=>run({version,replace:[['state value','state other'],bad]}));
  }
  assert.throws(()=>run({version,replace:[[[1,1,1,1],'a'],[[1,1,1,1],'b']]}),/overlaps/);
  assert.deepEqual(run({find:'value'}).context,before);
});

test('only CR before LF is stripped, so the last column agrees with whole-line replacement',()=>{
  const src='a\r\nb\r',version=revision(src);
  const {sites}=sourceSites(sourceQuery({lines:['f',1,2]}),new Map([['f',src]]));
  assert.deepEqual(sites.map(s=>s.text),['a','b\r']);
  const edit=range=>replaceAnchors(src,[[range,'c']],version);
  assert.equal(edit([2,1,2,sites[1].text.length+1]),edit([2,2]));
});
