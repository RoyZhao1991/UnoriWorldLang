/*decimalimport:start*/import {fixedDisplay} from './decimal-display.js';
/*decimalimport:end*/// Responsive presentation layer. The simulator owns clocks; no independent animation loop.
export function mountPresentation(stage,story,initialActivity){
  const {spec,api,clock}=story,{chapters}=spec;
  const abort=new AbortController(),on=(el,name,f)=>el.addEventListener(name,f,{signal:abort.signal});
  function el(parent,tag,cls,text){
    const x=document.createElement(tag);
    if(cls)x.className=cls;
    if(text!=null)x.textContent=text;
    parent.append(x);return x;
  }
  const root=el(stage,'div',spec.theme??'light');root.id='story';
  root.lang=spec.lang??'zh-CN';root.setAttribute('role','region');root.setAttribute('aria-label',document.title);
  /*fontface:start*/const family=name=>spec.fonts?.some(f=>f.family===name)?JSON.stringify(name):name;
  /*fontface:end*/for(const [key,v] of Object.entries({accent:spec.accent,ink:spec.foreground,paper:spec.background,face:/*fontface:start*/family(/*fontface:end*/spec.font/*fontface:start*/)/*fontface:end*/}))if(v)root.style.setProperty('--'+key,v);
  stage.style.backgroundColor=spec.background??(spec.theme==='dark'?'#081727':'#f6f5f0');
  /*fontface:start*/if(spec.fonts?.some(f=>f.family===spec.font))root.style.fontSynthesis='none';
  /*fontface:end*/const fonts=(spec.fonts??[]).map(f=>{
    const face=new FontFace(f.family,'url('+f.src+')',{weight:String(f.weight??400)});
    document.fonts.add(face);face.load();return face;
  });
  const head=el(root,'header','brand'),brand=el(head,'span','',spec.brand),tag=el(head,'span','',spec.subtitle);
  const screen=el(root,'section','screen'),nav=el(root,'nav','nav'),sheet=el(root,'aside','sheet'),note=el(root,'div','notice');
  sheet.hidden=note.hidden=true;
  head.hidden=!spec.brand&&!spec.subtitle;
  nav.hidden=spec.toolbar===false;
  const charts=new Map(),records=new Map();
  const media=spec.media?storyMedia(root,story,initialActivity):null;
  const extension=spec.extension?extensionSlot(root,story):null;
  if(extension)story.attach(extension);
  /*callouts:start*/const notes=spec.hasCallouts?createCallouts(root,screen,charts,send,labelProgram):null;
  /*callouts:end*/const typography=typeof createTypography==='function'?createTypography(root,spec/*glyphmaps:start*/,()=>({chapter:current,overrides:state?.overrides})/*glyphmaps:end*/):null;
  let rev=-1,current,buttons=[],updates=[],active,state,timer,layoutDirty=true,watch=[],watchInputs=[],previousSample;
  const setText=(x,v)=>{const s=String(v??'');if(x.textContent!==s)x.textContent=s;};
  const path=(obj,key)=>String(key).split('.').reduce((o,k)=>o&&Object.hasOwn(o,k)?o[k]:undefined,obj);
  /*outputhints:start*/const outputHint=k=>{
    if(!spec.outputHints||!Object.hasOwn(spec.outputHints,k))return;
    const hint=spec.outputHints[k];
    return Array.isArray(hint)?hint[Number(state.outputs[k.split('.')[1]])]??'?':hint;
  };
  // Literal captions can contain braces. Only resolve declared hints here.
  function caption(target,value,alt=false){
    if(typeof value!=='string'||!value.includes('{'))return;
    updates.push(()=>{
      const text=value.replace(/\{([\w.-]+)\}/g,(whole,key)=>outputHint(key)??whole);
      if(alt){if(target.alt!==text)target.alt=text;}
      else setText(target,text);
    });
  }
  /*outputhints:end*/const bind=v=>typeof v!=='string'?v:v.replace(/\{([\w.-]+)\}/g,(_,k)=>/*outputhints:start*/outputHint(k)??/*outputhints:end*/path(state,k)??'—');
  const datum=v=>typeof v==='string'&&/^\{[\w.-]+\}$/.test(v)&&/*outputhints:start*/outputHint(v.slice(1,-1))==null&&/*outputhints:end*/path(state,v.slice(1,-1))==null?null:bind(v);
  const button=(parent,label,fn,cls='')=>{
    const b=el(parent,'button',cls,label);b.type='button';b.onclick=fn;return b;
  };
  const show=msg=>{note.hidden=false;setText(note,msg);clearTimeout(timer);timer=setTimeout(()=>note.hidden=true,3000);};
  function send(action,args={}){
    const r=story.send(action,args);
    if(r.status!=='applied')show(r.reason);
    return r.status==='applied';
  }
  function choose(c){
    sheet.hidden=true;
    send('jump',{key:c.id});
  }
  const art={
    menu:'M3 5h18M3 12h18M3 19h18',back:'m15 5-7 7 7 7',next:'m9 5 7 7-7 7',
    resume:'M6 4 20 12 6 20Z',pause:'M8 5v14M16 5v14',expand:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5'
  };
  function icon(kind,title,fn){
    const b=button(nav,'',fn,kind),svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');
    p.setAttribute('d',art[kind]);p.setAttribute('stroke-width','1.8');p.setAttribute('stroke-linecap','round');p.setAttribute('stroke-linejoin','round');
    /*boundkeys:start*/const code={back:'ArrowLeft',next:'ArrowRight',expand:'KeyF'}[kind];
    if(spec.boundKeys?.includes(code))title=title.split('  ')[0];
    /*boundkeys:end*/svg.append(p);b.append(svg);b.title=title;b.setAttribute('aria-label',title);return b;
  }
  const menu=icon('menu','章节目录',()=>sheet.hidden=!sheet.hidden);
  const count=el(nav,'span','count'),position=el(nav,'span','position'),meter=el(nav,'div','meter');
  const pad=n=>String(n).padStart(2,'0');
  const slices=chapters.map((c,i)=>{
    buttons.push(button(sheet,pad(i+1)+'　'+(c.label||c.title||c.id),()=>choose(c)));
    const b=button(meter,'',()=>choose(c));b.title=c.title||c.id;b.setAttribute('aria-label',b.title);return b;
  });
  icon('back','上一章  ←',()=>send('back'));
  const play=icon('resume','播放',()=>send(clock().paused?'resume':'pause'));
  icon('next','下一章  →',()=>send('next'));
  const fullscreen=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen?.().catch(()=>show('浏览器未允许全屏'));
  icon('expand','全屏  F',fullscreen);
  on(document,'pointerdown',e=>{if(!sheet.contains(e.target)&&!menu.contains(e.target))sheet.hidden=true;});
  on(document,'keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.repeat||e.target.matches('input,select,textarea,[contenteditable]'))return;
    /*boundkeys:start*/if(spec.boundKeys?.includes(e.code))return;
    /*boundkeys:end*/if(e.code==='Escape'){sheet.hidden=true;return;}
    if(e.code==='Space'&&e.target.matches('button'))return;
    const action={ArrowRight:'next',PageDown:'next',ArrowLeft:'back',PageUp:'back',Space:clock().paused?'resume':'pause'}[e.code];
    if(action){e.preventDefault();e.stopPropagation();send(action);}
    if(e.code==='Home')choose(chapters[0]);
    if(e.code==='End')choose(chapters.at(-1));
    if(e.code==='KeyF')fullscreen();
  });
  function renderChart(x,n){
    const drill=(key,row)=>{
      if(n.drill){
        const dimension=n.drill.find(k=>!Object.hasOwn(state.filter,k));
        if(dimension&&row?.[dimension]!=null)send('filter',{value:{...state.filter,[dimension]:row[dimension]}});
      }
    };
    const chart=createChart(x,{/*fontface:start*/font:family(spec.font),/*fontface:end*//*decimalruns:start*/
      format:n.format?.decimals!==undefined?v=>fixedDisplay(v,n.format):undefined,
      /*decimalruns:end*/onSelect:(key,row)=>{
      const args={key};
      if(n.select&&row&&row[n.select.field]!=null){
        const k=n.select.control,v=row[n.select.field],f=spec.controls[k];
        args.changes={[k]:typeof v==='string'&&v.trim()&&['i32','f32'].includes(f.type)?Number(v):v};
      }
      if(!send('select',args))chart.select(chart.snapshot().points.some(p=>p.key===state.selected)?state.selected:null);
    },onDrill:drill});
    charts.set(n.id,chart);
    let prior,invalid;
    updates.push(()=>{
      const type=state.overrides[n.id]?.type??n.type;
      const group=n.drill?.find(k=>!Object.hasOwn(state.filter,k))??n.group;
      let rows=n.rows;
      if(n.fields)rows=n.fields.map(f=>({key:f.key,label:f.label,value:path(state,f.path??'totals.'+f.key)}));
      else if(n.dataset||group){
        rows=(group?api.query({op:'groups',key:group}):api.query({op:'rows',sort:n.sort,desc:n.desc})).map(r=>({
          ...r,key:String(r[group??spec.ledger.key]),label:String(r[group??n.labelKey??spec.ledger.key]),value:r[n.measure]
        }));
      }else rows=rows.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,datum(v)])));
      const sig=JSON.stringify([type,rows/*outputhints:start*/,bind(n.title)/*outputhints:end*/]);
      if(invalid===sig)return;
      if(prior!==sig){
        try{chart.update({...n,type,theme:spec.theme,rows,title:bind(n.title),duration:prior?n.duration??.4:0});}
        catch(e){
          invalid=sig;x.dataset.error=e.message;show(n.id+' · '+e.message);return;
        }
        /*imprints:start*/x.dataset.chartType=type;
        /*imprints:end*/prior=sig;
      }
      if(invalid){invalid=null;delete x.dataset.error;}
      chart.select(rows.some(r=>r.key===state.selected)?state.selected:null);
    });
  }
  function renderControl(x,n){
    const k=n.control,f=spec.controls[k];
    const l=el(x,'label','',n.label??f.label??k);
    /*outputhints:start*/caption(l,n.label);/*outputhints:end*/
    const a=el(x,'input'),val=el(x,'output');
    a.id='field-'+n.id;l.htmlFor=a.id;
    a.type=f.type==='bool'?'checkbox':f.type==='text'?'text':'range';
    a.min=n.min??f.min??0;a.max=n.max??f.max??100;a.step=n.step??f.step??1;
    const get=()=>f.type==='bool'?a.checked:['text','integer','percent','decimal'].includes(f.type)?a.value:a.valueAsNumber;
    a.oninput=()=>{const value=get();if(state.owners[k]!=='user'&&!send('claim',{key:k}))return;send('set',{changes:{[k]:value}});};
    a.onchange=()=>{if(state.owners[k]==='user')send('release',{key:k});};
    updates.push(()=>{
      if(a.type==='checkbox')a.checked=state.values[k];else a.value=state.values[k];
      const v=state.values[k],digits=String(a.step).split('.')[1]?.length??0;
      setText(val,a.type==='range'?(f.type==='f32'?v.toFixed(digits):v)+(f.unit??''):'');
    });
  }
  function layout(x,n){
    if(n.layout==='row'||n.layout==='grid')x.classList.add(n.layout);
    if(n.columns)x.style.setProperty('--columns',n.columns);
    if(n.narrow)x.style.setProperty('--narrow',n.narrow);
  }
  function populate(parent,nodes){
    for(const n of nodes??[]){
      const x=el(parent,n.kind==='action'?'button':'div',n.kind);
      /*callouts:start*/if(n.pin)notes.add(x,n);
      /*callouts:end*/records.set(n.id,x);x.dataset.id=n.id;
      if(n.tone)x.classList.add(n.tone);
      if(n.align)x.style.textAlign=n.align;
      if(n.size)x.style.fontSize=n.size+'em';
      if(n.color)x.style.color=n.color;
      updates.push(()=>{
        const o=state.overrides[n.id]??{};
        x.hidden=!(o.visible??n.visible??true)||!!(n.if&&path(state,n.if)!==(n.equals??true));
        x.style.opacity=o.opacity??'';
        const pos=o.position??n.position;
        x.style.translate=pos?pos[0]+'px '+pos[1]+'px':'';
        x.style.rotate=o.angle!=null?o.angle+'deg':'';
        x.style.scale=o.scale??'';
      });
      const live=(target,v)=>updates.push(()=>setText(target,bind(v)));
      switch(n.kind){
        case 'group':layout(x,n);populate(x,n.nodes);break;
        case 'metric':{
          const caption=el(x,'span','caption'),line=el(x,'div','number'),num=el(line,'span'),suffix=el(line,'small');
          live(caption,n.label);live(suffix,n.unit);
          updates.push(()=>{
            const v=n.path?path(state,n.path):bind(n.value);
            if(x.dataset.value!==String(v))layoutDirty=true;
            setText(num,v??'—');x.dataset.value=String(v);x.classList.toggle('long',String(v).length>7);
          });
          if(n.note)live(el(x,'span','note'),n.note);break;
        }
        case 'source':{
          const link=el(x,n.url?'a':'strong','',n.label);
          /*outputhints:start*/caption(link,n.label);/*outputhints:end*/
          if(n.url){link.href=n.url;link.target='_blank';link.rel='noopener noreferrer';}
          if(n.text){
            const note=el(x,'div','note',n.text);
            /*outputhints:start*/caption(note,n.text);/*outputhints:end*/
          }
          break;
        }
        case 'list':{
          const ul=el(x,n.ordered?'ol':'ul');
          for(const item of n.items)live(el(ul,'li'),item);break;
        }
        case 'action':{
          /*fontface:start*/if(n.weight)x.style.fontWeight=n.weight;
          /*fontface:end*/live(x,n.label);
          if(n.active)updates.push(()=>{const active=path(state,n.active)===n.equals;x.classList.toggle('primary',active);x.setAttribute('aria-pressed',String(active));});
          x.onclick=()=>{for(const a of n.actions??[n])if(!send(a.action,{key:a.key,value:a.value,changes:a.changes,from:a.from,at:a.at}))break;};
          break;
        }
        case 'control':renderControl(x,n);break;
        case 'chart':/*chartheight:start*/if(n.maxHeight){
          const limit=n.maxHeight*100+'vh';
          x.style.minHeight='0';x.style.maxHeight=limit;
        }
        /*chartheight:end*/x.classList.add('interactive');renderChart(x,n);break;
        case 'image':{const img=el(x,'img');img.src=n.src;img.alt=n.label??'';
          /*outputhints:start*/caption(img,n.label,true);/*outputhints:end*/
          if(n.text)live(el(x,'p','note'),n.text);break;}
        case 'comparison':{
          x.classList.add('grid');
          for(const k of ['base','target','delta']){
            const cell=el(x,'div','metric');el(cell,'span','caption',n.labels?.[k]??{base:'原案',target:'对照',delta:'差额'}[k]);
            const num=el(cell,'div','number');updates.push(()=>setText(num,state.compare?.[k]?.[n.field]??'—'));
          }
          break;
        }
        default:{
          if(n.kind==='text'&&(n.rich||n.path||n.flow||n.motion||n.vertical)){
            updates.push(typography.mount(x,n,bind,k=>path(state,k)));break;
          }
          const tag=n.level===2?'h2':n.level===3?'h3':'p';
          const p=el(x,tag);
          updates.push(()=>setText(p,bind(state.overrides[n.id]?.text??n.text)));
        }
      }
    }
  }
  function compose(c){
    /*callouts:start*/notes?.chapter(c);
    /*callouts:end*/typography?.clear();
    for(const chart of charts.values())chart.destroy();
    records.clear();charts.clear();updates=[];
    screen.replaceChildren();screen.className='screen '+(c.layout??'column');
    screen.dataset.chapter=c.id;screen.classList.toggle('cover',!!c.cover);
    root.classList.toggle('featureScene',c.layout==='feature');
    head.hidden=(!spec.brand&&!spec.subtitle)||c.layout==='stage';
    root.classList.toggle('immersive',c.layout==='stage');
    screen.scrollTop=0;
    const intro=el(screen,'div','intro reveal');
    if(c.kicker)el(intro,'div','kicker',c.kicker);
    const title=el(intro,'h1'),body=c.body?el(intro,'p'):null;
    updates.push(()=>{setText(title,bind(c.title));if(body)setText(body,bind(c.body));});
    const content=el(screen,'div','content');layout(content,c);populate(content,c.nodes);
    const i=chapters.indexOf(c);
    setText(count,pad(i+1)+' / '+pad(chapters.length));setText(position,c.label??(c.layout==='stage'?c.title:''));
    buttons.forEach((b,j)=>{b.setAttribute('aria-current',i===j?'true':'false');slices[j].style.setProperty('--fill',j<i?1:0);});
    current=c;layoutDirty=true;
    const source=JSON.stringify(c);
    watch=Object.entries(api.schema).filter(([name,field])=>field.mode==='output'&&source.includes('outputs.'+name)).map(([name])=>name);
    watchInputs=Object.entries(spec.controls).filter(([name,f])=>source.includes('values.'+name)&&(f.bind||spec.tracks?.some(t=>t.control===name))).map(([name])=>name);
    previousSample=null;
  }
  function draw(){
    const c=story.chapter;
    if(c!==current)compose(c);
    const prev=state;
    state=api.state();
    if(state.issue&&state.issue.step!==prev?.issue?.step)show(state.issue.target+' · '+state.issue.reason);
    if(state.source&&state.source.status!=='embedded'){
      setText(tag,(state.source.status==='offline'?'离线快照':'在线数据')+' · '+state.source.id+' · '+state.source.asOf);
      head.hidden=false;head.classList.add('feed');
    }else if(head.classList.contains('feed')){head.classList.remove('feed');setText(tag,spec.subtitle);}
    if(prev&&prev.generation!==state.generation)media?.resetLive();
    media?.frame();
    for(const f of updates)f();/*callouts:start*/
    notes?.invalidate();/*callouts:end*/
    const n=state.paused?'resume':'pause';
    if(active!==n){
      play.querySelector('path').setAttribute('d',art[n]);
      play.title=state.paused?'自动播放  Space':'暂停  Space';play.setAttribute('aria-label',play.title);active=n;
    }
    rev=story.revision;
    if(layoutDirty){
      screen.classList.remove('scroll');
      if(screen.scrollHeight>screen.clientHeight+3)screen.classList.add('scroll');
      layoutDirty=false;
    }
  }
  const resize=new ResizeObserver(()=>{layoutDirty=true;});
  resize.observe(root);
  story.observe(draw);
  function frame(/*imprints:start*/preparing=false/*imprints:end*/){
    extension?.frame();
    if(watch.length||watchInputs.length){
      const sample=JSON.stringify([watch.length&&api.read(...watch),watchInputs.length&&story.readInputs(watchInputs)]);
      if(sample!==previousSample){rev=-1;previousSample=sample;}
    }
    if(rev!==story.revision||layoutDirty)draw();
    const t=clock();
    if(!t.paused||t.progress===0)slices[t.index].style.setProperty('--fill',Math.max(.12,t.progress));
    const dt=story.frameDelta();
    media?.frame();
    /*callouts:start*/notes?.frame(state,path);
    /*callouts:end*/typography?.frame(t);
    for(const chart of charts.values())chart.frame(dt);
    /*imprints:start*/if(!preparing)/*imprints:end*/story.notify();
  }
  return {frame,/*inkready:start*/fontsReady:Promise.allSettled(fonts.map(f=>f.loaded)),/*inkready:end*//*imprints:start*/layout:{head,screen,nav,/*callouts:start*/zones:notes?.zones,/*callouts:end*/node:id=>records.get(id),bind,selected:()=>state.selected,
    select:(id,key)=>charts.get(id)?.select(key,true),signal:abort.signal},/*imprints:end*/api:{/*callouts:start*/...notes?.api,/*callouts:end*/...media?.api,...extension?.api,chart:id=>charts.get(id)?.snapshot(),/*glyphmaps:start*/glyphCoverage:()=>typography?.glyphCoverage()??[],/*glyphmaps:end*/diagnose:()=>/*callouts:start*/[...(/*callouts:end*/typography?.diagnose()??[]/*callouts:start*/),...(notes?.diagnose()??[])]/*callouts:end*/},
    destroy(){story.observe(null);media?.destroy();extension?.destroy();clearTimeout(timer);abort.abort();resize.disconnect();
      /*callouts:start*/notes?.destroy();
      /*callouts:end*/typography?.destroy();for(const chart of charts.values())chart.destroy();for(const face of fonts)document.fonts.delete(face);root.remove();}};
}
