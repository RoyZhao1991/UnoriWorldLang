import {readdirSync,readFileSync} from 'node:fs';
import {parse} from './parser.mjs';
import {Diags} from './diag.mjs';
import {sourceQuery,page} from './source-query.mjs';
import {textCall,printCall} from './format-calls.mjs';
import {mathSignature} from './math-calls.mjs';

const library=new URL('../lib/',import.meta.url);
export function parsedLibrary(id,text){
  const diags=new Diags();
  const defs=parse(text,diags.addFile(id,text),diags);
  if(diags.errors.length)throw Error(diags.render());
  return {defs,diags};
}

// Source headers only. Function defaults may themselves contain braces.
// A struct is its fields, a part's synthetic parent is not an argument.
export function declarationHead(text,d){
  const end=d.body?.sp?.[1]??d.sp[2];
  const head=text.slice(d.sp[1],end).trim();
  return d.k==='material'?head.replace(/\{\s*$/,'').trimEnd():head;
}

// This is independent of the active project and its errors. A request
// selects exports by exact name. Only installed library files are opened.
export function libraryApi({api,...options}){
  if(Object.keys(options).some(k=>!['file','offset','take','limit'].includes(k)))
    throw Error('expected {api: name or list, file?, offset?, take?, limit?}');
  const q=sourceQuery({find:api,...options});
  const {records,found}=libraryRecords(q.terms,q.file);
  if(!records)return {ok:false,reason:'unknown library module'};
  const missing=q.terms.filter(t=>!found.has(t));
  return page(q,missing.length?{ok:true,missing}:{ok:true},records,r=>r);
}

// Collect once, before pagination. A combined lookup can then add language
// examples without changing what the original API-only query returns.
export function libraryRecords(terms,file){
  const names=new Set(terms),found=new Set(),records=[];
  if(!names.size)return {found,records};
  const files=readdirSync(library,{withFileTypes:true})
    .filter(f=>f.isFile()&&f.name.endsWith('.wl')).map(f=>f.name).sort();
  const modules=files.map(f=>'std/'+f.slice(0,-3));
  if(file&&file!=='intrinsic'&&!modules.includes(file))return {};
  if(!file||file==='intrinsic'){
    for(const [name,{signature}] of [['print',printCall],['text',textCall]])if(names.has(name)){
      found.add(name);
      records.push({role:'intrinsic',at:['intrinsic',name],signature});
    }
    for(const name of names){
      const signature=mathSignature(name);
      if(!signature)continue;
      found.add(name);
      records.push({role:'intrinsic',at:['intrinsic',name],signature});
    }
  }
  for(const [i,id] of modules.entries()){
    if(file&&file!==id)continue;
    const source=readFileSync(new URL(files[i],library),'utf8');
    if(!terms.some(t=>source.includes(t)))continue;
    const {defs,diags}=parsedLibrary(id,source);
    const role=id==='std/rt'||id==='std/core'?'implicit':'import';
    for(const d of defs)if(d.pub&&names.has(d.name)){
      found.add(d.name);
      records.push({role,at:[id,diags.pos(d.nsp).line],signature:declarationHead(source,d)});
    }
  }
  return {found,records};
}
