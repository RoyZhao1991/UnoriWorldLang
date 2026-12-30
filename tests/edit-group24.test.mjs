import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {editSession} from '../src/edit-session.mjs';
import {checkOnly} from '../src/compile.mjs';
import {revision} from '../src/source-query.mjs';
import {mem,overlay,ROOT,VIEW} from './util.mjs';

const main='use meter from "meter.wl"\noutput value:i32=0\non tick(_dt){value=meter.read(1)}'+VIEW;
const meter='pub fn read(v:i32)->i32{return v+1}';
const other='pub fn map(v:i32)->i32{return v+2}';
const initial={'main.wl':main,'meter.wl':meter};
const a={replace:[['meter.read(1)','meter.map(2)']],version:revision(main)};
const b={file:'meter.wl',replace:[[[1,1],other]],version:revision(meter)};
const after={'main.wl':main.replace('read(1)','map(2)'),'meter.wl':other};
const session=opts=>editSession(mem,{readFile:overlay(initial),...opts});
function same(d,files){
  const expected=checkOnly(mem,{readFile:overlay(files)});
  assert.deepEqual(d.files,expected.files);
  assert.deepEqual(d.list,expected.list);
  assert.deepEqual(d.json(),expected.json());
  return d;
}

test('change an interface and call together, then reset both overlays',()=>{
  for(const opts of [{},{semantic:true},{explain:true,maxCachedFiles:0},{reuseLines:true}]){
    const run=session(opts);
    assert.equal(same(run({}),initial).errors.length,0);
    const d=same(run({edits:[a,b]}),after);
    assert.equal(d.errors.length,0);
    assert.ok(run({context:'meter.map'}).context.ok);
    assert.equal(same(run({}),after).errors.length,0);
    same(run({edits:[{file:'meter.wl',text:null},{text:null}]}),initial);
    assert.ok(run({context:'meter.read'}).context.ok);
    same(run({edits:[b,a]}),after);
  }
});

test('a stale revision, invalid anchor or duplicate target rejects the entire request',()=>{
  const run=session({explain:true});
  same(run({}),initial);
  for(const bad of [
    {...b,version:'old'},{file:'meter.wl',replace:[['missing','']]},
    {...b,replace:[[[10,10],'']]},{file:'./other/../main.wl',text:null},
    {},[],null,{find:'v'},{edits:[b]},{context:'meter.read'}
  ]){
    assert.throws(()=>run({edits:[a,bad]}),/edits\[1\]/);
    assert.ok(run({context:'meter.read'}).context.ok);
    same(run({}),initial);
  }
  for(const edits of [[],false,null,{}])assert.throws(()=>run({edits}),/nonempty/);
  assert.throws(()=>run({edits:[a],text:null}));
  same(run({edits:[a,b]}),after);
  assert.throws(()=>run({edits:[{text:null},b]}),/edits\[1\] source changed/);
  same(run({}),after);
});

test('accepted files remain visible through diagnostics, repair and module order changes',()=>{
  const run=session({semantic:true,maxCachedFiles:4});
  same(run({}),initial);
  const auth='use scale from "scale.wl"\n'+other.replace('v+2','scale.times(v)');
  const broken='pub fn times(v:i32)->i32{return v+false}';
  const files={...after,'meter.wl':auth,'scale.wl':broken};
  const bad=same(run({edits:[a,{file:'meter.wl',text:auth},{file:'scale.wl',text:broken}]}),files);
  assert.ok(bad.errors.length);
  assert.equal(run({context:{diagnostic:0}}).context.ok,false);
  assert.throws(()=>run({edits:[{text:null},{file:'scale.wl',version:revision(other),text:null}]}),/edits\[1\]/);
  same(run({}),files);
  files['scale.wl']=broken.replace('false','2');
  assert.equal(same(run({file:'scale.wl',replace:[['false','2']]}),files).errors.length,0);
  same(run({edits:Object.keys(files).map(file=>({file,text:null,version:revision(files[file])}))}),initial);
});

test('a failed source read does not expose a preceding staged full file',()=>{
  const run=session({readFile:p=>{
    if(p.endsWith('/gone.wl'))throw Error('not available');
    return overlay(initial)(p);
  }});
  same(run({}),initial);
  assert.throws(()=>run({edits:[{text:'broken'}, {file:'gone.wl',replace:[['x','y']]}]}),/edits\[1\] not available/);
  same(run({}),initial);
  assert.throws(()=>run({edits:[{text:'broken'}, {file:'./main.wl',text:main}]}),/duplicate file/);
  same(run({}),initial);
});

test('CLI returns one verdict per group, with hooks for repair after an invalid change',()=>{
  const requests=[{edits:[{text:main},{file:'meter.wl',text:meter}]},
    {edits:[a,{...b,version:'stale'}]},{context:'meter.read'},{edits:[a,b]},{context:'meter.map'}];
  const c=spawnSync(process.execPath,[join(ROOT,'wl.mjs'),'check',mem,'--session','--semantic-cache','--compact'],
    {encoding:'utf8',input:requests.map(r=>JSON.stringify(r)).join('\n')+'\n'});
  assert.equal(c.status,0,c.stderr);
  const replies=c.stdout.trim().split('\n').map(JSON.parse);
  assert.equal(replies.length,requests.length);
  assert.match(replies[1].error,/edits\[1\] source changed/);
  assert.deepEqual(replies.map(r=>r.ok),[true,false,true,true,true]);
  assert.deepEqual(replies[3].diagnostics,[]);
  assert.equal(replies[3].lexed.length,2);
});
