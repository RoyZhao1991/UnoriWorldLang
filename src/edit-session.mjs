// Match anchors against one snapshot. The text introduced by a preceding
// replacement must never turn into an accidental match for a later one.
import {dirname,resolve} from 'node:path';
import {createCheckSession,defaultRead} from './compile.mjs';
import {manual} from './manual-query.mjs';
import {revision} from './source-query.mjs';
import {compactPages} from './compact-pages.mjs';

const record=v=>v&&typeof v==='object'&&!Array.isArray(v);

// A line range includes all selected lines but excludes the final line
// ending. A four-coordinate range is half-open, like diagnostics. Both
// refer to the original buffer. Never round an invalid position.
function sourceRanges(source){
  const starts=[0];
  for(let p=source.indexOf('\n');p>=0;p=source.indexOf('\n',p+1))starts.push(p+1);
  const endOf=line=>{
    if(line>starts.length)return;
    if(line===starts.length)return source.length;
    const end=starts[line]-1;
    return source[end-1]==='\r'?end-1:end;
  };
  const firstBreak=source.indexOf('\n');
  const newline=firstBreak>0&&source[firstBreak-1]==='\r'?'\r\n':'\n';
  let segmenter;
  function at(line,col,tag){
    if(line>starts.length)throw Error(tag+' line outside the current source');
    const start=starts[line-1],end=endOf(line),pos=start+col-1;
    if(pos>end)throw Error(tag+' column outside line '+line);
    if(start!==pos&&pos!==end){
      segmenter??=new Intl.Segmenter(undefined,{granularity:'grapheme'});
      const part=segmenter.segment(source.slice(start,end)).containing(col-1);
      if(part.index!==col-1)throw Error(tag+' splits a grapheme on line '+line);
    }
    return pos;
  }
  return (range,value,index)=>{
    const tag='replace['+index+']';
    if(![2,4].includes(range.length)||![...range].every(n=>Number.isSafeInteger(n)&&n>0))
      throw Error(tag+' needs [first,last] or [line,column,endLine,endColumn]');
    const whole=range.length===2;
    const start=at(range[0],whole?1:range[1],tag);
    const end=whole?endOf(range[1]):at(range[2],range[3],tag);
    if(!Number.isSafeInteger(end)||start>end)throw Error(tag+' invalid end position');
    if(typeof value==='string')return {start,end,after:value,index};
    if(!whole||!record(value)||Object.keys(value).some(k=>k!=='wrap'&&k!=='indent')||
      !Array.isArray(value.wrap)||value.wrap.length!==2||![...value.wrap].every(s=>typeof s==='string'&&!/[\r\n]/.test(s))||
      'indent'in value&&(typeof value.indent!=='string'||/[^ \t]/.test(value.indent)))
      throw Error(tag+' needs replacement text or {wrap:[openingLine,closingLine],indent?} for whole lines');
    const [open,close]=value.wrap;
    const text=source.slice(start,end);
    const body=value.indent?text.replace(/(^|\n)(?=[ \t]*[^ \t\r\n])/g,(_,sep)=>sep+value.indent):text;
    return {start,end,after:open+newline+body+newline+close,index};
  };
}

export function replaceAnchors(source,replacements,version){
  if(version!==undefined&&version!==revision(source))throw Error('source changed, refresh the file before editing');
  if(!Array.isArray(replacements)||!replacements.length)throw Error('replace needs at least one [before, after] pair');
  let ranges;
  const patches=replacements.map((pair,i)=>{
    if(Array.isArray(pair)&&pair.length===2&&Array.isArray(pair[0])){
      if(version===undefined)throw Error('replace['+i+'] needs the source version for range edits');
      ranges??=sourceRanges(source);
      return ranges(pair[0],pair[1],i);
    }
    if(!Array.isArray(pair)||pair.length!==2||pair.some(x=>typeof x!=='string')||!pair[0])
      throw Error('replace['+i+'] needs [nonempty string, replacement string]');
    const [before,after]=pair,start=source.indexOf(before);
    if(start<0)throw Error('replace['+i+'] did not match the current source');
    if(source.indexOf(before,start+1)!==-1)throw Error('replace['+i+'] matched more than once, include adjacent source');
    return {start,end:start+before.length,after,index:i};
  }).sort((a,b)=>a.start-b.start);
  let end=0,last=-1;
  const parts=[];
  for(const p of patches){
    if(p.start<end||p.start===last)throw Error('replace['+p.index+'] overlaps another change');
    parts.push(source.slice(end,p.start),p.after);
    end=p.end;last=p.start;
  }
  return parts.join('')+source.slice(end);
}

export function editSession(entry,opts={}){
  const edits=new Map(),main=resolve(entry);
  const readFile=path=>edits.get(path)??(opts.readFile??defaultRead)(path);
  // One dictionary per connection. A manual and an entry file may have
  // the same name, so their version ids must not be issued independently.
  const pages=opts.compact||opts.reuseLines?compactPages(!!opts.reuseLines):undefined;
  const check=createCheckSession(main,{...opts,readFile,sourcePages:pages});
  // Prepare replacements against the same set of overlays. No reader or
  // incremental check may observe half of an interface change.
  function prepare(edit,pending){
    if(!record(edit)||Object.keys(edit).some(k=>!['file','text','replace','version'].includes(k))||
      !('text'in edit||'replace'in edit)||
      ('version'in edit&&(typeof edit.version!=='string'||!edit.version))||
      ('file'in edit&&(typeof edit.file!=='string'||!edit.file))||
      ('text'in edit&&('replace'in edit||typeof edit.text!=='string'&&edit.text!==null)))
      throw Error('expected {}, {file?, text: string | null} or {file?, replace: [[before, after], ...]}');
    const path=edit.file?resolve(dirname(main),edit.file):main;
    if(pending.has(path))throw Error('duplicate file, combine its replacements in one edit');
    const source='replace'in edit||'version'in edit?readFile(path):undefined;
    if('replace'in edit)pending.set(path,replaceAnchors(source,edit.replace,edit.version));
    else{
      if('version'in edit&&edit.version!==revision(source))throw Error('source changed, refresh the file before editing');
      pending.set(path,edit.text);
    }
  }
  return edit=>{
    if(record(edit)&&Object.hasOwn(edit,'docs')){
      if(Object.keys(edit).length!==1)throw Error('docs is read-only, query after editing');
      return {context:manual(edit.docs,pages)};
    }
    if(record(edit)&&('find'in edit||'lines'in edit))return check.context(edit);
    if(record(edit)&&Object.hasOwn(edit,'context')){
      if(Object.keys(edit).length!==1)throw Error('context is read-only, query after editing');
      return check.context(edit.context);
    }
    if(record(edit)&&Object.keys(edit).length===0)return check();
    const pending=new Map();
    if(record(edit)&&Object.hasOwn(edit,'edits')){
      if(Object.keys(edit).length!==1||!Array.isArray(edit.edits)||!edit.edits.length)
        throw Error('edits needs a nonempty list of file changes');
      for(const [i,item] of edit.edits.entries()){
        try{prepare(item,pending);}
        catch(e){throw Error('edits['+i+'] '+e.message,{cause:e});}
      }
    }else prepare(edit,pending);
    for(const [path,text] of pending){
      if(text===null)edits.delete(path);
      else edits.set(path,text);
    }
    return check();
  };
}
