// A transport-only experiment. Source-query pages remain unchanged.
// Output [total,next|null, [name,revision | session slot, [run...]], ...].
// A run is [line,text] for adjacent full lines at column 1, [line,column,text]
// for other full lines, [line,column,text,from,length] for a snippet or
// [line,column,null,required] for a size notice. No source lines contain LF.
// In references mode first occurrence installs (file,revision) in order.
// Peers share no hidden content or mutable source outside this ordered session.
import assert from 'node:assert/strict';

export function encoder(references=false) {
  const seen=new Map();
  return page=>{
    if(page.ok!==true)return page;
    const wire=[page.total,page.next??null];
    let last, rows, previous;
    for(const site of page.sites){
      const [name,line,col]=site.at;
      if(last!==name){
        const rev=page.versions[name];
        assert(typeof rev==='string');
        const key=JSON.stringify([name,rev]);
        const slot=references?seen.get(key):undefined;
        if(references && slot===undefined)seen.set(key,seen.size);
        wire.push([name,slot??rev,rows=[]]);
        previous=undefined;last=name;
      }
      if(site.required!==undefined)rows.push([line,col,null,site.required]);
      else if(site.from!==undefined)rows.push([line,col,site.text,site.from,site.length]);
      else if(col!==1)rows.push([line,col,site.text]);
      else if(previous===line-1 && rows.at(-1)?.length===2)rows.at(-1)[1]+='\n'+site.text;
      else rows.push([line,site.text]);
      previous=line;
    }
    return wire;
  };
}

export function decoder(references=false){
  const slots=[];
  return wire=>{
    if(!Array.isArray(wire))return wire;
    const [total,next,...files]=wire;
    const sites=[],versions=new Map();
    for(const [name,rev,rows] of files){
      if(typeof rev==='number'){
        assert(references && slots[rev]?.[0]===name);
        versions.set(name,slots[rev][1]);
      }else{
        assert(typeof rev==='string');
        if(references)slots.push([name,rev]);
        versions.set(name,rev);
      }
      for(const row of rows){
        const [line,col,text,from,length]=row;
        if(row.length===2){
          col.split('\n').forEach((text,j)=>sites.push({at:[name,line+j,1],text}));
        }else{
          const at=[name,line,col];
          if(text===null)sites.push({at,required:from});
          else if(row.length===5)sites.push({at,text,from,length});
          else sites.push({at,text});
        }
      }
    }
    return {ok:true,total,sites,...(next===null?{}:{next}),versions:Object.fromEntries(versions)};
  };
}

// Optional second stateful scheme. Only reference complete, unchanged,
// previously transmitted lines under the exact file revision. Rebuild each
// position, column, preview and body. Decoder has no access to the corpus.
export function lineReferences(encoding){
  const slots=[];
  const pack=encoder(true),unpack=decoder(true);
  return page=>{
    const data=encoding?pack(page):page;
    if(!Array.isArray(data))return data;
    const [total,next,...files]=data;
    const mapped=[total,next];
    for(const [name,version,rows]of files){
      let prior;
      if(typeof version==='number'){
        const record=slots[version];
        assert(record?.name===name);
        prior=record.lines;
      }else{
        prior=new Map();
        slots.push({name,lines:prior});
      }
      const out=[],updates=[];
      for(const row of rows){
        const [line,col,text]=row;
        if(row.length===2){
          if(encoding){
            const groups=[];
            col.split('\n').forEach((value,index)=>{
              const n=line+index,known=prior.get(n)===value;
              updates.push([n,value]);
              if(groups.length && known===(typeof groups.at(-1)[1]==='number')){
                if(known)groups.at(-1)[1]++;
                else groups.at(-1)[1]+='\n'+value;
              }else groups.push([n,known?1:value]);
            });
            if(JSON.stringify(groups).length<JSON.stringify([row]).length)out.push(...groups);
            else out.push(row);
          }else{
            if(typeof col==='number'){
              const segment=[];
              for(let i=0;i<col;i++){
                assert(prior.has(line+i));
                segment.push(prior.get(line+i));
              }
              out.push([line,segment.join('\n')]);
            }else{
              out.push(row);
              col.split('\n').forEach((v,i)=>updates.push([line+i,v]));
            }
          }
        }else if(row.length===3){
          if(encoding){
            out.push(prior.get(line)===text?[line,col,0]:row);
            updates.push([line,text]);
          }else if(text===0){
            assert(prior.has(line));
            out.push([line,col,prior.get(line)]);
          }else{
            out.push(row);
            updates.push([line,text]);
          }
        }else out.push(row);
      }
      for(const [line,value] of updates)prior.set(line,value);
      mapped.push([name,version,out]);
    }
    return encoding?mapped:unpack(mapped);
  };
}
