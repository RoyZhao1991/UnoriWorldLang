// Authored alternatives to frozen sources. Measurement includes the cost of
// adoption, and counts subsequent edits against their own matched baseline.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {measure} from '../trials/token-diff.mjs';
import {fileURLToPath} from 'node:url';
import {root,sha,base,source} from './source.mjs';
import {logs,source as submitted} from '../trials/records.mjs';
import {schedule} from '../trials/oracle.mjs';
import {compile,defaultRead} from '../../../src/compile.mjs';
import {instantiate} from '../../../wl.mjs';
import {ports} from '../../../runtime/ports.js';
import {build,run} from '../../util.mjs';

const out=fileURLToPath(new URL('../../../evidence/optimization-24h/language/rows.json',import.meta.url));
const orbit='examples/orbit-domains/world/main.wl',mechanism='examples/mechanism/main.wl',library='lib/finishes.wl';
const blind=logs().find(r=>r.id==='03'&&r.side==='world');
const original=submitted(blind.rows.at(-1))['main.wl'];
const opt={portable:true};
function replace(text,old,value){
  assert.equal(text.split(old).length,2,old);
  return text.replace(old,()=>value);
}
const coats=[
  ['靛蓝','0.035,0.062,0.11','0.34','75.0'],
  ['青瓷','0.08,0.32,0.26','0.58','110.0'],
  ['赤铜','0.52,0.19,0.072','0.73','150.0'],
  ['琥珀','0.35,0.23,0.1','0.75','160.0']
];
const item='let item=palette[clamp(if finish>=len(palette){0}else{finish},0,len(palette)-1)]';
export function coating(n){
  const values=coats.slice(0,n),names=values.map(x=>JSON.stringify(x[0])).join(',');
  let branches=original;
  if(n>3){
    branches=replace(branches,'"赤铜")','"赤铜","琥珀")');
    branches=replace(branches,'        shine=150.0\n      }',`        shine=150.0
      }else if finish==3 {
        albedo=vec3(0.35,0.23,0.1)
        gloss=0.75
        shine=160.0
      }`);
  }
  const struct='struct Coat{base:vec3,gloss:f32,shine:f32}\n';
  const declaration=compact=>struct+'const palette:[Coat'+(compact?'':';'+n)+']=[\n'+
    values.map(([name,rgb,g,s])=>compact?'  "'+name+'":(vec3('+rgb+'),'+g+','+s+'),\n':
      '  Coat{base:vec3('+rgb+'),gloss:'+g+',shine:'+s+'},\n').join('')+']\n';
  const migrate=compact=>replace(branches,'@choices('+names+')',declaration(compact)+'@choices('+(compact?'palette.labels':names)+')')
    .replace(/    var albedo=vec3\(0\.035,[\s\S]*?      let r=length\(p\.xz\)/,`    var albedo=vec3(0.0)
    var gloss=0.0
    var shine=75.0
    if hit.y<0.0 {
      `+item+`
      albedo=item.base
      gloss=item.gloss
      shine=item.shine
      let r=length(p.xz)`);
  // Test the same selection expression on CPU, including the previous
  // first-coating fallback outside the declared state domain.
  const probe=run(declaration(true)+`state finish=-2
state rgb=vec3(0.0)
state g=0.0
state s=0.0
on tick(dt){`+item+`;rgb=item.base;g=item.gloss;s=item.shine;finish+=1}`,0);
  for(let i=-2;i<n+2;i++){
    probe.tick();
    const [,rgb,g,s]=values[i]??values[0];
    assert.deepEqual(probe.state('main.rgb'),rgb.split(',').map(Math.fround));
    assert.equal(probe.state('main.g'),Math.fround(g));assert.equal(probe.state('main.s'),Math.fround(s));
  }
  return {branches,named:migrate(false),rows:migrate(true)};
}
function columns(text,names){
  const lines=names.map(name=>text.match(new RegExp('^const '+name+':.*$','m'))[0]);
  const entries=lines.map(line=>line.split('=[')[1].slice(0,-1).split(','));
  return {lines:lines.join('\n'),rows:entries[0].map((_,i)=>entries.map(values=>values[i]))};
}
function records(type,fields,name,rows,named){
  const keys=fields.split(',').map(f=>f.split(':')[0]);
  const header='struct '+type+'{'+fields+'}\nconst '+name+':['+type+(named?';'+rows.length:'')+']=[\n';
  return header+rows.map(r=>named?'  '+type+'{'+r.map((v,i)=>keys[i]+':'+v).join(',')+'},\n':
    '  ('+r.join(',')+'),\n').join('')+']';
}
export function metals(n){
  let text=source(mechanism);
  if(n===4){
    text=replace(text,'finish:{min:0,max:2,choices:[0,1,2]}','finish:{min:0,max:3,choices:[0,1,2,3]}');
    for(const [name,value] of [['METALS','#808080'],['DENSITY','4550.0'],['E','0.25']]){
      const line=text.match(new RegExp('^const '+name+':.*$','m'))[0];
      text=replace(text,line,line.replace(';3]',';4]').slice(0,-1)+','+value+']');
    }
    text=text.replaceAll('clamp(finish,0,2)','clamp(finish,0,3)');
  }
  const table=columns(text,['METALS','DENSITY','E']);
  const migrate=named=>replace(text,table.lines,records('Metal','color:vec3,density:f32,bounce:f32','metals',table.rows,named))
    .replace('let mode=clamp(finish,0,'+(n-1)+')','let metal=metals[clamp(finish,0,len(metals)-1)]')
    .replace('DENSITY[mode]','metal.density').replace('E[mode]','metal.bounce')
    .replace('METALS[clamp(finish,0,'+(n-1)+')]','metals[clamp(finish,0,len(metals)-1)].color');
  return {columns:text,named:migrate(true),rows:migrate(false)};
}
function response(added){
  let text=source(library);
  if(added){
    text=replace(text,'pub const EMISSIVE:i32=14','pub const EMISSIVE:i32=14\npub const SAMPLE:i32=15');
    for(const [name,value] of [['DENSITY','1830.0'],['GRIP','0.43'],['BOUNCE','0.35'],['DRAG','0.45']]){
      const line=text.match(new RegExp('^const '+name+':.*$','m'))[0];
      text=replace(text,line,line.replace(';15]',';16]').slice(0,-1)+','+value+']');
    }
    text=replace(text,'let i=clamp(kind,0,14)','let i=clamp(kind,0,15)');
  }
  const table=columns(text,['DENSITY','GRIP','BOUNCE','DRAG']);
  const migrate=named=>replace(text,table.lines,records('Properties','density:f32,grip:f32,bounce:f32,drag:f32','properties',table.rows,named))
    .replace(/let i=clamp\(kind,0,1[45]\)/,'let p=properties[clamp(kind,0,len(properties)-1)]')
    .replace('DENSITY[i]','p.density').replace('GRIP[i]','p.grip').replace('BOUNCE[i]','p.bounce').replace('DRAG[i]','p.drag');
  return {columns:text,named:migrate(true),rows:migrate(false)};
}
const reader=`use materials from "std/finishes"
state kind=-2
output result=vec4(0.0)
on tick(dt){
  let p=materials.measured(kind,if kind%2==0{0.013}else{-0.5})
  result=vec4(p.mass,p.friction,p.restitution,p.drag)
  kind+=1
}`;
function compiled(path,text){
  if(path===library)return build(reader,opt,{
    [fileURLToPath(new URL('../../../lib/finishes.wl',import.meta.url))]:text});
  const file=join(root,path);
  return compile(file,{...opt,readFile:p=>p===file?text:defaultRead(p)});
}
function replay(path,variants,n){
  const entries=Object.entries(variants).map(([label,text])=>{
    const c=compiled(path,text),p=instantiate(c);
    assert.equal(c.diags.errors.length,0);
    p.init();return {label,c,p,io:ports(p)};
  });
  const first=entries[0];
  const keys=path===orbit?schedule('03'):Array(path===mechanism?96:21).fill('');
  let choice=0,trace='';
  for(const [j,key] of keys.entries()){
    if(key==='KeyP')choice=(choice+1)%n;
    const outputs=entries.map(({p,io})=>{
      if(key){p.key(key,1);p.key(key,0);}
      if(path===mechanism)io.api.write({finish:j%(n+2)-1,rpm:10+j%40,explode:j%9/8});
      p.tick();p.view((j%5)/5,j%2?390:1280,j%2?844:720);
      if(path===orbit)assert.equal(p.state('main.coating'),choice);
      if(path===mechanism){
        const density=[7850,8960,2700,4550][Math.min(n-1,Math.max(0,j%(n+2)-1))];
        assert.equal(p.state('main.massKg'),Math.fround(density*Math.fround(.000195)));
      }
      if(path===library&&j===17&&n===16)assert.equal(p.state('main.result')[1],Math.fround(.43));
      const {addr,words}=p.meta.layout.uniforms;
      const state=Object.values(p.meta.state).map(s=>p.i32.slice(s.addr>>2,(s.addr>>2)+s.words));
      return {state,uniforms:p.i32.slice(addr>>2,(addr>>2)+words),commands:p.drain()};
    });
    for(const o of outputs.slice(1))assert.deepEqual(o,outputs[0]);
    trace+=sha(JSON.stringify(outputs[0]));
  }
  const [a,b]=entries.slice(-2);
  assert.equal(sha(a.c.wgsl),sha(b.c.wgsl));
  if(path!==orbit)assert.equal(sha(first.c.wgsl),sha(b.c.wgsl));
  for(const {c} of entries)assert.deepEqual(c.meta.presentation,first.c.meta.presentation);
  return {steps:keys.length,trace:sha(trace),variants:Object.fromEntries(entries.map(({label,c})=>[label,
    {wasmBytes:c.wasm.length,shader:sha(c.wgsl),uniformWords:c.meta.layout.uniforms.words}]))};
}
function cost(path,before,after){
  return {...measure({[path]:before},{[path]:after}),from:sha(before),to:sha(after)};
}
export function sample(path,n,before,after){
  const input=source(path),initial={},extension={};
  for(const key of Object.keys(before)){
    const a=before[key],b=after[key];
    initial[key]=cost(path,input,a);
    extension[key]=cost(path,a,b);
  }
  return {path,initial,extension,replay:[replay(path,before,n),replay(path,after,n+1)]};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const cases=[
    sample(orbit,3,coating(3),coating(4)),
    sample(mechanism,3,metals(3),metals(4)),
    sample(library,15,response(false),response(true))
  ];
  const record={base,encoding:'o200k_base',method:'Paired source edits. Initial cost vs frozen example, extension vs its matching variant. CPU state, uniforms, commands and named vs compact WGSL only. No model-token, pixel or frame-time claim.',cases};
  if(process.argv.includes('--record')){
    mkdirSync(dirname(out),{recursive:true});writeFileSync(out,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
  }else if(!process.argv.includes('--preview'))assert.deepEqual(record,JSON.parse(readFileSync(out)));
  for(const {path,initial,extension,replay} of cases){
    console.log(path,replay.map(x=>x.steps));
    for(const [name,a] of Object.entries(initial)){
      const b=extension[name];console.log(name,[a.full,a.added,a.deleted,a.hunks],[b.full,b.added,b.deleted,b.hunks]);
    }
  }
}
