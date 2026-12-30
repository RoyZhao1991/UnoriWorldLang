import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {manual} from '../src/manual-query.mjs';
import {parsedLibrary,declarationHead} from '../src/library-api.mjs';
import {editSession} from '../src/edit-session.mjs';
import {textCall,printCall} from '../src/format-calls.mjs';
import {ROOT,mem,overlay} from './util.mjs';

test('an installed API query uses declarations and resolves duplicate spellings without ranking them',()=>{
  const query={api:['rect','line','LEFT','rect','text','print']};
  const expected=manual(query);
  assert.ok(expected.ok);
  const rect=expected.sites.filter(d=>/\bfn rect\(/.test(d.signature));
  const implicit=rect.find(d=>d.at[0]==='std/rt');
  assert.equal(implicit.role,'implicit');
  assert.match(implicit.signature,/^@eff\(ink\) pub fn rect\(pos: vec2.*radius: f32 = 0\.0\)$/);
  assert.equal(rect.filter(d=>d.at[0]==='std/rt').length,1);
  assert.ok(rect.some(d=>d.role==='import'&&d.at[0]==='std/selection'&&d.signature.endsWith('->bool')));
  assert.ok(expected.sites.some(d=>d.role==='implicit'&&d.signature.startsWith('pub const LEFT:')));
  assert.ok(expected.sites.every(d=>!d.signature.includes('put(')));
  assert.deepEqual(expected.sites.filter(d=>d.role==='intrinsic').map(x=>x.signature),
    ['print("...")','text(position:vec2, size:f32, colour:vec4, align:f32, "...")']);
  const actual=execFileSync(process.execPath,[join(ROOT,'wl.mjs'),'docs',JSON.stringify(query)],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(actual),expected);
});

test('read-only discovery stays available on invalid programs and never fetches project text',()=>{
  let reads=0;
  const send=editSession(mem,{readFile:()=>{reads++;throw Error('offline');},semantic:true,compact:true});
  const q={api:['Item','CAPACITY','record'],file:'std/series'};
  const p=send({docs:q}).context;
  assert.deepEqual(p,manual(q));
  assert.equal(p.total,3);
  assert.match(p.sites.at(-1).signature,/^pub fn record\(value:Item\)$/);
  assert.equal(reads,0);
  for(const file of ['../package.json','std/../core','std/rt.wl','./std/core']){
    assert.equal(send({docs:{api:'rect',file}}).context.ok,false);
  }
  for(const api of [[],[''],false,['text',1],'two\nlines'])assert.throws(()=>send({docs:{api}}));
  for(const bad of [{find:'x'},{full:true},{lines:['x',1,1]},{take:0},{offset:-1}]){
    assert.throws(()=>send({docs:{api:'text',...bad}}));
  }
  assert.throws(()=>send({docs:q,text:'bad'}));
  assert.equal(reads,0);
  for(const api of ['put','rec','Record'])assert.equal(manual({api,file:'std/series'}).total,0);
  assert.equal(manual({api:'put',file:'std/rt'}).total,0);
  assert.deepEqual(manual({api:['put','rect','put'],file:'std/rt'}).missing,['put']);
});

test('pagination returns whole source headers and discloses an insufficient budget',()=>{
  const api=['rect','line','radial','circle','curve'],file='std/rt';
  const full=manual({api,file});
  assert.equal(full.total,5);
  const items=[];
  let offset=0;
  do{
    const p=manual({api,file,limit:265,offset});
    assert.ok(p.ok&&JSON.stringify(p).length<=265);
    items.push(...p.sites);
    offset=p.next;
  }while(offset!==undefined);
  assert.deepEqual(items,full.sites);
  const small=manual({api:'rect',file,limit:115});
  assert.ok(small.ok);
  const {required}=small.sites[0];
  assert.ok(required>115);
  assert.deepEqual(manual({api:'rect',file,limit:required}),manual({api:'rect',file}));
  assert.equal(manual({api:'rect',file,limit:4}).ok,false);
});

test('the declaration ends before the body, not at the first brace in the source',()=>{
  const source='pub struct Tone{level:f32=1.0}\npub fn dim(t:Tone=Tone{level:0.5})->Tone{return t}';
  const {defs}=parsedLibrary('std/sample',source);
  assert.equal(declarationHead(source,defs[0]),'pub struct Tone{level:f32=1.0}');
  assert.equal(declarationHead(source,defs[1]),'pub fn dim(t:Tone=Tone{level:0.5})->Tone');
  const item=manual({api:'Plate',file:'std/stock'}).sites[0];
  assert.match(item.signature,/^pub part Plate\(.*\)$/);
  assert.doesNotMatch(item.signature,/\$parent|\bplace\b/);
});

test('the reported argument order is the one enforced by the checker',()=>{
  const call=s=>editSession(mem,{readFile:overlay({'main.wl':'on view(_a){camera{eye:(0,0,4),look:(0,0,0)}\n'+s+'}'})})({}).errors;
  assert.equal(textCall.arity,5);
  assert.equal(printCall.arity,1);
  const typed='text((5,6),14.0,(1,1,1,1),LEFT,"A")';
  assert.equal(call(typed).length,0);
  assert.equal(call('text((5,6),14.0,(1,1,1,1),LEFT,if true {"A"} else {"B"})').length,0);
  const invalid=call('text((5,6),14.0,(1,1,1,1),"A")');
  assert.ok(invalid.some(d=>d.code==='E0221'&&d.msg.includes(textCall.usage)));
  assert.ok(call('text(1.0,14.0,(1,1,1,1),LEFT,"A")').some(d=>d.msg.includes('vec2')));
});
