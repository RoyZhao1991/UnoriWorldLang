import assert from 'node:assert/strict';

// An independent client. It has no access to the source map. A fresh
// version replaces its dictionary, including on explicit full requests.
export function reader(){
  const names=new Map();
  return reply=>{
    if(!reply.files)return reply;
    const {files,...summary}=reply;
    const versions=[],sites=[];
    for(const [name,version,rows,id]of files){
      if(typeof version==='string')names.set(name,{version,id,lines:new Map()});
      const entry=names.get(name);
      assert.ok(entry&&(typeof version==='string'||Number.isSafeInteger(version)&&version===entry.id),'missing prior version');
      versions.push([name,entry.version]);
      function add(line,col,text){
        if(text===0)text=entry.lines.get(line);
        assert.equal(typeof text,'string','missing complete line');
        entry.lines.set(line,text);
        sites.push({at:[name,line,col],text});
      }
      for(const row of rows){
        const [line,col,text,from,length]=row;
        if(row.length===2){
          if(typeof col==='number')for(let i=0;i<col;i++)add(line+i,1,0);
          else col.split('\n').forEach((s,i)=>add(line+i,1,s));
        }else if(text===null)sites.push({at:[name,line,col],required:from});
        else if(row.length===5)sites.push({at:[name,line,col],text,from,length});
        else add(line,col,text);
      }
    }
    return {...summary,versions:Object.fromEntries(versions),sites};
  };
}
