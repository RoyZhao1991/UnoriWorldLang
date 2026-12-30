import assert from 'node:assert/strict';
import test from 'node:test';
import {manual} from '../src/manual-query.mjs';
import {mathNames,mathSignature} from '../src/math-calls.mjs';
import {editSession} from '../src/edit-session.mjs';
import {diagnose,VIEW,mem} from './util.mjs';

const terms='abs floor ceil round trunc sqrt fract sign saturate sin cos tan asin acos atan exp exp2 log log2 min max step pow atan2 clamp mix smoothstep dot length distance normalize cross reflect bits from_bits'.split(' ');
const values={i32:'1',f32:'1.0',bool:'true',vec2:'vec2(1.0)',vec3:'vec3(1.0)',vec4:'vec4(1.0)',quat:'quat(0.0,0.0,0.0,1.0)'};
function resolve(sig,types){
  const [,args,ret,domain]=sig.match(/^\w+\((.*?)\)->(\w+)(?: where T=([\w|]+))?$/);
  const params=args.split(', ');
  if(params.length!==types.length)return;
  for(const t of domain?.split('|')??['']){
    if(params.every((p,i)=>p.replaceAll('T',t).split('|').includes(types[i])))
      return ret==='T'?t:ret;
  }
}

test('math signatures support direct lookup and sessions even before there is a program',()=>{
  assert.deepEqual(mathNames,terms);
  const q={file:'intrinsic',api:['round','mix','from_bits','cross','length','smoothstep','round','unavailable']};
  const m=manual(q);
  assert.deepEqual(m.missing,['unavailable']);
  assert.deepEqual(m.sites.map(x=>x.signature),[
    'round(T)->T where T=f32|vec2|vec3|vec4',
    'mix(T, T, T|f32)->T where T=f32|vec2|vec3|vec4',
    'from_bits(i32)->f32','cross(vec3, vec3)->vec3',
    'length(T)->f32 where T=vec2|vec3|vec4',
    'smoothstep(f32, f32, T)->T where T=f32|vec2|vec3|vec4'
  ]);
  assert.deepEqual(editSession(mem,{readFile:()=>assert.fail('read user program')})({docs:q}).context,m);
  assert.equal(manual({api:'round',file:'std/rt'}).sites.length,0);
  assert.equal(mathSignature('constructor'),undefined);
  assert.equal(mathSignature('__proto__'),undefined);
});

test('all documented type alternatives agree with accepted and rejected calls',()=>{
  const list=manual({api:terms,file:'intrinsic',limit:65536});
  assert.equal(list.sites.length,terms.length);
  // Interpret the public strings, independent of the type checker's dispatch.
  let accepted=0,rejected=0;
  const group=[];
  const verify=()=>{
    const source=group.map(({call,type},i)=>
      type?'fn testCase'+i+'()->'+type+'{return '+call+'}':
        'fn testCase'+i+'(){let _unused='+call+'}').join('\n');
    const errors=diagnose(source+VIEW).filter(d=>d.severity==='error');
    assert.ok(errors.every(d=>['E0217','E0203','E0221'].includes(d.code)),JSON.stringify(errors.slice(0,2)));
    const failed=new Set(errors.map(d=>d.line));
    for(const [i,v] of group.entries()){
      assert.equal(!failed.has(i+1),!!v.type,JSON.stringify([v,errors.filter(d=>d.line===i+1)]));
      if(v.type)accepted++;else rejected++;
    }
    group.length=0;
  };
  for(const {signature,at:[,name]} of list.sites){
    const n=signature.slice(signature.indexOf('(')+1,signature.indexOf(')')).split(', ').length;
    const attempt=args=>{
      group.push({call:name+'('+args.map(k=>values[k]).join(',')+')',type:resolve(signature,args)});
      if(group.length===128)verify();
    };
    const product=args=>{
      if(args.length===n)return attempt(args);
      for(const k of Object.keys(values))product([...args,k]);
    };
    product([]);
    attempt([]);
    attempt(Array(n+1).fill('f32'));
  }
  if(group.length)verify();
  assert.deepEqual([accepted,rejected],[134,1567]);
});
