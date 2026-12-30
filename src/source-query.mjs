// Literal discovery on a supplied set of texts. Query parameters never open
// files. Coordinates use the same one-based UTF-16 columns as diagnostics.
import {createHash} from 'node:crypto';
import {outlineRecords,foldCost} from './source-outline.mjs';

const positive=n=>Number.isSafeInteger(n)&&n>=1;
const singleLine=s=>typeof s==='string'&&s.length>0&&!/[\r\n]/.test(s)&&s.isWellFormed();
export function sourceQuery(q,around,authored=false){
  const {find,lines,limit=2600,offset=0,file,take=Number.MAX_SAFE_INTEGER,full=false}=q;
  const bad=()=>{throw Error('expected {find: literal or list, file?, around?} or {lines:[file,first,last]}, with optional limit and offset');};
  if(!positive(limit)||!Number.isSafeInteger(offset)||offset<0||!positive(take)||typeof full!=='boolean')bad();
  if(lines!==undefined){
    const {outline,open,version}=q;
    if(Object.keys(q).some(k=>!['lines','limit','offset','take','full'].includes(k)&&
       !(authored&&['outline','open','version'].includes(k)))||
      !Array.isArray(lines)||lines.length!==3||!singleLine(lines[0])||!positive(lines[1])||
      !positive(lines[2])||lines[1]>lines[2])bad();
    if(outline!==undefined&&outline!==true||open!==undefined&&
       (!outline||!Array.isArray(open)||![...open].every(positive))||
       version!==undefined&&!singleLine(version))
      throw Error('expected outline:true, optional open:[line,...] and a source version');
    if(outline&&offset&&!version)throw Error('outline continuation needs the source version');
    return {file:lines[0],first:lines[1],last:lines[2],limit,offset,take,full,
      ...(outline&&{outline,...(open&&{open})}),...(version&&{version})};
  }
  const terms=Array.isArray(find)?find:[find];
  if(Object.keys(q).some(k=>!['find','file','around','limit','offset','take','full'].includes(k))||
     !terms.length||!terms.every(singleLine)||file!==undefined&&!singleLine(file)||
     q.around!==undefined&&(full||!Number.isSafeInteger(q.around)||q.around<0))bad();
  return {terms:[...new Set(terms)],file,around:full?undefined:q.around??around,limit,offset,take,full};
}

// Hash code units directly, including ill-formed input in a live buffer.
export const revision=text=>createHash('sha256').update(text,'utf16le').digest('base64url');

// Page by whole sites, counting JSON including per-file revisions. A site
// that cannot fit on its own reports its required size at this offset.
export function page(q,summary,records,toSite,signature,version){
  const sites=[],length=o=>JSON.stringify(o).length;
  const result={...summary,total:records.length,sites};
  const versions=version&&(result.versions={});
  const minimum=length(result);
  if(minimum>q.limit)return {ok:false,reason:'context limit',minimum};
  let i=q.offset,used=minimum;
  for(;i<records.length&&i-q.offset<(q.take??Infinity);i++){
    const item=toSite(records[i]);
    const name=versions&&item.at[0];
    let extra=0,digest;
    if(versions&&!Object.hasOwn(versions,name)){
      digest=version(name);
      extra=length({[name]:digest})-2+Number(sites.length>0);
    }
    const pair=q.outline&&records[i].fold;
    if(pair)extra+=foldCost(result,pair);
    const cursor=i+1<records.length?8+String(i+1).length:0;
    const required=used+extra+length(item)+Number(sites.length>0)+cursor;
    if(required>q.limit&&sites.length)break;
    if(pair)(result.folds??=[]).push(pair);
    if(digest)Object.defineProperty(versions,name,{value:digest,enumerable:true});
    if(required<=q.limit){sites.push(item);used=required-cursor;continue;}
    const notice={role:item.role,at:item.at,required};
    const header=signature?.(records[i]);
    if(header&&used+extra+length({...notice,signature:header})+cursor<=q.limit)notice.signature=header;
    sites.push(notice);
    used+=extra+length(notice);
    if(used+cursor>q.limit)return {ok:false,reason:'context limit',minimum:required};
    i++;break;
  }
  if(i<records.length)result.next=i;
  return result;
}

let segmenter;
function snippet({name,line,text,start,end},around){
  const at=[name,line,start+1];
  if(around===undefined||start<=around&&text.length-end<=around)return {at,text};
  // Expand outwards to avoid clipping surrogate pairs, diacritics or ZWJ
  // emoji. A preview is labelled and never returned as a complete line.
  segmenter??=new Intl.Segmenter(undefined,{granularity:'grapheme'});
  const parts=segmenter.segment(text);
  const left=parts.containing(Math.max(0,start-around)).index;
  const right=parts.containing(Math.min(text.length,end+around)-1);
  const stop=right.index+right.segment.length;
  return {at,text:text.slice(left,stop),...(left||stop<text.length?{from:left+1,length:text.length}:{})};
}

export function sourceSites(q,files,summary={ok:true},compact,spans){
  const records=[];
  if(q.file!==undefined&&!files.has(q.file))return {ok:false,reason:'unknown source file'};
  if(q.version&&revision(files.get(q.file))!==q.version)return {ok:false,reason:'stale source'};
  // A dependency can break without changing this file's digest. Never apply
  // a previous visible-line offset to a now unfolded list.
  if(q.outline&&summary.outline===false&&q.offset)
    return {ok:false,reason:'outline unavailable',errors:summary.errors??0};
  for(const [name,source] of files){
    if(q.file!==undefined&&name!==q.file)continue;
    let line=1,pos=0;
    for(;;){
      let stop=source.indexOf('\n',pos);
      if(stop<0)stop=source.length;
      if(line>=(q.first??1)){
        const text=source.slice(pos,stop<source.length&&stop>pos&&source[stop-1]==='\r'?stop-1:stop);
        let start=0,end=text.length;
        if(q.terms){
          start=Infinity;end=0;
          for(const term of q.terms){
            const hit=text.indexOf(term);
            if(hit<0)continue;
            start=Math.min(start,hit);
            end=Math.max(end,text.lastIndexOf(term)+term.length);
          }
        }
        if(start!==Infinity)records.push({name,line,text,start,end});
      }
      if(stop===source.length||line===q.last)break;
      line++;pos=stop+1;
    }
  }
  const site=r=>snippet(r,q.around),digest=name=>q.version??revision(files.get(name));
  const visible=q.outline&&spans?outlineRecords(q,records,spans):records;
  return compact?compact(q,summary,visible,site,digest):page(q,summary,visible,site,undefined,digest);
}
