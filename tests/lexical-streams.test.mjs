import assert from 'node:assert/strict';
import {join} from 'node:path';
import test from 'node:test';
import {check} from '../src/check.mjs';
import {defaultRead} from '../src/compile.mjs';
import {Diags} from '../src/diag.mjs';
import {lex} from '../src/lexer.mjs';
import {parse} from '../src/parser.mjs';
import {ROOT} from './util.mjs';

test('operator dispatch preserves maximal munch, including prefixes without a one-character operator',()=>{
  const ops='<<= >>= ... => -> .. == != <= >= && || += -= *= /= <<= >>= << >> + - * / % = < > ! & | ^ ( ) [ ] { } , : ; . @';
  const ds=new Diags();
  const list=lex(ops+' <<=<<<=<... .. .',3,ds);
  assert.deepEqual(ds.list,[]);
  assert.deepEqual(list.filter(t=>t.k==='op').map(t=>t.v),[...ops.split(' '),'<<=','<<','<=','<','...','..','.']);
  const lone=lex('~',3,ds);
  assert.equal(lone[0].k,'nl');
  assert.equal(ds.list[0].code,'E0100');
});

test('whole-file sharing respects file index, content, parse diagnostics and interpolation bounds',()=>{
  const streams=[],text='const a: str = "a {1+2}"';
  const parseFile=(src=text,i=1)=>{
    const d=new Diags(),tree=parse(src,i,d,streams);
    return {tree,issues:d.list.map(({sp,code})=>[sp,code])};
  };
  const a=parseFile(),tokens=streams[1].tokens,b=parseFile();
  assert.deepEqual(a.issues,[]);
  assert.deepEqual(a,b);assert.notEqual(a.tree[0].e,b.tree[0].e);
  assert.equal(streams[1].tokens,tokens);
  assert.equal(a.tree[0].e.parts.length,2);
  assert.equal(parseFile(text,0).tree[0].sp[0],0);
  assert.notEqual(streams[0].tokens,tokens);
  const replace=text.replace('+','-');
  assert.notDeepEqual(parseFile(replace).tree,a.tree);
  assert.equal(streams[1].text,replace);
  for(const invalid of ['const a: i32 = 1bad','const a: i32 = )','const a: str = "a {1bad}"']){
    const first=parseFile(invalid);
    assert.ok(first.issues.length);
    assert.deepEqual(parseFile(invalid),first);
  }
});

test('type checking shares only read-only lexical data across layout passes',()=>{
  for(const path of ['01/01.06','01/01.08','07/mirror-resident','07/mirror-fold']){
    const streams=[];
    const pass=overrides=>{
      const d=new Diags(),p=check(join(ROOT,'acceptance',path+'.wl'),defaultRead,d,overrides,streams);
      assert.deepEqual(d.errors,[]);
      return p;
    };
    const a=pass({});
    for(const {tokens} of streams){
      for(const t of tokens){
        Object.freeze(t.sp);
        if(Array.isArray(t.v))Object.freeze(t.v);
        Object.freeze(t);
      }
      Object.freeze(tokens);
    }
    Object.freeze(streams);
    const b=pass({N_MESH:4,N_BATCH:1});
    assert.notEqual(a.main.decls[0],b.main.decls[0]);
    assert.equal(a.main.decls.length,b.main.decls.length);
  }
});
