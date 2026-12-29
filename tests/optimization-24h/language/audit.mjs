// One pass per real source file, including the source modules of each work.
// We count syntax, never infer semantic equivalence from repeated spellings.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {archive,base,candidate,declarations,source,stripped} from './source.mjs';

const inventory=JSON.parse(readFileSync(join(archive,'tokens.json')));
assert.equal(inventory.base,base);
const inc=(o,k,n=1)=>o[k]=(o[k]??0)+n;
const add=(m,k,x)=>{if(!m.has(k))m.set(k,[]);m.get(k).push(x);};
const plain=x=>['int','float','bool','color'].includes(x.k)||
  x.k==='un'&&x.op==='-'&&['int','float'].includes(x.a.k);
function walk(x,visit){
  if(!x||typeof x!=='object')return;
  if(Array.isArray(x)){for(const y of x)walk(y,visit);return;}
  if(x.k)visit(x);
  for(const y of Object.values(x))walk(y,visit);
}
// Retain every parsed value except source locations and the fact that an
// annotation was inferred. Maps and sets include presentation units and fields.
const canonical=a=>JSON.stringify(a,(k,v)=>{
  if(v instanceof Set)return [...v];
  if(v instanceof Map)return k==='spans'?[...v.keys()]:[...v];
  if((k.endsWith('sp')||k==='sourceSp')&&Array.isArray(v)&&v.length===3&&v[0]===0)return;
  if(k==='inferred'&&v===true)return;
  return v;
});
const ranks={},totals={},coverage={},modules=new Map();
function audit(row){
  const {path,original}=row,s=source(path,original),ast=declarations(path,s);
  const shorter=stripped(s,ast);
  if(s!==shorter){
    const reparse=declarations(path,shorter);
    assert.equal(reparse.filter(d=>d.tyx?.inferred).length,row.edits,path);
    assert.ok(canonical(ast)===canonical(reparse),path+' parsed values changed');
  }
  const c={files:1,bytes:row.bytes,tokens:row.before,shortenedTokens:row.after,annotations:row.edits};
  const count=(k,n=1)=>inc(c,k,n);
  const rank=(key,n,tag)=>{
    if(!n||row.kind!=='sample')return;
    (ranks[key]??=[]).push({n,path,...tag?{tag}:{}});
  };
  const raw=x=>s.slice(x.sp[1],x.sp[2]);
  const ports=new Map(ast.filter(d=>d.port).map(d=>[d.name,d.port]));
  const calls=new Map(),exprs=new Map(),colours=new Map(),bindings=new Map();
  const funcs=new Map(ast.filter(d=>d.k==='fn'&&!d.part).map(d=>[d.name,d]));
  const states=new Map(ast.filter(d=>d.k==='state').map(d=>[d.name,d]));
  const writers=new Map();
  for(const d of ast){
    const kind=d.port??d.k;
    count('decl.'+kind);
    if(['state','uniform','const'].includes(d.k)){
      count('typedDeclarations');
      if(candidate(d)){
        count('infer.'+kind);
        count('inferType.'+d.tyx.name);
        if(d.pub)count('inferPublic');
      }else count('keptInit.'+d.e.k);
      if(d.domainAttrs)count('domain');
    }
    if(d.k==='use'){
      if(d.path.startsWith('std/')){
        count('stdlibImports');
        if(row.kind==='sample')add(modules,d.path,path);
      }else count('fileImports');
      if(d.options)count('configuredImports');
    }
    if(d.k==='fn'&&d.attrs.equation)count('equations');
    if(d.k==='network')for(const r of d.rows){
      count('network.'+r.kind);
      if(r.kind==='publish'&&ports.get(r.name)==='output')count('publishedPort');
    }
    if(d.k==='on'&&d.name==='key'){
      count('key.'+d.sub);
      const body=d.body.body,z=body[0];
      if(d.sub==='down'&&body.length===1&&z.k==='assign'&&z.op==='='&&z.target.k==='name'){
        const x=z.target.name,expr=z.e;
        if(expr.k==='un'&&expr.op==='!'&&expr.a.k==='name'&&expr.a.name===x&&states.get(x)?.tyx.name==='bool')count('simpleToggle');
      }
    }
    if(d.k==='presentation'){
      if(!d.value){count('externalDeck');continue;}
      for(const [name,def] of Object.entries(d.value.controls??{})){
        count('controlDeclarations');
        if(ports.get(name)==='input')count('controlInput');
        if(def.bind===name)count('sameNameClock');
        if(def.min!==undefined&&def.max!==undefined)count('boundedControl');
      }
      function strings(x){
        if(typeof x==='string'){
          for(const match of x.matchAll(/\b(outputs|values)\.(\w+)/g)){
            const [,scope,name]=match;
            if(ports.get(name)===(scope==='outputs'?'output':'input')){
              count('portTextPaths');add(bindings,name,scope);
            }
          }
        }else if(x&&typeof x==='object'){
          if(x.kind==='control'&&ports.get(x.control)==='input')count('controlNodes');
          if(x.kind==='chart'){count('charts');count('chartEntries',(x.fields??x.series??x.rows??[]).length);}
          if(x.kind==='text'||x.kind==='label')count('textNodes');
          for(const v of Object.values(x))strings(v);
        }
      }
      strings(d.value.chapters);
      continue;
    }
    if(['cinema','universe','cloud'].includes(d.k))continue;
    const ps=(d.params??[]).filter(p=>p.tyx&&!p.name.startsWith('$'));
    count('typedParameters',ps.length);
    const args=new Set(ps.map(p=>p.name));
    for(let i=1;i<ps.length;i++)if(raw(ps[i].tyx)===raw(ps[i-1].tyx))count('adjacentParameterTypes');
    walk(d,x=>{
      if(x.k==='let')count(x.tyx?'localExplicit':'localInferred');
      if(x.k==='emit')count('eventsSent');
      if(x.k==='draw')count(x.bake?'staticPlacement':'dynamicDraw');
      if(x.k==='color'){count('colourLiterals');add(colours,raw(x),1);}
      if(x.k==='bin'&&['+','-','*','/','%'].includes(x.op))count('arithmetic');
      if(x.k==='str'&&Array.isArray(x.parts))count('interpolations',x.parts.filter(p=>p.e).length);
      if(x.k==='assign'&&x.target.k==='name'&&states.has(x.target.name)){
        const name=x.target.name;
        add(writers,name,d);
        if(x.op==='='&&plain(x.e)&&raw(states.get(name).e)===raw(x.e))count('writesMatchingInitial');
      }
      if(x.k==='struct'&&typeof x.name!=='string'&&Array.isArray(x.fields)){
        count('structInitializers');count('structFields',x.fields.length);
        count('sameNameFields',x.fields.filter(f=>f.value.k==='name'&&f.name===f.value.name).length);
      }
      if(x.k!=='call'||!x.f?.sp||!raw(x).endsWith(')'))return;
      count('calls');count('arguments',x.args.length);
      count('forwardedNames',x.args.filter(a=>a.k==='name'&&args.has(a.name)).length);
      const f=x.f.k==='name'?x.f.name:null;
      const v=f?.match(/^vec([234])$/);
      if(v){
        count('vectors');
        if(x.args.length===+v[1]&&x.args.every(a=>plain(a)&&raw(a)===raw(x.args[0])))count('repeatedVectorLiteral');
      }
      if(raw(x).length>=15)add(exprs,raw(x),1);
      if(f&&funcs.has(f)&&x.args.length===funcs.get(f).params.length&&x.args.length)add(calls,f,x.args);
    });
  }
  for(const [name,args] of calls){
    if(args.length<2)continue;
    count('localMultiCall');
    const a=args[0].at(-1);
    if(plain(a)&&args.every(xs=>raw(xs.at(-1))===raw(a))){
      count('optionalTail');count('optionalTailSites',args.length);
      rank('optionalTail',args.length,name+' → '+raw(a));
    }
  }
  for(const [name,uses] of bindings){
    count('boundPorts');
    if(uses.length>1){count('multiBoundPorts');rank('portTextPaths',uses.length,name);}
  }
  for(const [name,sites] of writers){
    const n=new Set(sites).size;
    if(n>1){count('multiWriterNames');rank('multiWriterNames',n,name);}
  }
  for(const [name,sites] of exprs)if(sites.length>1){
    count('duplicateCallGroups');
    count('duplicateCallExtras',sites.length-1);
    rank('duplicateCallRepeats',sites.length,name.slice(0,90));
  }
  for(const uses of colours.values())if(uses.length>1)count('duplicateColourExtras',uses.length-1);
  rank('possibleTypeSites',row.edits);
  rank('tokenSavings',row.before-row.after);
  for(const [k,n] of Object.entries(c)){
    for(const group of ['all',row.kind])inc(totals[group]??={},k,n);
    if(row.kind==='sample'&&n>0)inc(coverage,k);
  }
}
for(const r of inventory.files)audit(r);
for(const key in ranks)ranks[key]=ranks[key].sort((a,b)=>b.n-a.n).slice(0,6);
ranks.stdlib=[...modules].map(([path,files])=>({path,n:new Set(files).size})).sort((a,b)=>b.n-a.n).slice(0,10);
const result={base,totals,coverage,ranks};
const out=join(archive,'syntax.json');
if(process.argv.includes('--record'))writeFileSync(out,JSON.stringify(result,null,2)+'\n');
else assert.deepEqual(result,JSON.parse(readFileSync(out)));
console.log(totals.sample);
