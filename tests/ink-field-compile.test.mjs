import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {instantiate} from '../wl.mjs';
import {InkFieldSpan} from '../runtime/render.js';
import {mem,src,diagnose,VIEW} from './util.mjs';

const story=`presentation {chapters:[{id:"c",title:"C",nodes:[
  {id:"copy",kind:"text",rich:[{id:"shape",text:"形"},{id:"number",text:"35"}]}
]}]}`;
const scene=(opts,tail='')=>`imprint ink[4] from "copy.shape" ${opts}
${story}
${tail}`;
function build(text,release=false){
  const c=compile(mem,{...src(text),portable:true,verify:validate,release});
  assert.deepEqual(c.diags.json(),[]);
  assert.ok(c.proof.ok);
  return c;
}

test('square imprint fields have their own bounded, read-only view storage and preserve simulation hashes',()=>{
  const c=build(scene('fit morph 480ms profile field SIDE * 2',`
const SIDE:i32=384
uniform sample:vec4=vec4(0.0)
on view(_a){sample=ink_field[768*768-1]}
`));
  const [b]=c.meta.imprints;
  const {field,profile}=b.addresses;
  assert.equal(b.field,768);
  assert.ok(b.profile&&b.placement&&b.morph);
  assert.ok(field>=profile+16*b.count);
  assert.ok(field+16*b.field*b.field<=c.meta.stateRange[0]);
  assert.equal(c.meta.fields,undefined); // no GPU reader
  const p=instantiate(c);p.init();
  const initial=p.hash(),expected=[-1,1,-0.03125,0.5];
  p.f32.set(expected,field/4+4*(b.field*b.field-1));
  p.view(0,1280,720);
  const at=c.prog.uniforms.find(u=>u.name==='sample').addr/4;
  assert.deepEqual([...p.f32.subarray(at,at+4)],expected);
  assert.equal(p.hash(),initial);
});

test('state and imprint fields share a single grid binding, including reflected surfaces and varying readers',()=>{
  const text=`use s from "std/stock"
cinema {reflection:1.0,rayMaterials:true}
state history:[vec4;6]=[vec4(0.0);6]
imprint ink[4] from "copy.shape" field 7
imprint count[8] from "copy.number" profile field 5
${story}
fn tap(uv:vec2)->vec4{return sample_field(ink_field,7,uv)}
material Paint {
  varying(v){return tap(v.uv)}
  surface(f){
    let a=tap(f.uv)+sample_field(history,3,f.uv)+sample_field(count_field,5,f.uv)
    return Surface{normal:f.normal,albedo:a.xyz+f.attr.xyz}
  }
}
world{place s.Panel with Paint at Transform{}}`+VIEW;
  for(const release of [false,true]){
    const c=build(text,release),{meta:m}=c;
    assert.equal(m.fields.length,3);
    let offset=0;
    for(const entry of m.fields){
      assert.equal(entry.base,offset);
      offset+=entry.words/4;
      if(entry.imprint){
        const match=m.imprints.find(b=>b.addresses.field===entry.addr);
        assert.ok(match);
        assert.equal(entry.words,4*match.field**2);
      }else assert.equal(entry.words,24);
    }
    assert.equal(offset,7*7+5*5+6);
    assert.equal(m.fields.filter(x=>x.imprint).length,2);
    assert.deepEqual(m.rayFields.toSorted((a,b)=>a-b),m.fields.map(x=>x.base));
    assert.deepEqual(m.rayDeform.fields,[m.fields.find(f=>f.addr===m.imprints[0].addresses.field).base]);
    const html=webPage(c);
    assert.match(html,/new InkFieldSpan\(prog\)/);
    assert.ok(!html.includes('inkupload:'));
    const input=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
    const check=spawnSync(process.execPath,['--check','--input-type=module'],{input,encoding:'utf8'});
    assert.equal(check.status,0,check.stderr.slice(-400));
  }
});

test('unused grids and ordinary state grids omit the imprint upload path',()=>{
  for(const text of [scene('field 16'),scene('profile'),`state cells:[vec4;4]=[vec4(1.0);4]
sky(d){return sample_field(cells,2,d.xy).xyz}`+VIEW]){
    assert.doesNotMatch(webPage(build(text)),/InkFieldSpan|inkupload:/);
  }
});

test('field declarations reject invalid sizes, over-budget allocations, illegal readers and width aliases',()=>{
  const read=expr=>'sky(d){return '+expr+'.xyz}'+VIEW;
  for(const [opts,tail,code] of [
    ['field 1','','E0470'],['field -7','','E0470'],['field 2049','','E0470'],
    ['field 3.0','','E0203'],['field size','state size:i32=8','E0470'],
    ['field 2048','imprint next[4] from "copy.number" field 2','E0470'],
    ['field 7','state ink_field:i32=0','E0202'],
    ['field 4','on view(_a){ink_field[0]=vec4(0.0)}','E0226'],
    ['field 4','on tick(_dt){let _x=ink_field[0]}','E0240'],
    ['field 4','on view(_a){let _x=ink_field[16]}','E0216'],
    ['field 4',read('sample_field(ink_field,2,d.xy)'),'E0233'],
    ['field 4','on view(_a){let _x=sample_field(ink_field,4,vec2(0.0))}','E0240'],
    ['profile',read('sample_field(ink_profile,2,d.xy)'),'E0233'],
    ['field 4',read('sample_field(ink,2,d.xy)'),'E0233'],
    ['field 4 profile','','E0110'],['field 4 field 4','','E0110']
  ]){
    const errors=diagnose(scene(opts,tail));
    assert.ok(errors.some(d=>d.code===code),JSON.stringify({opts,tail,errors}));
  }
});

test('uploads follow field byte addresses, clearing, restore and device replacement without scanning clean fields',()=>{
  const words=16,start=3,addr=start*4,src=new Int32Array(start+words+7);
  src.set([1,2,3,4],start);
  const prog={inkVersions:new Map([[addr,1]])};
  const span=new InkFieldSpan(prog);
  assert.ok(span.update(src,start,words));
  assert.equal(span.first,0);assert.equal(span.length,words);
  assert.equal(span.data.buffer,src.buffer);
  assert.deepEqual(span.data,src.slice(start,start+words));
  const inaccessible=new Proxy(src,{get(){throw Error('unchanged field was touched');}});
  prog.inkVersions.set(addr+4*words,2);
  assert.equal(span.update(inaccessible,start,words),false);
  src.fill(0);
  prog.inkVersions.set(addr,2);
  assert.ok(span.update(src,start,words));
  assert.ok(span.data.every(x=>x===0));
  prog.inkVersions=new Map([[addr,2]]);
  src[start]=123;
  assert.ok(span.update(src,start,words));
  assert.equal(span.data[0],123);
  const rebuilt=new InkFieldSpan(prog);
  assert.ok(rebuilt.update(src,start,words));
  assert.equal(rebuilt.data[0],123);
  delete prog.inkVersions;
  assert.ok(rebuilt.update(src,start,words));
  assert.equal(rebuilt.update(src,start,words),false);
  src[start+2]=6;
  assert.ok(rebuilt.update(src,start,words));
  assert.equal(rebuilt.first,2);assert.equal(rebuilt.length,1);
});
