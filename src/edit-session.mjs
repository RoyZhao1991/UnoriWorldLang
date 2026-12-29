// Match anchors against one snapshot. The text introduced by a preceding
// replacement must never turn into an accidental match for a later one.
import {dirname,resolve} from 'node:path';
import {createCheckSession,defaultRead} from './compile.mjs';

const record=v=>v&&typeof v==='object'&&!Array.isArray(v);

export function replaceAnchors(source,replacements){
  if(!Array.isArray(replacements)||!replacements.length)throw Error('replace needs at least one [before, after] pair');
  const patches=replacements.map((pair,i)=>{
    if(!Array.isArray(pair)||pair.length!==2||pair.some(x=>typeof x!=='string')||!pair[0])
      throw Error('replace['+i+'] needs [nonempty string, replacement string]');
    const [before,after]=pair,start=source.indexOf(before);
    if(start<0)throw Error('replace['+i+'] did not match the current source');
    if(source.indexOf(before,start+1)!==-1)throw Error('replace['+i+'] matched more than once, include adjacent source');
    return {start,end:start+before.length,after,index:i};
  }).sort((a,b)=>a.start-b.start);
  let end=0;
  const parts=[];
  for(const p of patches){
    if(p.start<end)throw Error('replace['+p.index+'] overlaps another change');
    parts.push(source.slice(end,p.start),p.after);
    end=p.end;
  }
  return parts.join('')+source.slice(end);
}

export function editSession(entry,opts={}){
  const edits=new Map(),main=resolve(entry);
  const readFile=path=>edits.get(path)??(opts.readFile??defaultRead)(path);
  const check=createCheckSession(main,{...opts,readFile});
  return edit=>{
    if(record(edit)&&Object.hasOwn(edit,'context')){
      if(Object.keys(edit).length!==1)throw Error('context is read-only, query after editing');
      return check.context(edit.context);
    }
    if(!record(edit)||Object.keys(edit).some(k=>!['file','text','replace'].includes(k))||
      ('file' in edit&&(typeof edit.file!=='string'||!edit.file||!('text' in edit||'replace' in edit)))||
      ('text' in edit&&('replace' in edit||typeof edit.text!=='string'&&edit.text!==null)))
      throw Error('expected {}, {file?, text: string | null} or {file?, replace: [[before, after], ...]}');
    const path=edit.file?resolve(dirname(main),edit.file):main;
    if('replace' in edit)edits.set(path,replaceAnchors(readFile(path),edit.replace));
    else if('text' in edit){
      if(edit.text===null)edits.delete(path);
      else edits.set(path,edit.text);
    }
    return check();
  };
}
