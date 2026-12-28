// Only the checker can authorize an exact edit. Never apply general
// suggestions (e.g. vector broadcast), even when a candidate type-checks.
import {readFileSync,writeFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {checkOnly,defaultRead} from './compile.mjs';

export function repair(file,output){
  const entry=resolve(file),out=output&&resolve(output);
  if(!entry.endsWith('.wl'))throw Error('Expected a .wl entry file');
  if(out&&(!out.endsWith('.wl')||out===entry||dirname(out)!==dirname(entry)))
    throw Error('Output must be a new adjacent .wl file to preserve imports');
  const bytes=readFileSync(entry),source=bytes.toString('utf8');
  if(!Buffer.from(source).equals(bytes))throw Error('Expected UTF-8 source');
  const check=(path,text)=>checkOnly(path,{readFile:p=>p===path?text:defaultRead(p)});
  const before=check(entry,source);
  const result={status:'manual',diagnostics:before.json()};
  const edits=before.errors.sort((a,b)=>a.sp[1]-b.sp[1]);
  if(!edits.length)return {...result,status:'clean'};
  let cursor=0,text='';
  for(const {code,sp:[index,start,end],suggestion:edit} of edits){
    if(code!=='E0260'||edit?.kind!=='exact-count'||
      resolve(before.files[index].path)!==entry||start<cursor||
      source.slice(start,end)!==edit.original)return result;
    text+=source.slice(cursor,start)+edit.replacement;
    cursor=end;
  }
  text+=source.slice(cursor);
  // Recheck the entire candidate in its target location. A corrected
  // literal can expose an unmet dependency that requires an author choice.
  const after=check(out||entry,text);
  result.recheck=after.json();
  if(after.errors.length)return result;
  if(out){
    if(!readFileSync(entry).equals(bytes))throw Error('Source changed during repair');
    writeFileSync(out,text,{flag:'wx'});
  }
  return {...result,status:out?'written':'preview',count:edits.length,...(out&&{output:out})};
}
