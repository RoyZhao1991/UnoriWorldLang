// A repeat query can reuse the entire checked world iff every input read
// by the preceding successful check is still identical. Check in call order
// and stop at the first difference. Replay the observed prefix into a fresh
// check so a changing host sees just one read, including a thrown read.
import {readFileSync} from 'node:fs';
import {assetBytes} from './presentation.mjs';

export function contextInputs(opts,readText,prior,maxFiles,maxChars){
  const {readFile=readText,readAsset=readFileSync,readImage=readFileSync}=opts;
  const readers={readFile,readAsset,readImage},cwd=process.cwd();
  function contents(kind,raw){
    if(kind==='readFile')return typeof raw==='string'?raw:null;
    if(kind==='readImage'&&!Buffer.isBuffer(raw))return null;
    try{return assetBytes(raw);}catch{return null;}
  }
  const prefix=[];
  if(prior&&prior.cwd===cwd){
    let same=true;
    for(const {kind,path,value}of prior.reads){
      const read=readers[kind];
      let raw;
      try{raw=read(path);}catch(error){
        prefix.push({kind,path,error});same=false;break;
      }
      const size=typeof raw==='string'?raw.length:raw?.byteLength;
      const actual=size===value.length?contents(kind,raw):null;
      if(actual===null||!(typeof value==='string'?actual===value:value.equals(actual))){
        prefix.push({kind,path,raw});same=false;break;
      }
      // A later read can mutate a shared host buffer. Replay the matching
      // snapshot, which is already private and does not require a new copy.
      prefix.push({kind,path,raw:value});
    }
    if(same)return {hit:true};
  }
  const reads=[];
  let pos=0,chars=0,cacheable=maxFiles>0&&maxChars>0;
  function bind(kind){
    const read=readers[kind];
    return path=>{
      let raw;
      if(pos<prefix.length){
        const item=prefix[pos++];
        if(item.kind!==kind||item.path!==path)throw Error('input sequence changed before the first invalidation');
        if('error'in item){cacheable=false;throw item.error;}
        raw=item.raw;
      }else{
        try{raw=read(path);}catch(error){cacheable=false;throw error;}
      }
      if(cacheable){
        const n=typeof raw==='string'?raw.length:raw?.byteLength;
        if(!Number.isSafeInteger(n)||reads.length>=maxFiles||chars+n>maxChars)cacheable=false;
        if(cacheable){
          const bytes=contents(kind,raw);
          if(bytes===null)cacheable=false;
          else{
            reads.push({kind,path,value:typeof bytes==='string'?bytes:Buffer.from(bytes)});
            chars+=n;
          }
        }
      }
      return raw;
    };
  }
  return {hit:false,loaders:{readFile:bind('readFile'),readAsset:bind('readAsset'),readImage:bind('readImage')},
    snapshot:()=>cacheable&&pos===prefix.length&&cwd===process.cwd()?{reads,cwd}:undefined};
}
