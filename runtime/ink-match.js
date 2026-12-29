// Reindex the target only. No mutation, resampling or interpolation here.
export function matchInk(before,after,{beforeText,afterText,aspect=1}={}/*inkwarm:start*/,proof/*inkwarm:end*/){
  if(!(before instanceof Float32Array)||!(after instanceof Float32Array))
    throw new TypeError('expected two Float32Array imprint samples');
  if(before.length!==after.length||before.length%4||!(aspect>0&&Number.isFinite(aspect)))
    throw new RangeError('expected equal vec4 counts and a positive finite aspect');
  const n=before.length/4,/*inkorder:start*/
    native=!proof&&typeof inkAssignment==='function'&&inkAssignment(before,after,n),
    /*inkorder:end*/map=/*inkorder:start*/native?.map||/*inkorder:end*/new Uint32Array(n);
  let identical=beforeText===afterText;
  for(let i=0;i<n;i++){
    const k=4*i;
    if(!Number.isFinite(before[k])||!Number.isFinite(before[k+1])||
       !Number.isFinite(after[k])||!Number.isFinite(after[k+1]))
      throw new RangeError('expected finite imprint coordinates');
    if(before[k]!==after[k]||before[k+1]!==after[k+1]||before[k+3]!==after[k+3])identical=false;
    map[i]=i;
  }
  /*inkwarm:start*/let reverse,reverseOrder;
  if(proof){
    proof.stable=!!n&&!identical&&n<=65536;
    if(proof.stable){
      reverse=proof.reverse=new Uint16Array(n);
      reverseOrder=new Uint16Array(n);
    }
  }
  /*inkwarm:end*/if(!n||identical)return /*inkorder:start*/native?map.slice():/*inkorder:end*/map;
  const unused=0xffffffff,claimed=/*inkorder:start*/native?.claimed||/*inkorder:end*/new Uint8Array(n);
  map.fill(unused);
  const side=new Uint8Array(n),scratch=new Uint32Array(n),order=/*inkorder:start*/native?.order||/*inkorder:end*/new Uint32Array(n);
  let filled=0;
  // Scale distances by a common factor to keep even extreme aspect ratios finite.
  const dx=Math.min(1,aspect),dy=Math.min(1,1/aspect),wx=dx*dx,wy=dy*dy;
  /*inkradix:start*/// Positive finite binary32 values have monotone unsigned bit patterns. Stable radix sorting keeps ties in
  // their original index order, just like the two lexicographic comparators.
  let positive=true;
  for(let i=0;i<before.length;i+=4){
    if(!(before[i]>0&&before[i+1]>0&&after[i]>0&&after[i+1]>0)){positive=false;break;}
  }
  const bins=new Uint32Array(256);
  function radix(ids,keys,axis){
    let from=ids,to=scratch;
    for(let shift=0;shift<32;shift+=8){
      bins.fill(0);
      for(let i=0;i<ids.length;i++){
        const bits=keys[from[i]*4+axis];
        bins[(bits>>>shift)&255]++;
      }
      let pos=0;
      for(let i=0;i<256;i++){
        const count=bins[i];
        bins[i]=pos;pos+=count;
      }
      for(let i=0;i<ids.length;i++){
        const id=from[i];
        to[bins[(keys[id*4+axis]>>>shift)&255]++]=id;
      }
      const tmp=from;from=to;to=tmp;
    }
  }
  /*inkfield:start*/// For long groups, tally all digits in a single pass. Positive finite
  // keys need only 31 bits (11+11+9). Three stable passes end in 'to'.
  let histogram;
  function wideRadix(from,to,count,keys,axis){
    const bins=histogram??=new Uint32Array(4608);
    bins.fill(0);
    for(let i=0;i<count;i++){
      const bits=keys[4*from[i]+axis];
      bins[bits&2047]++;
      bins[2048+((bits>>>11)&2047)]++;
      bins[4096+(bits>>>22)]++;
    }
    for(let shift=0,base=0;shift<32;shift+=11,base+=2048){
      const end=Math.min(base+2048,bins.length);
      let pos=0;
      for(let i=base;i<end;i++){
        const size=bins[i];
        bins[i]=pos;pos+=size;
      }
      for(let i=0;i<count;i++){
        const id=from[i];
        to[bins[base+((keys[4*id+axis]>>>shift)&2047)]++]=id;
      }
      const tmp=from;from=to;to=tmp;
    }
  }
  /*inkfield:end*//*inkradix:end*/function cloud(data,source){
    /*inkorder:start*/const ids=native?(source?native.a:native.b):null;
    /*inkorder:end*/const x=/*inkorder:start*/ids?.[0]||/*inkorder:end*/new Uint32Array(n),y=/*inkorder:start*/ids?.[1]||/*inkorder:end*/new Uint32Array(n);
    const byX=(i,j)=>data[4*i]-data[4*j]||data[4*i+1]-data[4*j+1]||i-j;
    const byY=(i,j)=>data[4*i+1]-data[4*j+1]||data[4*i]-data[4*j]||i-j;
    function group(tags,count){
      const offsets=new Uint32Array(count+1);
      const key=i=>tags?tags[data[4*i+3]]:1;
      for(let i=0;i<n;i++)if(source?map[i]===unused:!claimed[i]){
        const g=key(i);
        if(g)offsets[g]++;
      }
      let end=0;
      for(let g=1;g<=count;g++){
        const size=offsets[g];
        offsets[g]=end;end+=size;
      }
      // After filling each range its cursor is the exclusive end.
      for(let i=0;i<n;i++)if(source?map[i]===unused:!claimed[i]){
        const g=key(i);
        if(g)x[offsets[g]++]=i;
      }
      return offsets;
    }
    function sort(l,r){
      /*inkorder:start*/if(native&&positive&&r-l>=2048){
        (source?native.source:native.target)(l,r);
        return;
      }
      /*inkorder:end*/const a=x.subarray(l,r),b=y.subarray(l,r);
      /*inkradix:start*/if(positive&&r-l>=1024){
        const keys=new Uint32Array(data.buffer,data.byteOffset,data.length);
        /*inkfield:start*/if(r-l>=2048){
          wideRadix(a,scratch,r-l,keys,1);
          wideRadix(scratch,a,r-l,keys,0);
          scratch.set(a);wideRadix(scratch,b,r-l,keys,1);
          return;
        }
        /*inkfield:end*/radix(a,keys,1);
        radix(a,keys,0);
        b.set(a);radix(b,keys,1);
        return;
      }
      /*inkradix:end*/b.set(a);a.sort(byX);b.sort(byY);
    }
    // Median split of one ordering, stable partition of the other.
    function split(l,m,r,horizontal){
      const major=horizontal?x:y,minor=horizontal?y:x;
      for(let i=l;i<r;i++)side[major[i]]=i<m;
      /*inkradix:start*//*inkfield:start*/if(n>=8192){
        // Append to both partitions but advance only the chosen cursor.
        // low<=i keeps the unread suffix intact. Only copy back the right half.
        let low=l,high=0;
        for(let i=l;i<r;i++){
          const p=minor[i],left=side[p];
          minor[low]=p;scratch[high]=p;
          low+=left;high+=1-left;
        }
        for(let i=m;i<r;i++)minor[i]=scratch[i-m];
        return;
      }
      /*inkfield:end*//*inkradix:end*/let low=l,high=m;
      for(let i=l;i<r;i++){
        const p=minor[i];
        scratch[side[p]?low++:high++]=p;
      }
      for(let i=l;i<r;i++)minor[i]=scratch[i];
    }
    return {x,/*inkradix:start*//*inkfield:start*/y,/*inkfield:end*//*inkradix:end*/group,sort,split,
      width:(l,r)=>data[4*x[r-1]]-data[4*x[l]],
      height:(l,r)=>data[4*y[r-1]+1]-data[4*y[l]+1]};
  }
  const a=cloud(before,true),b=cloud(after,false);
  /*inkradix:start*//*inkfield:start*/// Two consecutive members in the parent's major ordering. A child
  // only needs a second ordering when these same two members disagree
  // strictly on the two axes. Equalities use the identical tie breaker.
  function small(p,q,s,t,horizontal){
    if(p!==q&&s!==t){
      const ax=before[4*p]-before[4*q],ay=before[4*p+1]-before[4*q+1];
      const bx=after[4*s]-after[4*t],by=after[4*s+1]-after[4*t+1];
      const split=dx*(Math.abs(ax)+Math.abs(bx))>=dy*(Math.abs(ay)+Math.abs(by));
      if(split!==horizontal){
        if(ax*ay<0){const v=q;q=p;p=v;}
        if(bx*by<0){const v=t;t=s;s=v;}
      }
      map[p]=s;claimed[s]=1;order[filled++]=p;
      map[q]=t;claimed[t]=1;order[filled++]=q;
      return;
    }
    if(p!==q||s!==t){
      const x=before[4*p]-after[4*s],y=before[4*p+1]-after[4*s+1];
      const u=before[4*q]-after[4*t],v=before[4*q+1]-after[4*t+1];
      const left=wx*x*x+wy*y*y,right=wx*u*u+wy*v*v;
      // The recursive singleton visits its X ordering first. With a
      // vertical parent, only a strictly smaller X changes the tie.
      if(right<left||(left===right&&!horizontal&&(before[4*q]<before[4*p]||after[4*t]<after[4*s]))){
        p=q;s=t;
      }
    }
    map[p]=s;claimed[s]=1;order[filled++]=p;
  }
  /*inkfield:end*//*inkradix:end*/function pair(l,r,u,v){
    if(r-l===1||v-u===1){
      // At least one side is a singleton. Each candidate is visited only
      // within its own leaf, including very uneven sample budgets.
      let p=a.x[l],q=b.x[u],best=Infinity;
      for(let i=l;i<r;i++)for(let j=u;j<v;j++){
        const s=a.x[i],t=b.x[j];
        const x=before[4*s]-after[4*t],y=before[4*s+1]-after[4*t+1];
        const cost=wx*x*x+wy*y*y;
        if(cost<best){best=cost;p=s;q=t;}
      }
      map[p]=q;claimed[q]=1;order[filled++]=p;
      return;
    }
    const horizontal=dx*(a.width(l,r)+b.width(u,v))>=dy*(a.height(l,r)+b.height(u,v));
    /*inkradix:start*//*inkfield:start*/if(r-l===2&&v-u===2){
      // Two singleton leaves in the chosen median order need no partition.
      const p=horizontal?a.x:a.y,q=horizontal?b.x:b.y;
      const s=p[l],t=q[u],i=p[l+1],j=q[u+1];
      map[s]=t;map[i]=j;claimed[t]=claimed[j]=1;
      order[filled++]=s;order[filled++]=i;
      return;
    }
    if(r-l<=4&&v-u<=4){
      const p=horizontal?a.x:a.y,q=horizontal?b.x:b.y;
      const m=(l+r)>>>1,k=(u+v)>>>1;
      small(p[l],p[m-1],q[u],q[k-1],horizontal);
      small(p[m],p[r-1],q[k],q[v-1],horizontal);
      return;
    }
    /*inkfield:end*//*inkradix:end*/const m=(l+r)>>>1,k=(u+v)>>>1;
    a.split(l,m,r,horizontal);b.split(u,k,v,horizontal);
    pair(l,m,u,k);pair(m,r,k,v);
  }
  /*inkwarm:start*/// Any permutation yields the same sorted tree if no two
  // XY pairs coincide within either cloud. Corresponding equal
  // point sets yield the same exact pairing with or without the direct
  // equality shortcut, since both sorted trees then coincide at each split.
  function certify(data,ids,l,r){
    for(let i=l+1;i<r;i++){
      const p=4*ids[i],q=4*ids[i-1];
      if(data[p]===data[q]&&data[p+1]===data[q+1]){proof.stable=false;return;}
    }
  }
  /*inkwarm:end*/function pass(oldTags,newTags,count){
    if(!count||filled===n)return;
    const m=a.group(oldTags,count),k=b.group(newTags,count);
    for(let g=0;g<count;g++){
      const l=m[g],r=m[g+1],u=k[g],v=k[g+1];
      if(l===r||u===v)continue;
      if(r-l===1||v-u===1){/*inkwarm:start*/
        if(proof?.stable){
          if(r-l>1||v-u>1)proof.stable=false;
          else reverse[b.x[u]]=a.x[l];
        }
        /*inkwarm:end*/pair(l,r,u,v);continue;}
      if(r-l===v-u){
        let i=l,j=u;
        for(;i<r;i++,j++){
          const p=4*a.x[i],q=4*b.x[j];
          if(before[p]!==after[q]||before[p+1]!==after[q+1])break;
        }
        if(i===r){
          for(i=l,j=u;i<r;i++,j++){map[a.x[i]]=b.x[j];claimed[b.x[j]]=1;}
          /*inkwarm:start*/if(proof?.stable){
            for(i=l,j=u;i<r;i++,j++)reverse[b.x[j]]=a.x[i];
            a.sort(l,r);certify(before,a.x,l,r);
          }
          /*inkwarm:end*/filled+=r-l;
          continue;
        }
      }
      a.sort(l,r);b.sort(u,v);/*inkwarm:start*/
      if(proof?.stable){certify(before,a.x,l,r);certify(after,b.x,u,v);}
      /*inkwarm:end*/
      /*inkorder:start*/if(native){
        const begin=filled;
        filled=native.pair(l,r,u,v,filled,dx,dy,wx,wy);
        native.repair(begin,filled,wx,wy);
        continue;
      }
      /*inkorder:end*/const start=filled;
      pair(l,r,u,v);/*inkwarm:start*/
      // The same aspect and unique ordering produce symmetric medians
      // and leaf choices. Save the original edges in reverse leaf order
      // BEFORE repairs. Inverting repaired edges is not equivalent.
      if(proof?.stable)for(let i=start;i<filled;i++){
        const t=map[order[i]];
        reverseOrder[i]=t;reverse[t]=order[i];
      }
      function repair(order,map,before,after){
      /*inkwarm:end*/
      // Repair local crossings near split planes. A negative dot product
      // strictly reduces squared travel when the two targets are exchanged.
      for(let i=start;i<filled;i++)for(let j=i+1;j<Math.min(filled,i+5);j++){
        const p=order[i],q=order[j],s=map[p],t=map[q];
        const x=(before[4*p]-before[4*q])*(after[4*s]-after[4*t]);
        const y=(before[4*p+1]-before[4*q+1])*(after[4*s+1]-after[4*t+1]);
        if(wx*x+wy*y<0){map[p]=t;map[q]=s;}
      }/*inkwarm:start*/
      }
      repair(order,map,before,after);
      if(proof?.stable)repair(reverseOrder,reverse,after,before);/*inkwarm:end*/
    }
  }
  if(typeof beforeText==='string'&&typeof afterText==='string'&&Intl.Segmenter){
    const seg=new Intl.Segmenter(undefined,{granularity:'grapheme'}),ids=new Map();
    const tokens=text=>Array.from(seg.segment(text),({segment})=>{
      const key=segment.normalize('NFC');
      if(!ids.has(key))ids.set(key,ids.size+1);
      return ids.get(key);
    });
    const old=tokens(beforeText),next=tokens(afterText);
    const left=new Uint32Array(old.length),right=new Uint32Array(next.length);
    let pairs=0,i=0,j=old.length,k=next.length;
    const bind=(p,q)=>{left[p]=right[q]=++pairs;};
    // Anchor unchanged ends, then pair the remaining equal occurrences
    // in reading order. Pop from reverse lists to avoid quadratic shifts.
    while(i<j&&i<k&&old[i]===next[i]){bind(i,i);i++;}
    while(i<j&&i<k&&old[j-1]===next[k-1])bind(--j,--k);
    const pending=new Map();
    for(let t=k-1;t>=i;t--){
      const id=next[t];
      if(!pending.has(id))pending.set(id,[]);
      pending.get(id).push(t);
    }
    for(let t=i;t<j;t++){
      const matches=pending.get(old[t]);
      if(matches?.length)bind(t,matches.pop());
    }
    pass(left,right,pairs);
    // Reassign surplus ink to another copy of the same grapheme first.
    if(pairs&&old.length+next.length>ids.size+pairs)pass(old,next,ids.size);
  }
  pass(null,null,1);
  /*inkorder:start*/if(native)return map.slice();
  /*inkorder:end*/return map;
}
