// Compact source pages preserve all coordinates. Session references are
// opt-in. Keep only line numbers for previously transmitted full lines.
// A new digest always starts a new dictionary, including after eviction.
import {foldCost} from './source-outline.mjs';
const size=o=>JSON.stringify(o).length;
export function compactPages(reuseLines=false){
  const history=new Map();
  // Never reuse an id after a file changes, a full refresh or eviction.
  // A client that missed a replacement must reject the unknown reference.
  let sequence=0;
  return function pack(q,summary,records,site,digest,finalOnly=false){
    const files=[],total=records.length;
    const result={...summary,total,files};
    const cursorCost=i=>!finalOnly&&i<total?8+String(i).length:0; // ,"next":N
    const minimum=size(result);
    if(minimum>q.limit)return {ok:false,reason:'context limit',minimum};
    let i=q.offset,used=minimum,group,lastId=sequence;
    const updates=[];
    for(;i<total&&i-q.offset<q.take;i++){
      const {at:[name,line,col],text,from,length}=site(records[i]);
      const fresh=group?.name!==name;
      if(fresh){
        const version=digest(name);
        const prior=reuseLines&&!q.full&&history.get(name);
        const repeat=prior&&prior.version===version;
        const entry=repeat?prior:{version,seen:new Set()};
        const rows=[],wire=[name,repeat?entry.id:version,rows];
        if(reuseLines&&!repeat)wire.push(entry.id=lastId+1);
        group={name,entry,rows,wire,last:0,extra:size(wire)+Number(files.length>0),learn:[]};
      }
      const {entry,rows}=group;
      const pair=q.outline&&records[i].fold;
      const overhead=(fresh?group.extra:0)+(pair?foldCost(result,pair):0);
      const previous=rows.at(-1);
      const adjacent=col===1&&line===group.last+1&&previous?.length===2;
      // JSON line breaks cost two code units. Extending a contiguous
      // full-text run adds exactly the serialized length of its new line.
      const option=row=>{
        const merge=adjacent&&row.length===2&&typeof previous[1]===typeof row[1];
        const extra=merge?(typeof row[1]==='string'?size(row[1]):
          String(previous[1]+1).length-String(previous[1]).length):size(row)+Number(rows.length>0);
        return {row,merge,extra};
      };
      let choice=option(from!==undefined?[line,col,text,from,length]:col===1?[line,text]:[line,col,text]);
      if(from===undefined&&entry.seen.has(line)){
        const ref=option(col===1?[line,1]:[line,col,0]);
        if(ref.extra<choice.extra)choice=ref;
      }
      const required=used+overhead+choice.extra+cursorCost(i+1);
      let notice=false;
      if(required>q.limit){
        // Omitting the final cursor can make a complete page smaller
        // than its prefix. Probe it without advancing the dictionary.
        if(finalOnly)return;
        if(required-cursorCost(i+1)<=q.limit&&i+1<total&&total-q.offset<=q.take){
          const complete=pack(q,summary,records,site,digest,true);
          if(complete)return complete;
        }
        if(i>q.offset)break;
        // A full retry opens a new id, possibly one digit longer.
        const bump=q.full&&group.wire.length===4?String(entry.id+1).length-String(entry.id).length:0;
        choice=option([line,col,null,required+bump]);
        if(used+overhead+choice.extra+cursorCost(i+1)>q.limit)return {ok:false,reason:'context limit',minimum:required};
        notice=true;
      }
      if(pair)(result.folds??=[]).push(pair);
      if(fresh){
        if(group.wire.length===4)lastId=entry.id;
        files.push(group.wire);
        updates.push(group);
      }
      used+=overhead+choice.extra;
      if(choice.merge){
        if(typeof previous[1]==='number')previous[1]++;
        else previous[1]+='\n'+text;
      }else rows.push(choice.row);
      if(notice){i++;break;}
      if(reuseLines&&from===undefined&&!entry.seen.has(line)&&entry.seen.size+group.learn.length<4096)
        group.learn.push(line);
      group.last=line;
    }
    sequence=lastId;
    if(reuseLines)for(const {name,entry,learn}of updates){
      for(const line of learn)entry.seen.add(line);
      history.delete(name);
      history.set(name,entry);
      if(history.size>32)history.delete(history.keys().next().value);
    }
    if(i<total)result.next=i;
    return result;
  };
}
