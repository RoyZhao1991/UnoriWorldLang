import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {editSession} from '../src/edit-session.mjs';
import {examples,manual} from '../src/manual-query.mjs';
import {instantiate} from '../wl.mjs';
import {mem,ROOT,src,VIEW} from './util.mjs';

function program(code,opt=true){
  const source=code+(/\bon view\s*\(/.test(code)?'':VIEW);
  const c=compile(mem,{...src(source),opt});
  assert.deepEqual(c.diags.json().filter(x=>x.severity==='error'),[],code);
  const p=instantiate(c);
  p.init();
  return p;
}

test('each indexed block is checked code and its location is a line in the published manual',()=>{
  const all=new Set();
  for(const {keys,at:[name,line],code} of examples()){
    assert.ok(['LANGUAGE.md','EQUATION.zh-CN.md'].includes(name));
    const lines=readFileSync(join(ROOT,'docs',name),'utf8').split(/\r?\n/);
    const body=code.split('\n');
    assert.deepEqual(lines.slice(line-1,line-1+body.length),body);
    assert.equal(lines[line-2],'```wl');
    assert.equal(lines[line-1+body.length],'```');
    for(const k of keys){
      assert.ok(!all.has(k),'duplicate index term '+k);
      all.add(k);
      assert.ok(code.includes(k),'missing example term '+k);
    }
    for(const opt of [false,true]){
      const p=program(code,opt);
      p.tick();
    }
  }
  for(const k of ['@keys','.keys','@choices','for','@equation','network','.initial','restore','uniform'])
    assert.ok(all.has(k));
});

test('one mixed lookup combines library, intrinsic and syntax with explicit gaps',()=>{
  const lookup=['round(','round','for ','CENTER','rect','@keys(','@keys','.label','notFound','center','For'];
  const result=manual({lookup});
  assert.equal(result.next,undefined);
  assert.deepEqual(result.missing,['notFound','center','For']);
  const api=manual({api:['round','CENTER','rect']});
  assert.deepEqual(result.sites.filter(s=>s.role!=='example'),api.sites);
  const blocks=result.sites.filter(s=>s.role==='example');
  assert.deepEqual(blocks.map(s=>s.matched),[['for'],['@keys','.label']]);
  assert.ok(blocks.every(s=>!s.signature&&s.code));
  assert.deepEqual(manual({api:'for'}).missing,['for']);
  assert.deepEqual(manual({lookup:['../../../README.md','toString','__proto__','round((']}).missing,
    ['../../../README.md','toString','__proto__','round((']);
  const cli=execFileSync(process.execPath,[join(ROOT,'wl.mjs'),'docs',JSON.stringify({lookup})],{encoding:'utf8'});
  assert.deepEqual(JSON.parse(cli),result);
});

test('sessions query examples without loading the user program, even for a bad request',()=>{
  const send=editSession(mem,{compact:true,readFile:()=>assert.fail('read user project')});
  const docs={lookup:['on key','restore','@reset','@equation','network']};
  assert.deepEqual(send({docs}).context,manual(docs));
  assert.throws(()=>send({docs,text:'state b=1'}));
  for(const lookup of [true,{},[],['ok',''],['bad\nrequest'],[null],null])
    assert.throws(()=>manual({lookup}));
  for(const extra of [{api:'for'},{file:'LANGUAGE.md'},{find:'for'},{lines:['LANGUAGE.md',1,3]},
      {take:0},{limit:0},{offset:-1},{full:true},{open:[1]}])
    assert.throws(()=>manual({lookup:'for',...extra}));
});

test('a mixed query never cuts declarations or a block, including at the exact page budget',()=>{
  const lookup=['round','exp2','@keys','@range','std/series','if','len','network','rect','unknown'];
  const complete=manual({lookup,limit:65536});
  const sites=[];
  let offset=0;
  do{
    const p=manual({lookup,limit:260,offset,take:2});
    assert.ok(p.ok&&JSON.stringify(p).length<=260&&p.sites.length);
    assert.equal(p.total,complete.total);assert.deepEqual(p.missing,['unknown']);
    for(const [i,s] of p.sites.entries()){
      let row=s;
      if(row.required){
        const expanded=manual({lookup,limit:s.required,offset:offset+i,take:1});
        assert.equal(expanded.ok,true);
        assert.equal(JSON.stringify(expanded).length,s.required);
        row=expanded.sites[0];
      }
      sites.push(row);
    }
    offset=p.next;
  }while(offset!=null);
  assert.deepEqual(sites,complete.sites);
  assert.equal(manual({lookup,limit:5}).ok,false);
});
