// Anchors are projected by WL. The browser supplies shaped multi-line
// heights. Both direct WL calls and this pass run std/labels.layout.
export function createCallouts(root,screen,charts,send,bytes){
  const doc=root.ownerDocument;
  const {layout}=new WebAssembly.Instance(new WebAssembly.Module(
    Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)))).exports;
  const layer=doc.createElement('div');
  layer.className='callouts';screen.after(layer);
  const svg=(parent,tag,attrs={})=>{
    const el=doc.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [name,v] of Object.entries(attrs))el.setAttribute(name,v);
    parent.append(el);
    return el;
  };
  const strokes=svg(layer,'svg',{class:'leaders','aria-hidden':'true'});
  const groups=new Map(),items=new Map();
  let dirty=false,issues=[];
  const invalidate=()=>{dirty=true;};
  const watch=new ResizeObserver(invalidate);
  function chapter(c){
    watch.disconnect();items.clear();groups.clear();issues=[];
    strokes.replaceChildren();layer.replaceChildren(strokes);
    for(const [id,spec] of Object.entries(c.callouts??{})){
      const box=doc.createElement('div');
      box.className='callout-group';box.dataset.side=spec.side;box.dataset.group=id;
      box.style.gap=(spec.gap??8)+'px';
      layer.append(box);
      groups.set(id,{box,id,spec,rows:[],solves:0});
    }
    if(groups.size)watch.observe(root);
    invalidate();
  }
  function add(el,node){
    const {pin}=node;
    const group=groups.get(pin.group);
    group.box.append(el);
    watch.observe(el);
    const line=svg(strokes,'g',{'data-leader':node.id});
    line.style.color=node.color??'var(--accent)';
    const link=svg(line,'path',{stroke:'currentColor',fill:'none','stroke-linejoin':'round'});
    const dot=svg(line,'circle',{fill:'currentColor'});
    const row={group,pin,el,line,link,dot,id:node.id};
    items.set(node.id,row);group.rows.push(row);
    if(pin.key){
      el.setAttribute('role','button');el.tabIndex=0;
      const activate=()=>{
        if(el.hidden||el.getAttribute('aria-disabled')==='true')return;
        if(pin.chart)charts.get(pin.chart).select(pin.key,true);
        else send('select',{key:pin.key});
      };
      el.onclick=e=>{if(e.target.closest('[role=button]')===el)activate();};
      el.onkeydown=e=>{
        if(e.target!==el||!['Enter',' '].includes(e.key))return;
        e.preventDefault();e.stopPropagation();
        if(!e.repeat)activate();
      };
    }
  }
  const finite=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);
  const issue=(code,object,reason,help,info={})=>issues.push({code,object,reason,help,...info});
  function prepare(g,w,h,read,selected){
    const {box,spec}=g;
    g.active=[];
    const bounds=read(spec.bounds);
    // Admit one rounding unit when a normalized f32 origin and extent
    // are complementary. Keep the actual text rectangle inside the stage.
    const valid=finite(bounds,4)&&bounds[0]>=0&&bounds[1]>=0&&bounds[0]<1&&bounds[1]<1&&
      bounds[2]>0&&bounds[3]>0&&bounds[0]+bounds[2]<=1+2**-23&&bounds[1]+bounds[3]<=1+2**-23;
    box.hidden=!valid;
    if(valid){
      const [x,y,width,height]=bounds;
      g.l=x*w;g.t=y*h;g.w=Math.min(1-x,width)*w;g.h=Math.min(1-y,height)*h;
      // Never claim a subpixel outside the declared band.
      Object.assign(box.style,{left:g.l+'px',top:g.t+'px',width:g.w+'px',height:g.h+'px'});
    }else issue('CALLOUT_BOUNDS',g.id,'标注区域无效或超出舞台','提供舞台内的归一化矩形');
    for(const r of g.rows){
      const {pin,el,line}=r,at=read(pin.at);
      r.status='hidden';r.selected=pin.key!==undefined&&pin.key===selected;
      r.at=finite(at,2)?at:null;
      if(pin.key)el.setAttribute('aria-pressed',String(r.selected));
      if(!el.hidden&&!r.at)issue('CALLOUT_POINT',r.id,'投影坐标无效','检查锚点是否有限');
      if(!r.at||at.some(x=>x<0||x>1))el.hidden=true;
      if(!valid||el.hidden){line.style.display='none';continue;}
      if(pin.chart){
        const chart=charts.get(pin.chart);
        const enabled=chart?.snapshot().points.some(p=>p.key===pin.key);
        el.setAttribute('aria-disabled',String(!enabled));
        if(!enabled)issue('CALLOUT_KEY',r.id,'标注找不到图表中的对应数据','检查行键与过滤条件',{key:pin.key,chart:pin.chart});
      }
      r.x=w*at[0];r.y=h*at[1];
      g.active.push(r);
    }
    if(!g.active.length)box.hidden=true;
  }
  function measure(g){
    const {active,box}=g;
    if(!active.length)return;
    // Read every height before changing offsets. An anchor's horizontal
    // position or the selected row alone cannot change the optimum.
    const args=g.args??=new Float32Array(36);
    let changed=!g.result;
    function put(i,x){
      const v=Math.fround(x);
      if(args[i]!==v){changed=true;args[i]=v;}
    }
    for(const [i,r] of active.entries()){
      r.height=r.el.getBoundingClientRect().height;
      put(i,r.y-g.t);
      put(i+16,r.height);
      if(r.el.scrollWidth>r.el.clientWidth+1)
        issue('CALLOUT_WIDTH',r.id,'不可拆分的文字宽于标注区域','增大区域宽度或允许换行',{missing:r.el.scrollWidth-r.el.clientWidth});
    }
    put(32,active.length);put(34,g.h);put(35,g.spec.gap??8);
    if(changed){g.result=layout(...args);g.solves++;}
  }
  function position(g){
    if(!g.active.length)return;
    const {box,result,active}=g,status=result[16];
    // If no feasible packing exists, retain the accessible text and its
    // keyboard targets in a scrolling list. Do not draw misleading leaders.
    box.classList.toggle('scroll',!!status);
    if(status){
      box.tabIndex=0;
      if(status===1)issue('CALLOUT_NO_SPACE',g.id,'标注区高度不足，已改为滚动列表','增大区域高度，或拆分到多个区域',{missing:result[17]});
      else issue('CALLOUT_INVALID',g.id,'标注布局计算未通过精度或输入检查','检查字号、坐标和间距',{status});
    }else{
      box.removeAttribute('tabindex');box.scrollTop=0;
    }
    const right=g.spec.side==='right',edge=right?g.l:g.l+g.w;
    for(const [i,r] of active.entries()){
      const {x,y,el,line,link,dot,selected}=r;
      r.status=status?'list':'placed';
      line.style.display=status?'none':'';
      if(status)continue;
      const end=g.t+result[i],top=result[i]-r.height/2;
      el.style.transform='translateY('+top+'px)';
      const reach=(right?1:-1)*(edge-x);
      if(reach<0)issue('CALLOUT_SIDE',r.id,'锚点越过了标注区域的引线边','调整区域位置或切换引线方向');
      const joint=edge+(right?-1:1)*Math.min(16,Math.max(0,reach)*.3);
      link.setAttribute('d','M'+x+' '+y+' L'+joint+' '+end+' H'+edge);
      link.setAttribute('stroke-width',selected?'2':'1.15');
      line.style.opacity=String((selected?1:.82)*Number(el.style.opacity||1));
      dot.setAttribute('cx',x);dot.setAttribute('cy',y);dot.setAttribute('r',selected?'4':'2.7');
    }
  }
  function frame(state,lookup){
    if(!dirty||!groups.size)return;
    dirty=false;issues=[];
    const {width,height}=layer.getBoundingClientRect();
    const read=v=>Array.isArray(v)?v:lookup(state,v);
    for(const g of groups.values())prepare(g,width,height,read,state.selected);
    for(const g of groups.values())measure(g);
    for(const g of groups.values())position(g);
  }
  function snapshot(id){
    const r=items.get(id);
    if(!r)return null;
    const b=r.el.getBoundingClientRect(),stage=layer.getBoundingClientRect();
    const rect=!b.width||!b.height?null:[(b.left-stage.left)/stage.width,(b.top-stage.top)/stage.height,b.width/stage.width,b.height/stage.height];
    return {id,group:r.group.id,at:r.at?.slice()??null,box:rect,status:r.status,key:r.pin.key,
      text:r.el.textContent,selected:r.selected,solves:r.group.solves};
  }
  const zones=()=>[...groups.values()].filter(g=>!g.box.hidden).map(g=>g.box.getBoundingClientRect());
  return {chapter,add,invalidate,frame,zones,api:{callout:snapshot},diagnose:()=>structuredClone(issues),
    destroy(){watch.disconnect();groups.clear();items.clear();layer.remove();}};
}
