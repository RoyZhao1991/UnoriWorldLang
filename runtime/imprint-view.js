// Draw the current story bindings before evaluating on view. The read-only
// layout stream lives outside simulation snapshots and GPU storage.
export function mountImprintView(stage,prog,ui){
  const {layout}=ui,{node,bind,selected,select,signal}=layout;
  /*layoutslots:start*/const spaces=prog.meta.layoutFits?.map(({ratio,addr})=>({
    width:ratio,height:1,fit:prog.f32.subarray(addr/4,addr/4+4)
  }));
  /*layoutslots:end*//*inkbindings:start*//*inkwarm:start*/const warm=prog.meta.imprints.some(b=>b.field&&b.morph)&&inkLookahead(signal);
  let faceSlot=0;
  /*inkwarm:end*/const sample=createImprint(stage/*inkwarm:start*/,warm/*inkwarm:end*/),doc=stage.ownerDocument,fonts=doc.fonts;
  let fontEpoch=0;
  fonts?.addEventListener('loadingdone',()=>{fontEpoch++;},{signal});
  /*inkprofile:start*/let nextScope=0,profileEpoch=0;
  for(const type of ['loading','loadingerror'])
    fonts?.addEventListener(type,()=>{profileEpoch++;},{signal});
  /*inkprofile:end*/const slots=prog.meta.imprints.map(b=>{
    const a=b.addresses,buffer=(key,n)=>prog.f32.subarray(a[key]/4,a[key]/4+n);
    /*inkwarm:start*/const variants=typeof inkFaceIndices==='undefined'?null:inkFaceIndices[faceSlot++]?.map(i=>{
      const f=prog.meta.presentation.fonts[i];
      return {font:JSON.stringify(f.family),weight:String(f.weight??400)};
    });
    /*inkwarm:end*/return {b,/*inkwarm:start*/variants,/*inkwarm:end*//*inkfield:start*/field:b.field?buffer("field",4*b.field*b.field):null,/*inkfield:end*//*inkprofile:start*/profile:b.profile?buffer('profile',4*b.count):null,/*inkprofile:end*/fit:b.placement?buffer('fit',4):null,points:buffer('points',4*b.count),box:buffer('box',4),target:buffer('target',4),
      set:(k,n)=>{prog.i32[a[k]>>2]=n;},status:0,reads:0,clusters:0};
  });
  /*inkfield:start*/const versions=prog.inkVersions=new Map();
  function publishField(s,ink){
    if(!s.field)return;
    const side=s.b.field;
    /*inkwarm:start*/if(ink?.preparedField)s.field.set(ink.preparedField);
    else /*inkwarm:end*/if(ink?.status===1)writeInkField(s.field,ink.grid,side,ink.width/ink.height);
    else s.field.fill(0);
    const at=s.b.addresses.field;
    versions.set(at,(versions.get(at)??0)+1);
  }
  /*inkfield:end*//*inkmotion:start*/for(const s of slots)if(s.b.morph){
    const at=s.b.addresses.progress>>2;
    s.motion=inkMotion(s.points,s.b.morph,t=>{prog.f32[at]=t;}/*inkprofile:start*/,s.profile/*inkprofile:end*/);
  }
  /*inkmotion:end*//*inkbindings:end*/// Measure once per view, shared by every fit declaration. Ratios and
  // positions are in CSS pixels until the final conversion to stage UV.
  function regions(area){
    const {head,nav,screen}=layout;
    const h=head.getBoundingClientRect(),n=nav.getBoundingClientRect();
    const x=h.width?h.left:area.left,y=h.height?h.bottom:area.top;
    const bounds=[x,y,h.width||area.width,(n.height?n.top:area.bottom)-y];
    const obstacles=[];
    for(const el of screen.children){
      const r=el.getBoundingClientRect();
      if(r.width&&r.height)obstacles.push([r.left,r.top,r.width,r.height]);
    }
    /*callouts:start*/for(const r of layout.zones?.()??[])if(r.width&&r.height)
      obstacles.push([r.left,r.top,r.width,r.height]);
    /*callouts:end*/return {bounds,obstacles};
  }
  function place(s,area,room){
    const {bounds,obstacles}=room;
    const ratio=s.width/s.height;
    const key=[ratio,...bounds,...obstacles.flat(),area.left,area.top,area.width,area.height];
    if(s.key&&key.length===s.key.length&&key.every((n,i)=>n===s.key[i]))return;
    s.key=key;s.solves=(s.solves||0)+1;
    const f=fitInk(bounds,obstacles,ratio);
    if(!f){s.fit.fill(0);return;}
    rect(s.fit,{left:f[0],top:f[1],width:f[2],height:f[3]},area);
  }
  /*inkbindings:start*/const warned=ui.api.diagnose;
  ui.api.diagnose=()=>[...warned(),...slots.filter(s=>s.status<0).map(({b,status})=>({
    code:'IMPRINT',object:b.owner,run:b.run,status,
    reason:['','文字不可见或无墨迹','需要横排单行文字','采样资源不足','数据和图表不同步'][-status],
    help:'检查字体、文字片段和图表数据绑定'})),
    ...slots.filter(s=>s.status===1&&s.fit&&!s.fit[3]).map(({b})=>({
      code:'IMPRINT_FIT',object:b.owner,run:b.run,reason:'没有可放置字形的空白区域',
      help:'检查正文和图表是否占满演示区域，或用原有正文显示读数'}))];
  ui.api.imprint=name=>{
    const slot=slots.find(s=>s.b.name===name);
    if(!slot)return null;
    const {b,status,reads,clusters,box,target}=slot;
    return {name,owner:b.owner,run:b.run,chart:b.chart,key:b.key,path:b.text,status,reads,clusters,
      points:b.count,/*inkfield:start*/...(b.field?{field:b.field}:{}),/*inkfield:end*//*inkprofile:start*/...(slot.profile?{profile:true,cacheHits:slot.hits??0}:{}),/*inkwarm:start*/...(slot.field&&slot.motion?{prefetched:slot.prefetched??0}:{}),/*inkwarm:end*//*inkprofile:end*/box:[...box],target:[...target],text:slot.text??'',value:slot.value??'',
      ...(slot.fit?{fit:[...slot.fit],solves:slot.solves??0}:{}),
      /*inkmotion:start*/...slot.motion?.info(),
      /*inkmotion:end*/selected:!!prog.i32[b.addresses.selected>>2]};
  };
  const wired=new WeakSet();
  function connect(el,b,s){
    if(!b.chart||wired.has(el))return;
    wired.add(el);
    el.setAttribute('role','button');el.tabIndex=0;
    el.style.pointerEvents='auto';el.style.cursor='pointer';
    const activate=()=>{if(s.el===el&&s.status===1)select(b.chart,b.key);};
    el.addEventListener('click',activate,{signal});
    el.addEventListener('keydown',e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();e.stopPropagation();if(!e.repeat)activate();}
    },{signal});
  }
  /*inkbindings:end*/function rect(dst,r,stageBox){
    dst[0]=(r.left-stageBox.left)/stageBox.width;
    dst[1]=(r.top-stageBox.top)/stageBox.height;
    dst[2]=r.width/stageBox.width;
    dst[3]=r.height/stageBox.height;
  }
  /*inkbindings:start*/function clear(s,status){
    if(s.status!==status||s.el){
      if(s.el&&s.b.chart){s.el.setAttribute('aria-pressed','false');s.el.setAttribute('aria-disabled','true');}
      /*inkfield:start*/publishField(s);
      /*inkfield:end*/s.box.fill(0);s.target.fill(0);s.points.fill(0);/*inkprofile:start*/s.profile?.fill(0);/*inkprofile:end*/s.fit?.fill(0);s.key=null;
      s.set('clusters',0);s.set('selected',0);s.set('status',status);
    }
    /*inkmotion:start*/s.motion?.reset();
    /*inkmotion:end*//*inkprofile:start*/if(s.profile/*inkfield:start*/||s.field/*inkfield:end*/)s.lastOwner=null;
    /*inkprofile:end*/s.status=status;s.clusters=0;s.el=null;s.text=s.value='';
  }
  function refresh(s,area){
    const {b}=s;
    const owner=node(b.owner);
    if(!owner)return clear(s,0);
    const el=owner.querySelector('[data-run="'+b.run+'"]');
    if(!el||!area.width||!area.height)return clear(s,-1);
    const chart=b.chart&&node(b.chart);
    const mark=chart?.querySelector('[data-key="'+b.key+'"] [data-mark="mark"]');
    const value=bind(b.text);
    const r=el.getBoundingClientRect(),t=mark?.getBoundingClientRect();
    if(b.chart){
      const type=chart?.dataset.chartType;
      if(!mark||mark.localName!=='rect'||mark.dataset.value!==value||chart.dataset.error||
          !['bar','column'].includes(type)||!(type==='column'?t.width:t.height))return clear(s,-4);
      connect(el,b,s);
      if(el.hasAttribute('aria-disabled'))el.removeAttribute('aria-disabled');
    }
    const style=doc.defaultView.getComputedStyle(el);
    const sig=[el.textContent,r.width,r.height,style.font,style.fontVariantNumeric,style.letterSpacing,
      style.visibility,style.direction,style.fontFeatureSettings,fontEpoch/*inkprofile:start*/,
      ...(/*inkfield:start*/s.field||/*inkfield:end*/s.profile?[profileEpoch,style.fontFamily,style.fontWeight,style.fontSize,style.fontStyle,
        style.fontKerning,style.fontVariantCaps,style.fontStretch,style.fontVariationSettings,style.textTransform,
        style.writingMode,style.transform,style.scale,style.rotate,style.perspective,el.currentCSSZoom,
        el.isConnected,el.childNodes?.length,el.firstChild?.nodeType,el.closest?.('[lang]')?.lang]:[])/*inkprofile:end*/].join('\0');
    /*inkprofile:start*/if(/*inkfield:start*/(s.field||/*inkfield:end*/s.profile/*inkfield:start*/)/*inkfield:end*/&&(s.el!==el||s.lastOwner!==owner||s.generation!==prog.story.generation||
       s.fontEpoch!==fontEpoch||s.profileEpoch!==profileEpoch)){
      s.scope=++nextScope;s.fontEpoch=fontEpoch;s.profileEpoch=profileEpoch;s.sig=null;
      if(!s.motion){s.generation=prog.story.generation;s.lastOwner=owner;}
    }
    /*inkprofile:end*//*inkmotion:start*/if(s.motion){
      s.now=prog.story.clock().simulation;
      if(s.generation!==prog.story.generation||s.lastOwner!==owner||s.now<s.lastTime){
        s.motion.reset();s.sig=null;
      }
      s.generation=prog.story.generation;s.lastOwner=owner;s.lastTime=s.now;
      s.motion.advance(s.now);
    }
    /*inkmotion:end*/if(el!==s.el||sig!==s.sig){
      /*inkwarm:start*/const forms=s.variants,prior=s.lastInk?.scope===s.scope?s.lastInk:null;
      const index=forms&&fonts?.status==='loaded'?
        forms.findIndex(v=>v.weight===style.fontWeight&&v.font===style.fontFamily):-1;
      const face=index>=0?{...forms[index],owner:b.owner+'.'+b.run,epoch:[fontEpoch,profileEpoch]}:null;
      /*inkwarm:end*/const ink=sample(el,b.count/*inkprofile:start*/,/*inkfield:start*/b.field||/*inkfield:end*/b.profile?inkProfile:null,
        fonts?.status==='loading'?undefined:s.scope/*inkfield:start*/,b.field/*inkwarm:start*/,undefined,face,prior/*inkwarm:end*//*inkfield:end*//*inkprofile:end*/);/*inkfield:start*/
      publishField(s,ink);/*inkwarm:start*/
      s.lastInk=null;
      if(ink.preparedField){
        s.prefetched=(s.prefetched??0)+1;
        warm?.release(ink.preparedField);
      }
      if(warm&&s.motion&&s.field&&ink.status===1&&(face||style.fontVariantNumeric==='tabular-nums')&&fonts?.status==='loaded'){
        const current=el.textContent,scope=s.scope;
        const next=face&&forms[(index+1)%forms.length];
        const available=next&&Array.from(fonts).some(f=>f.status==='loaded'&&f.family===next.font&&f.weight===next.weight);
        const hint=available?{...face,...next,predict:true}:null;
        const tabular=style.fontVariantNumeric==='tabular-nums';
        // Retain source order only where a numeric transition can use it.
        const origin=s.lastInk=!face&&tabular&&ink.cacheKey&&warm.eligible(current,b.count,b.field)?
          {key:ink.cacheKey,text:current,scope}:null;
        warm.schedule(current,s.text,guess=>{
          if(s.el===el&&s.scope===scope&&el.textContent===current&&fonts.status==='loaded'&&
             s.fontEpoch===fontEpoch&&s.profileEpoch===profileEpoch)
            sample(el,b.count,inkProfile,scope,b.field,guess,guess?face:hint,origin);
        },hint,tabular);
      }/*inkwarm:end*//*inkfield:end*/
      /*inkprofile:start*/if(ink.cached)s.hits=(s.hits??0)+1;
      /*inkprofile:end*/s.reads++;s.el=el;s.sig=sig;s.status=ink.status;
      /*inkmotion:start*/if(s.motion)s.motion.retarget(ink,s.now,el.textContent,r.width/r.height/*inkwarm:start*/,!!s.lastInk/*inkwarm:end*/);else
      /*inkmotion:end*/s.points.set(ink.points);/*inkprofile:start*/
      if(s.profile&&!s.motion){
        if(ink.status===1)s.profile.set(ink.profile);
        else s.profile.fill(0);
      }
      /*inkprofile:end*/s.clusters=ink.status===1?ink.clusters:0;
      s.set('clusters',s.clusters);s.set('status',s.status);
    }
    const active=!!mark&&s.status===1&&selected()===b.key;
    s.set('selected',Number(active));
    if(mark&&el.getAttribute('aria-pressed')!==String(active))el.setAttribute('aria-pressed',String(active));
    s.value=value;s.text=el.textContent;
    if(s.status===1){
      if(s.fit){s.width=r.width;s.height=r.height;}
      rect(s.box,r,area);
      if(t)rect(s.target,t,area);
    }else{s.box.fill(0);s.target.fill(0);s.fit?.fill(0);s.key=null;}
  }
  /*inkbindings:end*/const draw=ui.frame,view=prog.X.view;
  // The same hook is used for normal rendering, manual frames, view-dependent
  // compute and readback. Never increment the story clock in a view.
  prog.X={...prog.X,view(alpha,w,h){
    draw(true);
    const area=stage.getBoundingClientRect();
    let room;
    /*layoutslots:start*/if(spaces)for(const s of spaces){
      if(area.width>0&&area.height>0)place(s,area,room??=regions(area));
      else{s.fit.fill(0);s.key=null;}
    }
    /*layoutslots:end*//*inkbindings:start*/for(const slot of slots){
      refresh(slot,area);
      if(slot.fit&&slot.status===1)place(slot,area,room??=regions(area));
    }
    /*inkbindings:end*/return view(alpha,w,h);
  }};
  ui.frame=prog.story.notify;
}
