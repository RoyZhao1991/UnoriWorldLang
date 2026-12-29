// Group only immutable local arguments that dominate their uses. Equality is
// symbol identity plus the complete ordered projection of its scalar words.
export function planKeySharing(sites){
  const groups=new Map();
  for(const site of sites){
    if(!site.exprs)continue;
    let locals=groups.get(site.owner);
    if(!locals)groups.set(site.owner,locals=new Map());
    let start=0,lane=0;
    for(const e of site.exprs){
      const first=lane,end=start+e.ty.words;
      while(lane<site.mask.length&&site.mask[lane]<end)lane++;
      const width=lane-first,v=e.ref;
      if(width>1&&e.k==='name'&&v?.k==='local'&&v.mut===false&&!v.loop){
        let parts=locals.get(v);
        if(!parts)locals.set(v,parts=new Map());
        const key=site.mask.slice(first,lane).map(i=>i-start).join(',');
        if(!parts.has(key))parts.set(key,{width,uses:[]});
        parts.get(key).uses.push({site,first});
      }
      start=end;
    }
  }
  const plans=[];
  for(const [owner,locals] of groups){
    const active=[];
    for(const parts of locals.values())for(const {width,uses} of parts.values()){
      // Old U independent W-word keys vs a snapshot, its version, and
      // one version per use. Do not increase the scratch requirement.
      if(width*uses.length<=1+width+uses.length)continue;
      const {site,first}=uses[0],input=site.input.slice(first,first+width);
      const epoch={o:'l',id:owner.locals.push('i32')-1,t:'i32'};
      const offset=site.record.sharedWords??0;
      site.record.sharedWords=offset+1+width;
      active.push({site,uses,input,epoch,offset});
      for(const u of uses){
        const a=u.site.input;
        a[u.first]=epoch;
        for(let i=1;i<width;i++)a[u.first+i]=null;
        u.site.compressed=true;
      }
    }
    if(active.length)plans.push({owner,active});
  }
  return plans;
}

// Each snapshot follows the private result slots of its first consumer.
// The snapshot may advance before a call traps. A later client can hit only
// if it saw that version itself. Never use zero as a published version.
export function emitKeySharing(plans,{I,ld0,match,B,eq,iadd}){
  const put=(off,e)=>({o:'st',t:e.t,a:I(0),off,e});
  const set=(id,e)=>({o:'set',id,e});
  for(const {owner,active} of plans){
    const before=new Map();
    for(const {site,uses,input,epoch,offset} of active){
      const r=site.record,width=input.length,id=epoch.id;
      const base=r.base+4*(r.words-r.sharedWords+offset);
      const key=i=>base+4*(1+i);
      const valid=B('i32.ne','i32',epoch,I(0));
      const hit=B('i32.and','i32',valid,match(input,key));
      const wrap=[set(id,I(1))];
      for(const u of uses){
        const record=u.site.record;
        const lane=u.site.input.slice(0,u.first).filter(Boolean).length;
        (record.sharedKeys??=[]).push({base,lane,first:u.first,width});
        // A version collision is impossible after invalidating every
        // previous client tag. Do not reset diagnostic call counters.
        wrap.push(put(record.base+4*(1+lane),I(0)));
      }
      const update=[set(id,iadd(epoch,I(1))),
        {o:'if',c:eq(epoch,I(0)),th:wrap,el:[]},
        ...input.map((v,i)=>put(key(i),v)),put(base,epoch)];
      if(!before.has(site.branch))before.set(site.branch,[]);
      before.get(site.branch).push(set(id,ld0(base)),{o:'if',c:hit,th:[],el:update});
    }
    owner.body=owner.body.flatMap(stmt=>before.has(stmt)?[...before.get(stmt),stmt]:[stmt]);
  }
}
