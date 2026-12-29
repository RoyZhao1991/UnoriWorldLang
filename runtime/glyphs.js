// Explicit diagnostics only. This is nominal Unicode coverage, independent
// of the host's choice of system fallback, shaping and actual glyph paint.
export function scalarCoverage(tables,c){
  if(!Number.isInteger(c)||c<0||c>0x10ffff||c>=0xd800&&c<=0xdfff)return;
  let answer;
  for(const {fmt,ranges} of tables){
    if(fmt===4&&c>65535)continue;
    let low=0,high=ranges.length;
    while(low<high){
      const j=(low+high)>>>1;
      if(ranges[j][1]<c)low=j+1;else high=j;
    }
    const match=low<ranges.length&&ranges[low][0]<=c;
    if(answer!==undefined&&match!==answer)return;
    answer=match;
  }
  return answer??false;
}

// Narrow CSS font matching for WorldLang's scalar, normal embedded faces.
// https://www.w3.org/TR/css-fonts-4/#font-matching-algorithm
export function glyphInspector(fonts,packed){
  const lists=new Map();
  for(const [index,f] of fonts.entries()){
    if(!lists.has(f.family))lists.set(f.family,[]);
    lists.get(f.family).push({index,face:f,map:packed?.maps[packed.ids[index]]});
  }
  const groups=Intl.Segmenter&&new Intl.Segmenter(undefined,{granularity:'grapheme'});
  function weight(v){
    if(v==null||v==='normal')return 400;
    if(v==='bold')return 700;
    const n=Number(v);
    if(n>=1&&n<=1000)return n;
  }
  function score(n,target){
    if(target<400)return n<=target?target-n:1000+n;
    if(target>500)return n>=target?n-target:2000-n;
    return n>=target&&n<=500?n-target:n<target?2000-n:2000+n;
  }
  function families(css){
    if(lists.has(css))return [css];
    if(typeof css!=='string')return [];
    const a=[];
    let start=0,quote;
    for(let i=0;i<=css.length;i++){
      const c=css[i];
      if(c==='\\')return [];
      if(quote){if(c===quote)quote=undefined;continue;}
      if(c==='"'||c==="'"){quote=c;continue;}
      if(c!==','&&i<css.length)continue;
      let name=css.slice(start,i).trim();start=i+1;
      if(name[0]==='"'||name[0]==="'"){
        if(name.at(-1)!==name[0])return [];
        name=name.slice(1,-1);
      }else if(/["'();]/.test(name))return [];
      if(!name)return [];
      a.push(name);
    }
    return quote?[]:a;
  }
  function choose(family,target){
    const list=lists.get(family);
    if(!list)return {family,status:'unknown',reason:'external-family'};
    let best=Infinity,pick;
    for(const entry of list){
      const w=weight(entry.face.weight);
      if(!w)return {family,status:'unsupported',reason:'weight-range'};
      const distance=score(w,target);
      if(distance<best){pick={...entry,weight:w,family};best=distance;}
      else if(distance===best)pick={family,status:'unknown',reason:'ambiguous-face'};
    }
    return pick;
  }
  function classify(c,path,joined){
    const attempts=[];
    if(c==='\ufffd')return {status:'replacement',attempts};
    if(!path.length)return {status:'unknown',reason:'unresolved-style',attempts};
    if(joined||!groups||Array.from(c).length!==1||/[\p{M}\p{Default_Ignorable_Code_Point}\p{Cc}]/u.test(c))
      return {status:'unknown',reason:'shaping-dependent',attempts};
    for(const {family,weight,index,map,face,status,reason} of path){
      if(!face)return {status,reason,attempts};
      const claim=typeof face.coverage==='string'?face.coverage.includes(c):undefined;
      const measured=map?.status==='known'?scalarCoverage(map.tables,c.codePointAt(0)):undefined;
      const found=map?.status==='known'?measured:claim;
      const source=map?.status==='known'?'cmap':claim!==undefined?'declared':'unknown';
      const item={index,family,weight,source,found};
      if(claim!==undefined&&measured!==undefined&&claim!==measured)item.declared=claim;
      attempts.push(item);
      if(found===undefined)return {status:map?.status==='unsupported'?'unsupported':'unknown',
        reason:map?.reason??(source==='cmap'?'ambiguous-map':'no-snapshot'),attempts};
      if(found)return {status:attempts.length===1?'mapped':'fallback',attempts};
      if(c.normalize('NFD')!==c||c.normalize('NFC')!==c)return {status:'unknown',reason:'shaping-dependent',attempts};
    }
    return {status:'missing',attempts};
  }
  return runs=>{
    const text=runs.map(run=>run.text).join('');
    const rows=runs.map(run=>{
      const list=families(run.family),target=weight(run.weight);
      const path=target&&(!run.transform||run.transform==='none')?list.map(f=>choose(f,target)):[];
      const bindings=[...String(run.template??'').matchAll(/\{([\w.-]+)\}/g)].map(m=>m[1]);
      const item={run:run.id,text:run.text,kind:bindings.length?'binding':'text',bindings,
        font:list[0]??run.family,weight:target,faceWeight:path[0]?.weight,glyphs:[]};
      return {item,path,seen:new Set()};
    });
    let index=0,at=0;
    if(!groups){
      for(const {item} of rows)for(const c of new Set(item.text)){
        if(c.trim())item.glyphs.push({c,...classify(c,[],true)});
      }
    }else for(const {segment:c,index:start} of groups.segment(text)){
      if(!c.trim())continue;
      while(start>=at+runs[index].text.length)at+=runs[index++].text.length;
      const row=rows[index],joined=start+c.length>at+runs[index].text.length;
      if(row.seen.has(c))continue;
      row.seen.add(c);
      row.item.glyphs.push({c,...classify(c,row.path,joined)});
    }
    return rows.map(r=>r.item);
  };
}
