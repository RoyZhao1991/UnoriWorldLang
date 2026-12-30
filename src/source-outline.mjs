// Preserve source lines, including comments and declaration prefixes. The
// parser's ordinary fn span ends at the signature. Only its block span gives
// both braces. Never infer block boundaries from braces in text.
export function outlineSpans(text,decls){
  const starts=[0];
  for(let i=text.indexOf('\n');i>=0;i=text.indexOf('\n',i+1))starts.push(i+1);
  function line(at){
    let lo=0,hi=starts.length;
    while(lo<hi){
      const mid=Math.floor((lo+hi)/2);
      if(starts[mid]<=at)lo=mid+1;else hi=mid;
    }
    return lo;
  }
  return decls.map(d=>{
    const block=d.block;
    const first=line(d.sp[1]),last=line(Math.max(d.sp[2],block?.[2]??0)-1);
    if(!d.foldable||!block||
       block[0]!==d.sp[0]||text[block[1]]!=='{'||text[block[2]-1]!=='}')return {first,last};
    return {first,last,begin:line(block[1])+1,end:line(block[2]-1)-1};
  });
}

// Only a broad query can omit lines. A record preceding a gap owns its
// marker, so a file with many declarations can still fit on small pages.
export function outlineRecords(q,records,spans){
  const overlap=spans.filter(d=>d.first<=q.last&&d.last>=q.first);
  if(overlap.length<2)return records;
  const hidden=new Set(),open=q.open&&new Set(q.open);
  declaration: for(const d of overlap){
    if(!d.begin||d.first<q.first||d.last>q.last)continue;
    if(open)for(let i=d.first;i<=d.last;i++)if(open.has(i))continue declaration;
    for(let i=d.begin;i<=d.end;i++)hidden.add(i);
  }
  if(!hidden.size)return records;
  const out=[];
  for(const r of records){
    if(!hidden.has(r.line)||r.text.includes('//')){out.push(r);continue;}
    const previous=out.at(-1);
    if(previous.fold)previous.fold[1]=r.line;
    else previous.fold=[r.line,r.line];
  }
  return out;
}

// A first gap adds ,"folds":[pair]. Later gaps add only ,pair.
export const foldCost=(result,pair)=>JSON.stringify(pair).length+(result.folds?1:11);
