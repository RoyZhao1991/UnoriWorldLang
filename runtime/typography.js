/*glyphimport:start*/import {glyphInspector} from './glyphs.js';
/*glyphimport:end*//*decimalimport:start*/import {fixedDisplay} from './decimal-display.js';
/*decimalimport:end*/// Half-open UTF-16 offsets into the original bound text. Preserve copy,
// selection, accessibility and the author's spacing without control bytes.
export function paragraphBonds(text,units=[],atoms=[]){
  const standard=('千瓦时 兆瓦时 毫秒 微秒 纳秒 秒钟 秒 分钟 小时 天 年 月 日 千米 厘米 毫米 公里 米 平方米 立方米 平方公里 吨 千克 公斤 克 毫克 升 毫升 摄氏度 度 亿元 万元 元 亿 万 倍 个 人 次 台 帧 像素 点 '+
    'MB/s GB/s TB/s MiB/s GiB/s Mbps Gbps kbps fps FPS dpi px Hz kHz MHz GHz ns μs µs ms min h s km/h m/s km cm mm m² m³ m kg mg g L mL kWh kW MW W KiB MiB GiB TiB KB MB GB TB °C °F ℃ ℉ ° % ％ ‰').split(' ');
  const suffix=[...units,...standard].sort((a,b)=>b.length-a.length);
  const spans=[];
  // An optional space may bind a unit, but never crosses a paragraph.
  const number=/[+−±\-＋－]?[¥￥$€£]?[0-9０-９]+(?:[,，.．٫٬][0-9０-９]+)*(?:[eE][+\-−]?[0-9]+)?/gu;
  for(const match of text.matchAll(number)){
    const start=match.index,end=start+match[0].length;
    let at=end;
    while(/[ \u00a0\u202f\u2009]/u.test(text[at]??''))at++;
    const unit=suffix.find(u=>text.startsWith(u,at)&&
      !(/[a-zA-Z]$/.test(u)&&/[a-zA-Z]/.test(text[at+u.length]??'')));
    if(unit||end-start>1)spans.push([start,unit?at+unit.length:end]);
  }
  // Include whole grapheme clusters when protecting boundary punctuation.
  const open=/^[（［｛〈《「『【〔〖〘〚“‘]/u;
  const close=/^[，。；：！？、．）］｝〉》」』】〕〗〙〛”’…]/u;
  const parts=Intl.Segmenter?new Intl.Segmenter('und').segment(text):
    Array.from(text.matchAll(/\P{M}\p{M}*|\p{M}+/gu),m=>({index:m.index,segment:m[0]}));
  let prior;
  for(const {segment,index} of parts){
    if(!segment.trim()){prior=null;continue;}
    if(prior&&(open.test(prior.segment)||close.test(segment)))spans.push([prior.index,index+segment.length]);
    prior={segment,index};
  }
  // Expanding a bond to include a motion unit keeps its animation clock.
  // Standalone atoms still use their original layout.
  for(const [a,b] of atoms)spans.push([a,b,true]);
  spans.sort((a,b)=>a[0]-b[0]);
  const result=[];
  for(const [a,b,atom] of spans){
    const prev=result.at(-1);
    if(prev&&prev[1]>a){prev[1]=Math.max(b,prev[1]);prev[2]&&=atom;}
    else result.push([a,b,atom]);
  }
  return result.filter(r=>!r[2]).map(([a,b])=>[a,b]);
}

// Native shaping, line breaking and selection. The story clock is the only
// animation driver. Diagnostics are explicit, not a per-frame layout scan.
export function createTypography(root,spec={}/*glyphmaps:start*/,glyphContext/*glyphmaps:end*/) {
  const doc=root.ownerDocument, win=doc.defaultView;
  const svgNS='http://www.w3.org/2000/svg';
  const entries=new Map(), segmenters=new Map(), issues=new Map();
  let now={time:0,elapsed:0,simulation:0,index:0}, serial=0, dirty=true;
  const px=v=>typeof v==='number'?v+'px':v;
  const em=v=>typeof v==='number'?v+'em':v;
  const clamp=t=>Math.min(1,Math.max(0,t));
  const read=e=>win.getComputedStyle(e);
  const box=e=>e.getBoundingClientRect();
  const data=b=>[b.x,b.y,b.width,b.height].map(v=>+v.toFixed(2));
  const node=(p,tag,svg=false)=>{
    const x=svg?doc.createElementNS(svgNS,tag):doc.createElement(tag);
    p.append(x);return x;
  };
  const echoes=doc.createElement('style');
  echoes.textContent='[data-number-copy]::before{content:attr(data-number-copy);position:absolute;inset:0;opacity:var(--echo,0);pointer-events:none}';
  root.append(echoes);
  const sizeChange = new ResizeObserver(()=>{dirty=true;});
  sizeChange.observe(root);
  function parts(value,unit,lang) {
    if(unit==='paragraph')return value.split(/(\n+)/);
    if(!['word','line','char','glyph'].includes(unit))return [value];
    const granularity=unit==='word'?'word':'grapheme';
    if(!Intl.Segmenter)return Array.from(value);
    const key=lang+'|'+granularity;
    if(!segmenters.has(key))segmenters.set(key,new Intl.Segmenter(lang,{granularity}));
    return Array.from(segmenters.get(key).segment(value),item=>item.segment);
  }
  function style(x,n) {
    const s=x.style;
    if(n.color)s.color=n.color;
    if(n.font)s.fontFamily=/*fontface:start*/spec.fonts?.some(f=>f.family===n.font)?JSON.stringify(n.font):/*fontface:end*/n.font;
    if(n.weight)s.fontWeight=n.weight;
    if(n.size)s.fontSize=em(n.size);
    if(n.spacing!=null)s.letterSpacing=em(n.spacing);
    if(n.italic)s.fontStyle='italic';
    if(n.underline)s.textDecoration='underline';
    if(n.background)s.backgroundColor=n.background;
    if(n.lang)x.lang=n.lang;
    if(n.dir)x.dir=n.dir;
    if(n.nowrap)s.whiteSpace='nowrap';
  }
  function format(value,options) {
    const str=String(value??'');
    if(!options)return str;/*decimalruns:start*/
    if(options.decimals!==undefined)return fixedDisplay(str,options);/*decimalruns:end*/
    const match=str.match(/^([+-]?)(\d+)(\.\d+)?$/);
    if(!match)return str;
    // Decimal input never takes a detour through a binary float.
    const integer=options.group===false?match[2]:match[2].replace(/\B(?=(\d{3})+(?!\d))/g,',');
    let f=match[3]?.slice(1)??'';
    if(Number.isInteger(options.minDigits))f=f.padEnd(Math.min(24,options.minDigits),'0');
    return (options.prefix??'')+match[1]+integer+(f?'.'+f:'')+(options.suffix??'');
  }
  function pathLine(x,p){
    if(typeof p==='string')p={d:p};
    const svg=node(x,'svg',true);
    svg.setAttribute('viewBox',p.viewBox??'0 0 600 120');
    Object.assign(svg.style,{width:'100%',height:'auto',display:'block',position:'relative',overflow:'visible'});
    const path=node(svg,'path',true);
    let id;do{id='wl-text-guide-'+(++serial);}while(doc.getElementById(id));
    path.id=id;
    path.setAttribute('d',p.d);
    path.setAttribute('fill','none');
    if(p.stroke){path.setAttribute('stroke',p.stroke);path.setAttribute('stroke-width',p.width??1);}
    const text=node(svg,'text',true);
    text.setAttribute('fill','currentColor');
    text.setAttribute('text-anchor',p.anchor??'middle');
    const track=node(text,'textPath',true);
    track.setAttribute('startOffset',p.offset??'50%');
    track.setAttribute('href','#'+path.id);
    return track;
  }
  function trackOf(item){
    const t=item.motion;
    if(!t?.target)return;
    const chart=root.querySelector('[data-id="'+CSS.escape(t.target)+'"]');
    const group=chart?.querySelector('[data-key="'+CSS.escape(String(t.key))+'"]');
    const q=t.series?'[data-series="'+CSS.escape(t.series)+'"]':'';
    const mark=group?.querySelector('[data-mark="mark"]'+q);
    if(!mark)return;
    const label=group.querySelector('[data-mark="number"]'+q);
    return {mark,label};
  }
  function unitNodes(run,value) {
    const {el,motion,svg}=run;
    el.replaceChildren();
    run.units=[];
    if(!motion){el.textContent=value;return;}
    let i=0;
    for(const str of parts(value,motion.unit,el.lang||root.lang||'zh-CN')){
      if(!str)continue;
      if(/^\s+$/u.test(str)){el.append(doc.createTextNode(str));continue;}
      const part=node(el,svg?'tspan':'span',svg);
      part.textContent=str;
      part.dataset.unit=motion.unit??'run';
      if(!svg)Object.assign(part.style,{display:'inline-block',transformOrigin:'50% 50%'});
      else part.style.transformBox='fill-box';
      run.units.push({el:part,index:i++,last:null});
    }
  }
  function compose(host,runs,flow){
    const text=runs.map(r=>r.value).join('');
    const atoms=[],items=[];
    let at=0;
    for(const run of runs){
      const append=(str,child)=>{
        const start=at;
        at+=str.length;
        if(child||run.nowrap||run.motion?.target)atoms.push([start,at]);
        items.push({run,start,end:at,child});
      };
      if(run.motion&&!run.motion.target&&!run.nowrap){
        for(const child of run.children)append(child.textContent,child);
      }else append(run.value);
    }
    const bonds=paragraphBonds(text,flow.units,atoms);
    const fragment=doc.createDocumentFragment();
    let group=null,index=0,previous,last;
    for(const {run,start,end,child} of items){
      let pos=start;
      do{
        while(index<bonds.length&&pos>=bonds[index][1]){index++;group=null;}
        const bond=bonds[index],inside=bond&&pos>=bond[0];
        if(inside&&!group){
          group=node(fragment,'span');
          group.dataset.bond=String(bond[0]);
          Object.assign(group.style,{display:'inline-block',whiteSpace:'pre',overflowWrap:'normal',textIndent:'0'});
        }
        const parent=group??fragment;
        if(previous!==run||last.parentNode!==parent){
          const el=previous===run?run.el.cloneNode(false):run.el;
          if(child)el.replaceChildren();
          parent.append(el);
          previous=run;last=el;
        }
        const stop=bond?Math.min(end,inside?bond[1]:bond[0]):end;
        if(child)last.append(child);
        else if(!run.motion)last.textContent=text.slice(pos,stop);
        pos=stop;
      }while(pos<end);
    }
    host.replaceChildren(fragment);
  }
  function mount(x,n,bind,lookup=()=>null) {
    const flow=n.flow??{};
    const masks=[];
    const guide=n.path;
    const block=guide?pathLine(x,guide):node(x,n.level===2?'h2':n.level===3?'h3':'p');
    if(!guide) {
      Object.assign(block.style,{margin:'0',lineBreak:'strict',overflowWrap:'anywhere',whiteSpace:'pre-wrap',textWrap:'wrap',
        textIndent:em(flow.indent??0),lineHeight:String(flow.leading??n.leading??1.7),
        textAlign:n.align??'start',columnGap:em(flow.gap??1.8),maxWidth:em(flow.width??'100%')});
      if(n.vertical){
        block.style.writingMode=n.vertical==='lr'?'vertical-lr':'vertical-rl';
        block.style.textOrientation='mixed';block.style.height=px(flow.height??'12em');
        block.style.marginInline='auto';block.style.marginBlock='auto';
      }
      if(flow.columns>1){block.style.columnCount=String(flow.columns);block.style.columnWidth=em(flow.minColumn??14);}
      if(flow.balance)block.style.textWrap='balance';
      for(const a of flow.avoid??[]) {
        const zone=node(block,'span');
        if(a.bounds)masks.push({zone,path:a.bounds,gap:a.margin??10});
        zone.dataset.reserve=a.id??'';
        const w=px(a.width??110),h=px(a.height??110);
        Object.assign(zone.style,{display:'grid',placeItems:'center',gridTemplate:'minmax(0,1fr) / minmax(0,1fr)',float:a.side==='right'?'right':'left',
          width:w,height:h,marginBlockStart:px(a.y??0),marginInline:px(a.x??0),
          shapeOutside:a.shape??'inset(0)',shapeMargin:px(a.margin??10),textIndent:'0',
          clipPath:a.shape??'none',backgroundColor:a.background??'transparent',color:a.color??'inherit'});
        if(a.label)zone.textContent=a.label;
      }
    }
    style(block,{...n,size:null});
    const host=!guide&&flow.keepUnits?node(block,'span'):null;
    const rich=Array.isArray(n.rich)?n.rich:[{text:n.text}];
    const runs=rich.map((value,i)=>{
      const r=typeof value==='string'?{text:value}:value;
      const el=node(host??block,guide?'tspan':'span',!!guide);
      style(el,r);
      if(r.reserveDigits)Object.assign(el.style,{
        display:'inline-block',minInlineSize:r.reserveDigits+'ch',
        whiteSpace:'nowrap',fontVariantNumeric:'tabular-nums',textAlign:'end',textIndent:'0'
      });
      if(guide)el.setAttribute('fill','currentColor');
      el.dataset.run=String(r.id??i);
      const motion=r.motion??n.motion;
      if(motion?.target)Object.assign(el.style,{position:'relative',display:'inline-block',whiteSpace:'nowrap'});
      return {el,text:r.text,format:r.format,nowrap:r.reserveDigits||(r.nowrap??n.nowrap),motion,svg:!!guide,units:[],value:null};
    });
    const item={x,n,block,runs,masks,lookup};
    entries.set(x,item);sizeChange.observe(x);
    return ()=>{
      for(const m of masks){
        const rect=lookup(m.path);
        const signature=String(rect);
        if(m.signature!==signature){m.signature=signature;dirty=true;}
      }
      let changed=false;
      for(const run of runs){
        const source=bind(run.text);
        /*decimalruns:start*/if(run.format?.decimals!==undefined){
          if(run.value!==null&&run.source===source)continue;
          // A changed chart reading can keep exactly the same visible ink.
          run.source=source;
          if(run.motion?.target)dirty=true;
        }
        /*decimalruns:end*/const val=format(source,run.format);
        if(val===run.value)continue;
        if(!changed && run.value!==null && x.isConnected) {
          item.previous=box(x);
          item.saved=[];
          // Reflow only neighboring words of a changed run, using measured positions.
          if(flow.transition>0)for(const other of runs)if(other!==run&&!other.motion) {
            const b=box(other.el);
            if(b.width>0 && other.el.getClientRects().length===1)item.saved.push([other.el,b]);
          }
        }
        run.value=val; run.source=source;
        if(run.motion?.target)run.el.dataset.numberCopy=val;
        unitNodes(run,val);
        if(host&&run.motion)run.children=Array.from(run.el.childNodes);
        changed=true;
      }
      if(changed) {
        if(host)compose(host,runs,flow);
        x.setAttribute('aria-label',runs.map(r=>r.value).join(''));
        dirty=true;
      }
    };
  }
  function issue(code,x,reason,help,details={}) {
    const target=x.closest('[data-id]')??x;
    const id=target.dataset.id??target.id??'';
    const object=id||target.classList[0]||target.localName;
    return {code,object,reason,help,bounds:data(box(x)),chapter:now.index,time:now.time,...details};
  }
  function refresh(item) {
    const {x,n,runs}=item;
    if(x.hidden)return;
    // A vec4 output supplies the camera projection in normalized stage space.
    // Reserve the nearer edge up to the far side of the object. A single
    // native line breaker keeps punctuation, runs and hit boxes together.
    for(const {zone,path,gap} of item.masks){
      const r=item.lookup(path);
      if(!Array.isArray(r)||r.length!==4||!r.every(Number.isFinite)){zone.hidden=true;zone.style.display='none';continue;}
      const stage=box(root),b=box(item.block);
      const left=stage.left+r[0]*stage.width-b.left,right=left+r[2]*stage.width;
      const top=stage.top+r[1]*stage.height-b.top,bottom=top+r[3]*stage.height;
      zone.hidden=right<=0||left>=b.width||bottom<=0||r[2]<=0||r[3]<=0;
      zone.style.display=zone.hidden?'none':'grid';
      if(zone.hidden)continue;
      const onLeft=left+right<=b.width;
      const width=Math.min(b.width,onLeft?right:b.width-left);
      Object.assign(zone.style,{float:onLeft?'left':'right',height:px(Math.ceil(bottom)),
        width:px(Math.ceil(width)),marginBlockStart:'0',marginInline:onLeft?'0 '+px(gap):px(gap)+' 0',marginBlockEnd:px(gap),
        shapeOutside:'inset('+Math.max(0,Math.floor(top))+'px 0 0 0)'});
    }
    for(const zone of item.block.querySelectorAll('[data-reserve]')){
      const id=zone.dataset.reserve;
      if(!id||zone.children.length)continue;
      const target=root.querySelector('[data-id="'+CSS.escape(id)+'"]');
      if(target && target!==x && !target.contains(zone) && !zone.contains(target)){
        zone.replaceChildren(target);
        Object.assign(target.style,{width:'100%',height:'100%',minWidth:'0',minHeight:'0'});
      }
    }
    if(item.previous) {
      const prev=item.previous,b=box(x);
      const jump=Math.max(Math.abs(prev.x-b.x),Math.abs(prev.y-b.y),Math.abs(prev.height-b.height));
      if(/*callouts:start*/!n.pin&&/*callouts:end*/jump>Math.max(8,.55*parseFloat(read(x).fontSize)))issues.set(n.id,issue('LAYOUT_SHIFT',x,'内容更新改变版面位置或高度','预留稳定的数值宽度或分配固定行数',{before:data(prev),delta:jump}));
      if(item.saved?.length) {
        item.reflow=item.saved.map(([el,old])=>{
          const pos=box(el);
          return {el,x:old.x-pos.x,y:old.y-pos.y};
        }).filter(k=>Math.abs(k.x)+Math.abs(k.y)>1);
        item.started=now.simulation;
      }
      item.previous=null;item.saved=null;
    }
    let index=0, line=-1,lastY;
    for(const run of runs)if(run.motion){
      const m=run.motion;
      if(m!==n.motion)index=0;
      run.target=trackOf(run);
      for(const u of run.units) {
        const el=u.el;
        if(m.unit==='line'){
          const at=n.vertical?el.offsetLeft:el.offsetTop;
          if(lastY!==at){lastY=at;line++;}
          u.index=line;
        } else u.index=index++;
        u.last=null;
        if(run.target) {
          el.style.transform='none';
          const b=box(el), end=box(run.target.label??run.target.mark);
          u.dx=end.x+end.width/2-b.x-b.width/2;
          u.dy=run.target.label ? end.y+end.height/2-b.y-b.height/2 : end.y-b.y-b.height;
        }
      }
    }
  }
  function motion(run,t) {
    const m=run.motion;
    const source=m.clock==='simulation'?t.simulation:m.clock==='time'?t.time:t.elapsed;
    const from=m.from??{},to=m.to??{};
    const ease=m.easing==='spring';
    for(const u of run.units) {
      const progress=clamp((source-(m.delay??0)-u.index*(m.stagger??.045))/Math.max(.001,m.duration??.72));
      if(progress===u.last)continue;
      u.last=progress;
      const p=ease && progress<1 ? 1-Math.exp(-(m.damping??6.8)*progress)*Math.cos((m.frequency??11)*progress) :
        progress*progress*(3-2*progress);
      const blend=(a,b)=>a+(b-a)*p;
      let x=blend(from.x??0,to.x??0),y=blend(from.y??0,to.y??0);
      let z=blend(from.z??0,to.z??0);
      let scale=blend(from.scale??1,to.scale??1);
      let opacity=clamp(blend(from.opacity??0,to.opacity??1));
      if (m.path?.length>1) {
        const phase=progress*(m.path.length-1),i=Math.min(m.path.length-2,Math.floor(phase));
        const a=m.path[i],b=m.path[i+1];
        const at=k=>(a[k]??0)+((b[k]??0)-(a[k]??0))*(phase-i);
        x+=at(0);y+=at(1);z+=at(2);
      }
      if(run.target) {
        const {mark,label}=run.target;
        run.el.style.setProperty('--echo',String(clamp((progress-.08)/.18)));
        x+=p*u.dx;y+=p*u.dy;
        scale*=1+(m.peak??1.6)*Math.sin(Math.PI*progress);
        opacity*=clamp((1-progress)/.22);
        mark.style.transformBox='fill-box';
        mark.style.transformOrigin='center bottom';
        mark.style.transform='scaleY('+clamp((p-.2)/.8)+')';
        if(label)label.style.opacity=String(clamp((progress-.78)/.22));
      }
      const s=u.el.style;
      s.opacity=String(opacity);
      s.transform='perspective(900px) translate3d('+x+'px,'+y+'px,'+z+'px) rotate('+blend(from.rotate??0,to.rotate??0)+'deg) scale('+scale+')';
    }
  }
  function frame(t) {
    now=t;
    for(const item of entries.values()){
      if(!root.contains(item.x)){sizeChange.unobserve(item.x);entries.delete(item.x);continue;}
      if(dirty)refresh(item);
      if(item.x.hidden)continue;
      for(const run of item.runs)if(run.motion)motion(run,t);
      if(item.reflow){
        const remain=1-clamp((t.simulation-item.started)/item.n.flow.transition);
        for(const u of item.reflow) {
          u.el.style.position=remain?'relative':'';
          u.el.style.left=remain?u.x*remain+'px':'';
          u.el.style.top=remain?u.y*remain+'px':'';
        }
        if(!remain)item.reflow=null;
      }
    }
    dirty=false;
  }
  /*glyphmaps:start*/let inspectGlyphs;
  function textSources(){
    // Plain paragraphs and headings bypass mount(). Resolve the current
    // source only on demand, including changes restored from a saved state.
    const {chapter,overrides}=glyphContext?.()??{};
    const plain=new Map();
    function visit(nodes){
      for(const n of nodes??[]){
        if(n.kind==='group')visit(n.nodes);
        if(n.kind==='text')plain.set(n.id,overrides?.[n.id]?.text??n.text);
        if(n.kind==='action')plain.set(n.id,n.label);
      }
    }
    visit(chapter?.nodes);
    return el=>{
      if(el.dataset.id!==undefined)return plain.get(el.dataset.id);
      if(el.localName==='h1')return chapter?.title;
      if(el.matches('.intro>p'))return chapter?.body;
    };
  }
  function glyphRows(nodes,item,source){
    inspectGlyphs??=glyphInspector(spec.fonts,
      typeof embeddedGlyphMaps==='function'?embeddedGlyphMaps():undefined);
    // keepUnits can split a run into several DOM fragments. Index both
    // originals and unambiguous clone IDs once for this diagnostic pass.
    const templates=new Map();
    for(const {el,text} of item?.runs??[]){
      const id=el.dataset.run;
      templates.set(el,text);
      templates.set(id,templates.has(id)?undefined:text);
    }
    const inputs=nodes.map(el=>{
      const id=el.dataset.run;
      const style=read(el);
      return {id,text:el.textContent,family:style.fontFamily,weight:style.fontWeight,transform:style.textTransform,template:item?templates.get(el)??templates.get(id):source(el)};
    });
    const rows=inspectGlyphs(inputs);
    return new Map(nodes.map((el,i)=>[el,rows[i]]));
  }
  function glyphCoverage(){
    if(!spec.fonts?.length||typeof glyphInspector!=='function')return [];
    const out=[],source=textSources();
    for(const x of root.querySelectorAll('[data-id],h1,.kicker,.intro>p,.brand,.nav')){
      if(x.closest('[hidden]')||!x.getClientRects().length||x.querySelector('[data-id]')||
          x.matches('.chart,.image,.nav,.brand'))continue;
      const list=x.querySelectorAll('[data-run]');
      for(const [el,row] of glyphRows(list.length?[...list]:[x],entries.get(x),source)){
        const target=el.closest('[data-id]')??el;
        const object=(target.dataset.id??target.id)||target.classList[0]||target.localName;
        if(row.glyphs.length)out.push({object,chapter:now.index,...row});
      }
    }
    return out;
  }
  /*glyphmaps:end*/function diagnose(){
    const out=[...issues.values()],seen=new Set();
    function add(code,x,reason,help,extra){
      const d=issue(code,x,reason,help,extra);
      const key=JSON.stringify([code,d.object,d.other,d.offset,d.run,d.points]);
      if(!seen.has(key)){out.push(d);seen.add(key);}
    }
    const under=(el,selector)=>el.closest(selector);
    const visible=x=>!under(x,'[hidden]')&&x.getClientRects().length>0;
    /*glyphmaps:start*/const source=spec.fonts?.length&&typeof glyphInspector==='function'?textSources():null;
    /*glyphmaps:end*/const candidates=Array.from(root.querySelectorAll('[data-id],h1,.kicker,.intro>p,.brand,.nav')).filter(visible);
    const viewport=box(root);
    const leaves=[];
    const pixel=doc.createElement('canvas').getContext('2d',{willReadFrequently:true});
    function luminance(c){
      pixel.fillStyle=c;
      pixel.clearRect(0,0,1,1);pixel.fillRect(0,0,1,1);
      const rgb=pixel.getImageData(0,0,1,1).data;
      const f=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
      return .2126*f(rgb[0]/255)+.7152*f(rgb[1]/255)+.0722*f(rgb[2]/255);
    }
    function contrast(x,s){
      let bg=spec.background??(spec.theme==='dark'?'#081727':'#f6f5f0');
      for(let p=x;p&&p!==root;p=p.parentElement) {
        const c=read(p).backgroundColor;
        if(c.startsWith('rgb(')){bg=c;break;}
      }
      const l=luminance(s.color),b=luminance(bg);
      return (Math.max(l,b)+.05)/(Math.min(l,b)+.05);
    }
    const head=root.querySelector('h1');
    const headSize=head&&visible(head)?parseFloat(read(head).fontSize):Infinity;
    for(const x of candidates){
      if(x.querySelector('[data-id]'))continue;
      const b=box(x),s=read(x),fs=parseFloat(s.fontSize);
      if(!b.width||!b.height)continue;
      const scroll=under(x,'.scroll');
      if (b.x<viewport.x-2||b.right>viewport.right+2||(!scroll&&(b.y<viewport.y-2||b.bottom>viewport.bottom+2)) || x.scrollWidth>x.clientWidth+2)
        add('OVERFLOW',x,'对象超出可见区域','缩短长词、允许换行或改变列数');
      const item=entries.get(x);
      if(item?.n.flow?.keepUnits){
        const p=item.block;
        for(const group of p.querySelectorAll('[data-bond]')){
          const vertical=!!item.n.vertical;
          const limit=vertical?p.clientHeight:p.clientWidth;
          const extent=vertical?group.offsetHeight:group.offsetWidth;
          if(limit&&extent>limit+1)add('UNBREAKABLE',group,'数值或标点组合超过可用行宽',
            '扩展文字区域或缩短单位',{text:group.textContent,offset:+group.dataset.bond,extent,limit});
        }
      }
      if(!x.classList.contains('label'))leaves.push([x,b]);
      if(x.matches('h2,h3,.text')&&fs>=headSize&&!x.querySelector('[data-unit]'))
        add('HIERARCHY',x,'正文与主标题字号没有区分','调整标题与正文的字号和字重');
      if(x.matches('.chart,.image,.nav,.brand'))continue;
      const texts=x.querySelectorAll('[data-run]');
      /*glyphmaps:start*/const observed=source?glyphRows(texts.length?[...texts]:[x],item,source):null;
      /*glyphmaps:end*/for (const el of texts.length?texts:[x]) {
        const style=read(el),sz=parseFloat(style.fontSize);
        if(!el.textContent.trim()||!(sz>0))continue;
        if(sz<12)add('SMALL_FONT',el,'文字小于 12 CSS 像素','为小屏设置最小可读字号',{px:sz});
        const ratio=contrast(el,style);
        if(ratio<(sz>=24 || sz>=18.66 && +style.fontWeight>=700 ? 3:4.5))
          add('CONTRAST',el,'当前前景与背景的亮度差偏小','加深浅色底上的文字或减弱背景',{ratio:+ratio.toFixed(2)});
        /*glyphmaps:start*/if(observed){
          const row=observed.get(el),bad=row.glyphs.filter(g=>g.status==='missing'||g.status==='replacement');
          if(bad.length){
            const missing=bad.map(g=>g.c),current=row.kind==='binding'?'当前绑定文字':'正文';
            const reason=bad.every(g=>g.status==='replacement')?current+'含有替换字符':
              current+'有字符未被所声明的字体和字重覆盖';
            add('MISSING_GLYPH',el,reason,'核对文本和字重，补齐字体子集或声明备用字体',{
              font:row.font,weight:row.weight,faceWeight:row.faceWeight,run:row.run,
              kind:row.kind,bindings:row.bindings,text:row.text,missing,
              points:missing.map(c=>'U+'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')),
              evidence:bad,platformFallback:'unverified'});
          }
        }else{
        /*glyphmaps:end*/const primary=style.fontFamily.split(',')[0].trim().replace(/["']/g,'');
        const face=spec.fonts?.find(f=>f.family===primary&&f.coverage);
        const missing=face?Array.from(new Set(Array.from(el.textContent).filter(c=>c.trim()&&!face.coverage.includes(c)))):[];
        if(el.textContent.includes('\ufffd')&&!missing.includes('\ufffd'))missing.push('\ufffd');
        if(missing.length)add('MISSING_GLYPH',el,'包含替换字符或内嵌子集没有覆盖的字符','补齐字库子集或声明备用字体',{missing,font:primary,run:el.dataset.run,points:missing.map(c=>'U+'+c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'))});
      /*glyphmaps:start*/  }
      /*glyphmaps:end*/}
      if(x.textContent.length>32 && x.textContent.length*fs*fs>1.18*b.width*b.height)
        add('DENSITY',x,'文字数量与可用区域不匹配','分段、分栏或扩展内容区域');
      if(!x.matches('.text,h1,.intro>p')||x.querySelector('svg')||s.writingMode.startsWith('vertical')) continue;
      // Read actual fragment positions, including punctuation split across runs.
      const walker=doc.createTreeWalker(x,NodeFilter.SHOW_TEXT);
      const range=doc.createRange();
      let last,prev='';
      for(let t=walker.nextNode();t;t=walker.nextNode()){
        if(under(t.parentElement,'[data-reserve]'))continue;
        const str=t.data;
        for(let k=0;k<str.length;){
          const ch=String.fromCodePoint(str.codePointAt(k));
          range.setStart(t,k);k+=ch.length;
          if(!ch.trim())continue;
          range.setEnd(t,k);
          const y=range.getBoundingClientRect().y;
          if(last!==undefined&&Math.abs(y-last)>fs*.7 && (/^[，。！？、：；」』）》】…]/u.test(ch)||/[「『（《【]$/u.test(prev)))
            add('LINE_BREAK',x,'行首或行末出现不合适的标点','使用严格中文断行并保持成对标点与内容相邻');
          last=y;prev=ch;
        }
      }
    }
    for(let i=0;i<leaves.length;i++)for(let j=i+1;j<leaves.length;j++){
      const [x,a]=leaves[i],[y,b]=leaves[j];
      if (x.contains(y)||y.contains(x)||under(x,'.scroll')!==under(y,'.scroll'))continue;
      if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>3 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>3)
        add('OVERLAP',x,'两个独立对象意外重叠','调整对齐、外边距或自动布局',{other:y.dataset.id??y.className});
    }
    for(const {x,runs} of entries.values()){
      if(!visible(x))continue;
      for(const run of runs){
        if(run.motion?.target && !run.target)add('TARGET',x,'没有找到目标图表记录','核对图表、行键和系列名');
        if(run.target && String(run.source)!==run.target.mark.dataset.value)
          add('VALUE_MISMATCH',x,'行内数字与图表的源值不一致','令文字与图形绑定到同一字段');
        if(!run.units.length)continue;
        for(const u of run.units){
          if(+u.el.style.opacity<.12)continue;
          const a=box(u.el);
          for(const [y,b] of leaves){
            if(x===y||y.contains(x)||run.target&&y.contains(run.target.mark))continue;
            if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>3&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>3)
              add('OCCLUSION',x,'动画遮挡了相邻内容','调整路径、出现时刻或动画振幅',{other:y.dataset.id??y.className});
          }
        }
      }
    }
    return out;
  }
  function clear(){
    for(const {x} of entries.values())sizeChange.unobserve(x);
    entries.clear();issues.clear();dirty=true;
  }
  function destroy(){clear();sizeChange.disconnect();segmenters.clear();echoes.remove();}
  return {mount,frame,diagnose,/*glyphmaps:start*/glyphCoverage,/*glyphmaps:end*/clear,destroy};
}
