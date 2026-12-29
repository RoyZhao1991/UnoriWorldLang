// Offline SVG chart library. One owner of time: the caller advances frame(seconds).
// Decimal strings stay intact for readouts. Only visual coordinates use Number.
export function createChart(element, options = {}) {
  const doc = element.ownerDocument;
  const make = tag => doc.createElementNS('http://www.w3.org/2000/svg', tag);
  function set(node, name, value) {
    if (value == null) node.removeAttribute(name);
    else if (node.getAttribute(name) !== String(value)) node.setAttribute(name, String(value));
  }
  const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
  const error = message => { throw new TypeError('Chart: ' + message); };
  const stringKey = v => ((typeof v === 'string' && v.length) || Number.isSafeInteger(v)) ? String(v) : error('expected a nonempty row key');
  const number = (v, name) => {
    const n = Number(v);
    if ((typeof v !== 'number' && !(typeof v === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(v))) ||
        !Number.isFinite(n) || Math.abs(n) > 1e100 || (n !== 0 && Math.abs(n) < 1e-100))
      error(name + ' must be a finite number in plotting range');
    return n;
  };
  const types = 'column bar line area pie donut scatter bubble radar heatmap waterfall funnel sankey tree network flow timeline map table kpi'.split(' ');
  const PI = Math.PI, TAU = 2 * PI;
  const svg = make('svg'), plane = make('g'), base = make('g'), marks = make('g');
  const face = /*fontface:start*/options.font || /*fontface:end*/'system-ui,"PingFang SC","Microsoft YaHei",sans-serif';
  const measure = doc.createElement('canvas').getContext('2d');
  set(svg, 'role', 'group');
  set(svg, 'width', '100%');
  set(svg, 'height', '100%');
  set(svg, 'style', 'display:block;overflow:hidden;user-select:none;font-family:'+face+';font-variant-numeric:tabular-nums');
  set(base, 'pointer-events', 'none');
  plane.append(base, marks);
  svg.append(plane);
  element.append(svg);
  const rowsByKey = new Map(), graphics = new Map();
  let spec, layout, selected = null, elapsed = 0, duration = 0, disposed = false;
  let scale = 1, dx = 0, dy = 0, drag, dragged = false, dirty = false;
  const resize = typeof ResizeObserver !== 'undefined' && new ResizeObserver(() => { dirty = true; });
  if (resize) resize.observe(element);

  // Layout functions produce a keyed scene before any DOM writes. Reject an
  // inconsistent dataset as a unit and leave the previous frame interactive.
  function plan(s) {
    const type = s.type;
    if (!types.includes(type)) error('unknown type ' + type);
    if (!Array.isArray(s.rows)) error('rows must be an array');
    const W = Math.max(180, element.clientWidth || options.width || 680);
    let H = Math.max(128, element.clientHeight || options.height || 360);
    const dark = s.theme === 'dark';
    const ink = dark ? '#eef4fc' : '#142d40', muted = dark ? '#aabbd1' : '#536a7d';
    const ground = dark ? '#152537' : '#ffffff', grid = dark ? '#33455b' : '#dde6ed';
    const colors = dark ? ['#58d4ca','#8aaeff','#ffb969','#d9a4f6','#ff888e','#c1d877'] :
      ['#087d78','#365abc','#bb650a','#8652b5','#c94157','#5c8228'];
    const safeColor = c => /^#[\da-f]{3,4}$|^#[\da-f]{6}([\da-f]{2})?$|^[a-z]+$/i.test(c) ? c : error('use hex or named colors');
    const paint = i => colors[i % colors.length];
    const simple = ['tree','network','flow','sankey','timeline'].includes(type);
    const fields = s.series ?? (simple && !s.rows.some(r => r.value != null) ? [] : [{key:'value',label:s.valueLabel ?? '数值'}]);
    if (!Array.isArray(fields) || (!simple && !fields.length)) error('empty series');
    const series = fields.map((a,j) => {
      const d = typeof a === 'string' ? {key:a} : a;
      return {key:stringKey(d.key), label:String(d.label ?? d.key), color:safeColor(d.color ?? paint(j)), unit:String(d.unit ?? s.unit ?? '')};
    });
    if (new Set(series.map(d => d.key)).size !== series.length) error('duplicate series');
    const map = new Map(), diagnostics = new Set();
    const rows = s.rows.map((row, i) => {
      const key = stringKey(row.key);
      if (map.has(key)) error('duplicate row key ' + key);
      const label = String(row.label ?? key);
      const raw = series.map(d => row[d.key]);
      const vals = raw.map((v,j) => v == null ? null : number(v,key+'.'+series[j].key));
      if (vals.includes(null)) diagnostics.add('missing-value');
      const text = raw.map((v,j) => v == null ? '—' : String(options.format ? options.format(v,series[j],row) : v));
      const description = [label, ...series.map((d,j) => d.label+' '+text[j]+(raw[j] == null ? '' : d.unit))];
      const r = {key, row, i, label, raw, vals, text, description, color:safeColor(row.color ?? paint(i))};
      map.set(key,r);
      return r;
    });
    const N = rows.length, M = series.length;
    const font = clamp(Math.round(Math.min(W/43,H/24)),11,15);
    const width = (str,size=font,weight=450) => {
      measure.font = weight+' '+size+'px '+face;
      return measure.measureText(str).width;
    };
    function fit(str,max,size=font,weight=450) {
      if (width(str,size,weight) <= max) return str;
      diagnostics.add('short-label');
      if (max < size) return '';
      const letters = Array.from(str);
      let a=0, b=letters.length;
      while (b>a+1) {
        const mid=(a+b)>>1;
        if (width(letters.slice(0,mid).join('')+'…',size,weight) <= max) a=mid; else b=mid;
      }
      return letters.slice(0,a).join('')+'…';
    }
    const list = new Map();
    function draw(r,id,tag,attrs,content='',j) {
      const key = JSON.stringify([r?.key,id,j == null ? null : series[j].key]);
      if (j != null) {
        attrs['data-series']=series[j].key;
        attrs['data-value']=r?.raw[j] == null ? null : String(r.raw[j]);
      }
      list.set(key,{r,id,tag,attrs,content});
    }
    const rect=(r,id,x,y,w,h,color,rx=0,j,extra={}) => draw(r,id,'rect',{x,y,width:Math.max(0,w),height:Math.max(0,h),rx,fill:color,...extra},'',j);
    const path=(r,id,d,stroke,sw=1,fill='none',extra={},j) => draw(r,id,'path',{d,stroke,'stroke-width':sw,'stroke-linejoin':'round',fill,...extra},'',j);
    const line=(id,x1,y1,x2,y2,color=grid,sw=1) => draw(null,id,'line',{x1,y1,x2,y2,stroke:color,'stroke-width':sw});
    function text(r,id,x,y,value,max,anchor='middle',color=ink,size=font,weight=450,j) {
      const str=fit(String(value),max,size,weight);
      if (str) draw(r,id,'text',{x,y,fill:color,'text-anchor':anchor,'font-size':size,'font-weight':weight,'dominant-baseline':'central'},str,j);
    }
    const frame = {W,H,map,list,diagnostics,extent:H};
    const pad = Math.round(clamp(W*.025,8,24)), span = W-2*pad;
    let top = 10;
    if (s.title || s.unit) {
      const fs=font+4, uw=s.unit ? Math.min(span*.38,width(String(s.unit))+8) : 0;
      if (s.title) text(null,'title',pad,top+fs*.6,s.title,span-uw,'start',ink,fs,650);
      if (s.unit) text(null,'unit',W-pad,top+fs*.65,s.unit,uw,'end',muted);
      top+=fs+12;
    }
    if (!N) {
      text(null,'empty',W/2,H/2,'暂无数据',span,'middle',muted);
      return frame;
    }
    if (M>1 && !['table','heatmap','kpi'].includes(type)) {
      let x=pad;
      for (const [j,d] of series.entries()) {
        const label = fit(d.label,span-22);
        const w=width(label)+30;
        if (x>pad && x+w>W-pad+10) {top+=font+9;x=pad;}
        rect(null,'swatch'+j,x,top+1,10,10,d.color,3);
        text(null,'legend'+j,x+16,top+6,label,w-15,'start',muted);
        x+=w;
      }
      top+=font+12;
    }
    const expand = height => { if (height>H) {H=height;frame.extent=H;diagnostics.add('scroll');} };
    expand(top+94);
    const pts = ps => 'M'+ps.map(p=>p.join(',')).join('L');
    const polar = (x,y,r,a)=>[x+r*Math.sin(a),y-r*Math.cos(a)];
    const tickText = n => Math.abs(n)>=1e7 || (n!==0 && Math.abs(n)<.0001) ? n.toExponential(2) : String(+n.toPrecision(9));
    function domain(vals, count=5, zero=true) {
      let lo = zero ? 0 : Infinity, hi = zero ? 0 : -Infinity;
      for (const v of vals) if (v!=null) {lo=Math.min(lo,v);hi=Math.max(hi,v);}
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) {lo=0;hi=1;}
      if (lo===hi) {if (lo===0) hi=1; else {lo-=Math.abs(lo)*.05;hi+=Math.abs(hi)*.05;}}
      const step0=(hi-lo)/Math.max(2,count), power=10**Math.floor(Math.log10(step0));
      const step=power*([1,2,2.5,5,10].find(v=>v*power>=step0) ?? 10);
      lo=Math.floor(lo/step)*step;
      const n=Math.ceil((hi-lo)/step-1e-10);
      const ticks=Array.from({length:n+1},(_,i)=>lo+i*step);
      return {ticks, at:v=>(v-lo)/(n*step)};
    }
    const all=rows.flatMap(r=>r.vals).filter(v=>v!=null);
    const maxAbs=all.reduce((m,v)=>Math.max(m,Math.abs(v)),0)||1;
    const bottom = H-pad-font-10;
    const labels=s.labels!==false;
    const oneSeries = () => { if (M!==1) error(type+' expects one series'); };
    function axes() {
      const horizontal=type==='bar', points=type==='scatter'||type==='bubble', falls=type==='waterfall';
      const curve=type==='line'||type==='area';
      if (falls) oneSeries();
      let running=0;
      const values=falls ? rows.flatMap(r=>{
        if (r.vals[0]==null) error('waterfall needs complete data');
        r.before=r.row.total ? 0 : running;
        running=r.after=r.before+r.vals[0];
        return [r.before,r.after];
      }) : all;
      if (horizontal) expand(top+58+N*Math.max(28,M*15));
      const ys=domain(values,Math.floor((horizontal ? span/90 : (bottom-top)/48)));
      const gutter=horizontal ? Math.min(span*.31,rows.reduce((a,r)=>Math.max(a,width(r.label)),0)+12) :
        Math.min(span*.28,Math.max(...ys.ticks.map(v=>width(tickText(v))))+12);
      const l=pad+gutter+(points?16:0), right=W-pad-(points?24:horizontal?36:0), w=right-l;
      const yTop=top+(points?20:font+5), yBot=horizontal ? H-pad-font-10 : bottom-font*.6;
      const h=yBot-yTop, step=(horizontal?h:w)/N;
      const project=v=>horizontal ? l+w*ys.at(v) : yBot-h*ys.at(v);
      for (const [i,v] of ys.ticks.entries()) {
        const p=project(v), c=v===0?muted:grid;
        if (horizontal) {
          line('a'+i,p,yTop,p,yBot,c);
          text(null,'n'+i,p,yBot+font+4,tickText(v),w/(ys.ticks.length-1),'middle',muted);
        } else {
          line('a'+i,l,p,right,p,c);
          text(null,'n'+i,l-10,p,tickText(v),gutter-8,'end',muted);
        }
      }
      if (points) {
        const xs=domain(rows.map(r=>number(r.row.x,r.key+'.x')),Math.floor(w/85),false);
        const radius=Math.min(16,Math.max(5,h/6)), biggest=rows.reduce((m,r)=>{
          const x=number(r.row.size??1,r.key+'.size');
          if(x<0) error('negative bubble size');
          return Math.max(m,x);
        },0)||1;
        for (const [i,n] of xs.ticks.entries()) {
          const x=l+xs.at(n)*w;
          line('x'+i,x,yTop,x,yBot);
          text(null,'xn'+i,x,yBot+font+7,tickText(n),w/(xs.ticks.length-1),'middle',muted);
        }
        for(const r of rows) {
          r.description.push('x '+r.row.x);
          if(type==='bubble') r.description.push('大小 '+(r.row.size??1));
          const x=l+xs.at(+r.row.x)*w;
          const rad=type==='bubble'?Math.max(2,radius*Math.sqrt((r.row.size??1)/biggest)):5;
          r.vals.forEach((v,j)=>{
            if (v==null) return;
            const y=project(v);
            draw(r,'dot','circle',{cx:x,cy:y,r:rad,fill:series[j].color,'fill-opacity':.64,stroke:series[j].color},'',j);
            if(labels && N*M<10) text(r,'name',x,y-rad-9,r.label,Math.min(span/5,x*2-6,(W-x)*2-6),'middle',ink,font-1,500,j);
          });
        }
        return;
      }
      const barW=Math.min(70,.68*step/M), skip=Math.max(1,Math.ceil((horizontal?font+4:font*3)/step));
      const baseline=project(0);
      for(const [j,d] of series.entries()) {
        let section=[];
        function finish(){
          if (section.length>=2) {
            const id='line'+section[0][0];
            const ps=section.map(([,x,y])=>[x,y]);
            if(type==='area') path(null,'area'+id,pts([...ps,[ps.at(-1)[0],baseline],[ps[0][0],baseline]])+'Z','none',0,d.color,{'fill-opacity':.14},j);
            path(null,id,pts(ps),d.color,2.5,'none',{},j);
          }
          section=[];
        }
        for(const r of rows) {
          const center=(horizontal?yTop:l)+(r.i+.5)*step;
          if (j===0 && r.i%skip===0) {
            if(horizontal) text(r,'category',l-10,center,r.label,gutter-10,'end',muted);
            else text(r,'category',center,yBot+font+7,r.label,Math.min(step*skip-4,2*center-8,2*(W-center)-8),'middle',muted);
          }
          const v=r.vals[j];
          if(v==null){if(curve)finish();continue;}
          const x=center+(curve?0:(j-(M-1)/2)*barW);
          const start=falls?project(r.before):baseline, end=project(falls?r.after:v);
          const color=falls ? (r.row.total?paint(1):v<0?paint(4):paint(0)) : r.row.color??d.color;
          const half=curve?4:barW*.435;
          if (falls && r.i && !r.row.total) line('join'+r.i,x-step+half,start,x-half,start,muted);
          if (curve) section.push([r.key,x,end]);
          const a=curve ? [x-half,end-half,2*half,2*half] :
            horizontal ? [Math.min(start,end),x-half,Math.max(1,Math.abs(end-start)),half*2] :
              [x-half,Math.min(start,end),half*2,Math.max(1,Math.abs(end-start))];
          // The same rounded rectangle interpolates from column to point.
          rect(r,'mark',...a,color,curve?half:Math.min(4,half*.45),j,
            {stroke:curve?ground:'none','stroke-width':curve?1.6:0});
          if (!labels) continue;
          const str=r.text[j], len=width(str,font,600);
          if (horizontal) {
            const room=v>=0?W-end:end-l;
            const outside=room>len+9;
            if (!outside && Math.abs(end-start)<len+10) continue;
            const offset=(v<0?-1:1)*(outside?1:-1);
            text(r,'number',end+offset*6,x,str,len+2,offset>0?'start':'end',outside?ink:'#fff',font,600,j);
          } else if (len+4<step/M && (!curve || N<22)) {
            const offset=curve && (j%2 || end<yTop+6) ? 16 : (v<0 ? 12 : curve ? -16 : -12);
            text(r,'number',x,end+offset,str,len+2,'middle',ink,font,600,j);
          }
        }
        if(curve)finish();
      }
    }
    function sectors() {
      if (all.some(v=>v<0)) error(type+' does not accept negative weights');
      const side=span>320, sw=side?span*.53:span;
      expand(top+(side?Math.max(125,N*25):180+N*22)+8);
      const radius=Math.min((H-top-(side?0:N*22))/2-6,sw*.46);
      const cx=pad+sw/2, cy=side?(top+H)/2:top+radius+4;
      const inner=type==='donut'?.59:0, step=radius*(1-inner)/M;
      series.forEach((d,j)=>{
        let start=0;
        const total=rows.reduce((sum,r)=>sum+(r.vals[j]??0),0);
        if(!total) {diagnostics.add('zero-sum');return;}
        for(const r of rows) {
          const f=(r.vals[j]??0)/total;
          const end=start+TAU*f, ro=radius-j*step, ri=ro-step;
          if(f>0) draw(r,'sector','path',{arc:[cx,cy,Math.max(ri,0),ro,start,end],stroke:ground,'stroke-width':1.6,fill:r.color},'',j);
          start=end;
        }
      });
      if (type==='donut' && s.centerLabel) text(null,'center',cx,cy,s.centerLabel,radius,'middle',ink,font+2,650);
      const x=side?pad+sw+10:pad, max=W-pad-x, dy=side?Math.min(36,(H-top-8)/N):22;
      const y=side?cy-(N-1)*dy/2:cy+radius+20;
      for(const r of rows) {
        const ty=y+r.i*dy;
        rect(r,'key',x,ty-5,10,10,r.color,3);
        text(r,'label',x+17,ty,r.label,max*.5-18,'start',muted);
        text(r,'value',W-pad,ty,r.text.join(' / '),max*.5,'end',ink,font,600);
      }
    }
    function radar() {
      if(N<3) error('radar needs three or more categories');
      const cx=W/2,cy=(top+H)/2, radius=Math.min((H-top)*.38,span*.33), ys=domain(all,4);
      const at=(i,r)=>polar(cx,cy,radius*r,i*TAU/N);
      for (const [i,v] of ys.ticks.entries()){
        const f=ys.at(v);
        if (f===0) continue;
        path(null,'ring'+i,pts(rows.map(r=>at(r.i,f)))+'Z',grid);
        text(null,'tick'+i,cx+5,cy-radius*f,tickText(v),radius*.46,'start',muted,font-2);
      }
      for(const r of rows){
        const [x,y]=at(r.i,1), [lx,ly]=at(r.i,1+16/radius);
        line('axis'+r.i,cx,cy,x,y);
        text(r,'name',lx,ly,r.label,span*.24,Math.abs(lx-cx)<5?'middle':lx>cx?'start':'end',muted);
      }
      series.forEach((d,j)=>{
        const points=[];
        for(const r of rows) {
          if(r.vals[j]==null) continue;
          const [x,y]=at(r.i,ys.at(r.vals[j]));
          points.push([x,y]);
          draw(r,'dot','circle',{cx:x,cy:y,r:4,fill:d.color,stroke:ground},'',j);
        }
        if(points.length===N)path(null,'mesh',pts(points)+'Z',d.color,2,d.color,{'fill-opacity':.13},j);
      });
    }
    function matrix() {
      const heat=type==='heatmap', col=span/(M+1), nameWidth=Math.min(span*.35,Math.max(col,span*.22));
      const slot=(span-nameWidth)/M, h=heat?34:37;
      expand(top+32+N*h+10);
      const rh=Math.min(heat?72:48,(H-top-40)/N);
      if (!heat) text(null,'label',pad+7,top+12,s.categoryLabel??'项目',nameWidth-12,'start',muted);
      for(const [j,d] of series.entries()){
        const x=pad+nameWidth+j*slot;
        text(null,'header'+j,x+(heat?slot/2:slot-8),top+12,d.label,slot-12,heat?'middle':'end',muted,font,550);
      }
      line('rule',pad,top+27,W-pad,top+27);
      for(const r of rows) {
        const y=top+31+r.i*rh;
        if(!heat) {
          rect(r,'row',pad,y,span,rh,r.i%2?grid:ground,3,undefined,{'fill-opacity':r.i%2?.28:0});
          line('rule'+r.i,pad,y+rh,W-pad,y+rh);
        }
        text(r,'name',pad+7,y+rh/2,r.label,nameWidth-12,'start',ink,font,520);
        r.vals.forEach((v,j)=>{
          const x=pad+nameWidth+slot*j, f=Math.abs(v??0)/maxAbs;
          if(heat) rect(r,'cell',x+2,y+2,slot-4,rh-4,v==null?grid:v<0?paint(4):paint(0),4,j,{'fill-opacity':v==null?.38:.08+.92*f});
          const color=heat && f>.65 ? (dark?'#0c293b':'white') : ink;
          if(!heat || labels) {
            const max=slot-12, size=clamp(max/Math.max(1,width(r.text[j],font,580))*font,10,font);
            text(r,'value',x+(heat?slot/2:slot-8),y+rh/2,r.text[j],max,heat?'middle':'end',color,size,580,j);
          }
        });
      }
    }
    function metrics() {
      const count=Math.max(1,Math.min(N,Math.floor(span/175))), nrows=Math.ceil(N/count);
      const sw=span/count;
      expand(top+nrows*(55+M*40));
      const sh=(H-top)/nrows;
      for(const r of rows) {
        const x=pad+r.i%count*sw, y=top+Math.floor(r.i/count)*sh;
        rect(r,'card',x+3,y+3,sw-6,sh-6,grid,9,undefined,{'fill-opacity':.34});
        rect(r,'flag',x+18,y+16,16,3,r.row.color??paint(0),1.5);
        text(r,'label',x+18,y+37,r.label,sw-35,'start',muted,font,550);
        for (const [j,d] of series.entries()){
          const max=sw-36, h=(sh-54)/M, cy=y+47+(j+.5)*h;
          const val=r.text[j]+(r.raw[j]==null || d.unit===s.unit?'':d.unit);
          const size=clamp(Math.floor(Math.min(h*.55,(max-5)/Math.max(1,width(val,32,660))*31)),11,36);
          if(M>1) text(r,'field',x+18,cy-h*.27,d.label,max,'start',muted,font-1,500,j);
          text(r,'metric',x+18,cy+(M>1?h*.15:0),val,max,'start',d.color,size,660,j);
        }
      }
    }
    function funnel() {
      oneSeries();
      if(all.some(v=>v<0) || all.length!==N) error('funnel requires nonnegative values');
      expand(top+N*32+12);
      const mid=W/2, half=span*.29, step=(H-top-10)/N;
      const extent=r=>half*r.vals[0]/maxAbs;
      for(const r of rows) {
        const a=extent(r), b=extent(rows[r.i+1]??r), y=top+r.i*step;
        path(r,'stage',pts([[mid-a,y],[mid+a,y],[mid+b,y+step-3],[mid-b,y+step-3]])+'Z','none',0,r.color,{},0);
        text(r,'label',mid-half-10,y+step/2,r.label,span*.21-10,'end',muted);
        text(r,'number',mid+half+10,y+step/2,r.text[0],span*.21-10,'start',ink,font,600);
      }
    }
    function timeline() {
      // Calendar dates are UTC. Number-valued endpoints use the caller's unit.
      const calendar=typeof rows[0].row.start==='string' && rows[0].row.start.includes('-') && !Number.isFinite(+rows[0].row.start);
      function point(v) {
        if (!calendar) return number(v,'time');
        if (typeof v!=='string'|| !/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) ||
          new Date(v).toISOString().slice(0,10)!==v) error('expected YYYY-MM-DD');
        return Date.parse(v);
      }
      let lo=Infinity, hi=-Infinity;
      for (const r of rows){
        r.a=point(r.row.start);r.b=point(r.row.end??r.row.start);
        if (r.a>r.b) error('end precedes start at '+r.key);
        r.description.push(r.row.start+' → '+(r.row.end??r.row.start));
        lo=Math.min(lo,r.a);hi=Math.max(hi,r.b);
      }
      expand(top+N*30+48);
      const x0=pad+span*.24,w=span*.75, step=(H-top-42)/N;
      const at=v=>x0+w*(hi===lo?.5:(v-lo)/(hi-lo));
      const count=lo===hi?0:clamp(Math.floor(w/115),1,8);
      for(let i=0;i<=count;i++){
        const t=lo+(hi-lo)*i/(count||1), x=at(t);
        const label=calendar ? new Date(t).toISOString().slice(0,10) : tickText(t);
        text(null,'time'+i,x,top+9,label,w/Math.max(2,count+1),i===count?'end':i===0?'start':'middle',muted,font-1);
        line('guide'+i,x,top+25,x,H-12);
      }
      for(const r of rows) {
        const x=at(r.a), y=top+28+(r.i+.5)*step, w=at(r.b)-x;
        text(r,'name',x0-10,y,r.label,span*.24-12,'end',ink);
        if (w===0) path(r,'event',pts([[x,y-7],[x+7,y],[x,y+7],[x-7,y]])+'Z','none',0,r.color);
        else {
          rect(r,'range',x,y-9,w,18,r.color,5);
          if(labels && M && width(r.text[0])+12<w) text(r,'number',x+w/2,y,r.text[0],w-10,'middle',dark?'#102535':'white',font-1,600);
        }
      }
    }
    function geography() {
      oneSeries();
      const bounds=s.bounds??[-180,-90,180,90];
      const coord=(v,lat=false)=>{
        const n=number(v,lat?'lat':'lon');
        if(Math.abs(n)>(lat?90:180))error('coordinate out of bounds');
        return n;
      };
      const [west,south,east,north]=bounds.map((v,i)=>coord(v,!!(i%2)));
      if(!(east>west && north>south))error('invalid map bounds');
      const k=Math.min((span-24)/(east-west),(H-top-30)/(north-south));
      const cx=W/2, cy=(H+top)/2;
      const xy=([lon,lat])=>[cx+(coord(lon)-(east+west)/2)*k,cy+((north+south)/2-coord(lat,true))*k];
      const [l,t]=xy([west,north]),[right,b]=xy([east,south]);
      rect(null,'sea',l,t,right-l,b-t,grid,4,undefined,{'fill-opacity':.22});
      for(let i=0;i<=6;i++)line('lon'+i,l+(right-l)*i/6,t,l+(right-l)*i/6,b);
      for(let i=0;i<=4;i++)line('lat'+i,l,t+(b-t)*i/4,right,t+(b-t)*i/4);
      text(null,'west',l,b+8,tickText(west)+'°',60,'start',muted,10);
      text(null,'east',right,b+8,tickText(east)+'°',60,'end',muted,10);
      function polygon(r,g,id,fill,opacity){
        if(g.type==='Feature') g=g.geometry;
        const polygons=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:error('map expects polygons');
        const d=polygons.flatMap(poly=>poly.map(loop=>pts(loop.map(xy))+'Z')).join('');
        path(r,id,d,muted,.65,fill,{'fill-rule':'evenodd','fill-opacity':opacity});
      }
      (s.features??[]).forEach((g,i)=>polygon(null,g,'land'+i,grid,.9));
      rows.forEach(r=>{
        const v=r.vals[0], f=Math.abs(v??0)/maxAbs;
        const color=r.row.color??(v<0?paint(4):paint(0));
        if (r.row.geometry) polygon(r,r.row.geometry,'region',color,.2+.8*f);
        if(!r.row.geometry||r.row.lon!=null){
          const [x,y]=xy([r.row.lon,r.row.lat]);
          r.description.push(r.row.lon+'°, '+r.row.lat+'°');
          if(x<l||x>right||y<t||y>b){diagnostics.add('out-of-bounds');return;}
          const rad=2+Math.sqrt(f)*Math.min(14,(b-t)/8);
          draw(r,'bubble','circle',{cx:x,cy:y,r:rad,fill:color,'fill-opacity':.66,stroke:ground},'',0);
          if(labels && N<15) text(r,'place',x,y+(y-t<rad+15?rad+10:-rad-10),r.label,Math.min(120,2*x-5,2*(W-x)-5),'middle',ink,font-1,600);
        }
      });
    }
    function graph() {
      const network=type==='network', flow=type==='flow', sankey=type==='sankey';
      const links = s.links ?? rows.filter(r=>r.row.parent!=null).map(r=>({source:r.row.parent,target:r.key,value:r.raw[0]}));
      for(const r of rows) Object.assign(r,{in:[],out:[],input:0,output:0,level:0});
      const edges=links.map((e,i)=>{
        const a=map.get(stringKey(e.source)), b=map.get(stringKey(e.target));
        if(!a||!b||a===b)error('invalid edge '+i);
        const v=number(e.value??1,'link.value');
        if (v<0 || (sankey && v===0)) error('expected positive flow');
        if(type==='tree' && b.in.length) error('multiple parents for '+b.key);
        a.out.push(b);b.in.push(a);a.output+=v;b.input+=v;
        return {a,b,v,raw:e.value??1};
      });
      let layers=[[...rows]], nw=0, gap=8;
      if(network) {
        const radius=Math.min(span*.3,(H-top)*.34);
        for(const r of rows){
          [r.x,r.y]=polar(W/2,(H+top)/2,radius,r.i*TAU/N);
          if(N===1){r.x=W/2;r.y=(H+top)/2;}
          r.rad=7+Math.sqrt(Math.abs(r.vals[0]??0)/maxAbs)*Math.min(radius*.22,13);
        }
      } else {
        // Longest-path levels. Back edges in a process use return arcs.
        const queue=rows.filter(r=>!r.in.length);
        for(const r of rows)r.degree=r.in.length;
        for(const a of queue)for(const b of a.out){
          b.level=Math.max(b.level,a.level+1);
          if(!--b.degree)queue.push(b);
        }
        if(queue.length<N) {
          if(!flow)error('cyclic '+type);
          rows.forEach((r,i)=>{r.level=i;});
        }
        layers=[];
        for(const r of rows)(layers[r.level]??=[]).push(r);
        const n=layers.length;
        nw=sankey?Math.min(18,span/n*.32):Math.min(140,span/n*.74);
        let maxN=0;
        for(const layer of layers) maxN=Math.max(maxN,layer.length);
        expand(top+maxN*(sankey?32:52)+42);
        let unit=Infinity;
        for(const layer of layers) {
          const sum=layer.reduce((total,r)=>total+Math.max(r.input,r.output,1e-9),0);
          unit=Math.min(unit,(H-top-38-(layer.length-1)*gap)/sum);
        }
        const margin=sankey?Math.min(span*.23,110):0;
        for(const [i,layer] of layers.entries()) {
          const step=(H-top-36)/layer.length;
          if(i && type==='tree') layer.sort((a,b)=>a.in[0].y-b.in[0].y);
          let offset=top+18+(H-top-36-layer.reduce((n,r)=>n+Math.max(r.input,r.output,1e-9)*unit,0)-(layer.length-1)*gap)/2;
          for(const [k,r] of layer.entries()) {
            r.x=n===1?W/2:pad+margin+nw/2+(span-2*margin-nw)*i/(n-1);
            r.height=sankey?Math.max(1,Math.max(r.input,r.output)*unit):Math.min(46,step-6);
            r.y=sankey?offset+r.height/2:top+18+(k+.5)*step;
            if(sankey){
              r.unit=unit; r.from=r.to=offset; offset+=r.height+gap;
              r.description.push('流入 '+tickText(r.input),'流出 '+tickText(r.output));
            }
          }
        }
      }
      edges.forEach(({a,b,v,raw},i)=>{
        const xe=b.x-nw/2,xs=a.x+nw/2, mid=(xs+xe)/2;
        let d,color=grid,sw=1.6,opacity=1;
        if(network) {
          d=pts([[a.x,a.y],[b.x,b.y]]);sw=clamp(Math.sqrt(v),1.3,7);
          color=muted;opacity=.5;
        } else if(sankey) {
          sw=v*a.unit;
          const y=a.from+sw/2, z=b.to+sw/2;
          d='M'+xs+','+y+'C'+mid+','+y+' '+mid+','+z+' '+xe+','+z;
          a.from+=sw;b.to+=sw;
          color=a.color; opacity=.42;
        } else if(flow) {
          const route=a.x<b.x?[[xs,a.y],[mid,a.y],[mid,b.y],[xe,b.y]]:
            [[a.x,a.y-20],[a.x,top+5],[b.x,top+5],[b.x,b.y-20]];
          d=pts(route);color=muted;
          const [x,y]=route.at(-1);
          path(null,'arrow'+i,pts(a.x<b.x?[[x-7,y-4],[x,y],[x-7,y+4]]:[[x-4,y-7],[x,y],[x+4,y-7]])+'Z',color,1,color);
        } else {
          d='M'+xs+','+a.y+'C'+mid+','+a.y+' '+mid+','+b.y+' '+xe+','+b.y;
          color=muted;
        }
        path(null,'edge'+i,d,color,sw,'none',{'stroke-opacity':opacity,'data-source':a.key,'data-target':b.key,'data-value':String(raw)});
      });
      for(const r of rows) {
        const {x,y,label,color}=r, val=labels && M?r.text[0]:'';
        if(network) {
          draw(r,'node','circle',{cx:x,cy:y,r:r.rad,fill:color,stroke:ground,'stroke-width':2});
          const anchor=x>W*.55?'start':x<W*.45?'end':'middle';
          const tx=x+(anchor==='middle'?0:(anchor==='start'?1:-1)*(r.rad+7));
          const ty=anchor==='middle'?y+(y>(H+top)/2?1:-1)*(r.rad+12):y;
          text(r,'name',tx,ty,label,anchor==='middle'?span*.3:Math.min(tx,W-tx)-3,anchor,ink,font,600);
        } else if(sankey) {
          rect(r,'node',x-nw/2,y-r.height/2,nw,r.height,color,2);
          const last=r.level===layers.length-1,first=r.level===0;
          const tx=first?x-nw/2-6:x+nw/2+6;
          const str=label+'  '+(val||tickText(Math.max(r.input,r.output)));
          const w=first||last?Math.min(tx,W-tx)-4:Math.max(28,span*.55/layers.length-nw-6);
          text(r,'name',tx,y,str,w,first?'end':'start',ink,font,600);
        } else {
          const h=r.height;
          rect(r,'node',x-nw/2,y-h/2,nw,h,ground,flow?6:9,undefined,{stroke:color,'stroke-width':1.5});
          text(r,'name',x,y-(val?9:0),label,nw-10,'middle',ink,font,560);
          if(val)text(r,'value',x,y+9,val,nw-10,'middle',color,font-1,600);
        }
      }
    }
    if(['column','bar','line','area','scatter','bubble','waterfall'].includes(type)) axes();
    else if(type==='pie'||type==='donut') sectors();
    else if(type==='radar') radar();
    else if(type==='table'||type==='heatmap') matrix();
    else if(type==='kpi') metrics();
    else if(type==='funnel') funnel();
    else if(type==='timeline') timeline();
    else if(type==='map') geography();
    else graph();
    return frame;
  }
  function arc([cx,cy,inner,outer,a,b]) {
    const at=(r,t)=>[cx+r*Math.sin(t),cy-r*Math.cos(t)].join(',');
    const large=b-a>PI?1:0;
    b=Math.min(b,a+TAU-1e-6);
    const edge=(r,dir,end)=>'A'+r+','+r+' 0 '+large+' '+dir+' '+at(r,end);
    return 'M'+at(outer,a)+edge(outer,1,b)+'L'+at(inner,b)+(inner?edge(inner,0,a):'')+'Z';
  }
  function tween(prev,next) {
    if (typeof prev==='number' && typeof next==='number') return t=>prev+(next-prev)*t;
    if(Array.isArray(prev) && Array.isArray(next))return t=>next.map((v,i)=>prev[i]+(v-prev[i])*t);
    if(typeof prev==='string' && typeof next==='string' && prev.startsWith('M') && next.startsWith('M')) {
      const num=/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;
      const a=prev.match(num),b=next.match(num);
      if (a && b && prev.replace(num,'#')===next.replace(num,'#')) return t=>{
        let i=0;
        return next.replace(num,()=>String(+a[i]+(+b[i]-a[i++])*t));
      };
    }
    return null;
  }
  let moving=[];
  function apply(g,k,v) {
    set(g.node,k==='arc'?'d':k,k==='arc'?arc(v):v);
    g.current[k]=v;
  }
  function animate(t) {
    for(const [g,k,interpolate,target] of moving) apply(g,k,t===1?target:interpolate(t));
    if (t===1) {
      moving=[];
      for(const [id,g] of graphics) if (g.remove) {g.node.remove();graphics.delete(id);}
    }
  }
  function reconcile(next,seconds) {
    elapsed=0;
    duration=layout?seconds:0;
    layout=next;
    moving=[];
    set(svg,'viewBox','0 0 '+next.W+' '+next.H);
    set(svg,'aria-label',spec.title || spec.type);
    set(svg,'data-chart',spec.type);
    for(const [key,g] of rowsByKey) if(!next.map.has(key)) {
      g.remove(); rowsByKey.delete(key);
    }
    for(const r of next.map.values()){
      let group=rowsByKey.get(r.key);
      if(!group){
        group=make('g');
        set(group,'role','button');set(group,'data-key',r.key);set(group,'tabindex',0);
        set(group,'style','cursor:pointer');
        group.append(make('title'));
        marks.append(group);rowsByKey.set(r.key,group);
      }
      const label=r.description.join(' · ');
      set(group,'aria-label',label);
      if(group.firstElementChild.textContent!==label)group.firstElementChild.textContent=label;
    }
    for(const [id,g] of graphics) if(!next.list.has(id)){
      if(duration && (!g.key || next.map.has(g.key))){
        g.remove=true;
        set(g.node,'pointer-events','none');
        moving.push([g,'opacity',tween(g.current.opacity??1,0),0]);
      } else {g.node.remove();graphics.delete(id);}
    }
    for(const [id,item] of next.list){
      const {tag,r,attrs,content}=item;
      let g=graphics.get(id);
      if(g && g.node.localName!==tag){g.node.remove();g=null;}
      if(!g){
        const node=make(tag);
        set(node,'data-mark',item.id);
        (r?rowsByKey.get(r.key):base).append(node);
        graphics.set(id,g={node,key:r?.key,current:{}});
        if(duration)apply(g,'opacity',0);
      }
      if(g.remove){g.remove=false;g.node.removeAttribute('pointer-events');}
      if(g.node.textContent!==content)g.node.textContent=content;
      const target={opacity:1,...attrs};
      for(const k of Object.keys(g.current)) if(!(k in target)) {
        g.node.removeAttribute(k==='arc'?'d':k);
        delete g.current[k];
      }
      for(const [k,v] of Object.entries(target)){
        const old=g.current[k];
        if(old===v || (k==='arc' && String(old)===String(v)))continue;
        const fn=duration && (k==='d'||k==='arc'||typeof v==='number') && tween(old,v);
        if(fn)moving.push([g,k,fn,v]);else apply(g,k,v);
      }
    }
    if(!moving.length)duration=0;
    highlight(); transform();
  }
  function highlight() {
    for(const [key,g] of rowsByKey) {
      const active=key===selected;
      set(g,'aria-pressed',active);
      set(g,'opacity',selected!=null&&!active?.42:1);
      set(g,'filter',active?'drop-shadow(0px 2px 2px rgba(0,80,120,.26))':null);
    }
    for(const g of graphics.values()) if(g.current['data-source']!=null){
      const a=g.current['data-source'],b=g.current['data-target'];
      set(g.node,'opacity',selected===null||selected===a||selected===b?1:.18);
    }
  }
  function transform(){
    if(!layout)return;
    dx=clamp(dx,layout.W*(1-scale),0);
    dy=clamp(dy,layout.H-layout.extent*scale,0);
    set(plane,'transform','translate('+dx+' '+dy+') scale('+scale+')');
    set(svg,'data-zoom',scale);
    svg.style.touchAction=layout.extent>layout.H||scale>1?'none':'manipulation';
  }
  function emit(kind,key) {
    const row=layout.map.get(key)?.row;
    const event={type:kind,key,row,chart:spec.type,selected,zoom:scale,x:dx,y:dy};
    if(kind==='select')options.onSelect?.(key,row);
    if(kind==='drill')options.onDrill?.(key,row);
    options.onChange?.(event);
  }
  function alive(){ if(disposed)error('destroyed'); }
  function update(patch) {
    alive();
    const s={type:'column',rows:[],...spec,...patch};
    if('rows' in patch && Array.isArray(patch.rows))s.rows=patch.rows.map(row=>Object.freeze({...row}));
    if('series' in patch && Array.isArray(patch.series))s.series=patch.series.map(d=>typeof d==='string'?d:{...d});
    const next=plan(s);
    const seconds=number(s.duration??options.duration??.35,'duration');
    if(seconds<0)error('negative duration');
    if('selected' in patch)selected=patch.selected==null?null:stringKey(patch.selected);
    if(!next.map.has(selected))selected=null;
    if(s.type!==spec?.type) {dx=dy=0;scale=1;}
    spec=s;
    reconcile(next,seconds);
    dirty=false;
    return api;
  }
  function frame(dt=0) {
    if(disposed||!layout)return false;
    if(!Number.isFinite(dt)||dt<0)error('invalid time step');
    // A synchronous refresh (e.g. a paused seek) can beat ResizeObserver delivery.
    if(dirty||dt===0) {
      dirty=false;
      if(element.clientWidth && (layout.W!==Math.max(180,element.clientWidth)||layout.H!==Math.max(128,element.clientHeight)))
        reconcile(plan(spec),0);
    }
    if(!moving.length)return false;
    elapsed=Math.min(elapsed+dt,duration);
    const p=elapsed/duration;
    animate(p*p*(3-2*p));
    if(p===1)highlight();
    return moving.length>0;
  }
  function select(key,notify=false){
    alive();
    if(key!=null)key=stringKey(key);
    if(key!=null && !layout?.map.has(key))error('unknown selection '+key);
    selected=key;
    highlight();
    if(notify)emit('select',key);
    return api;
  }
  function drill(key=selected) {
    if(key==null)return;
    select(key);
    emit('drill',selected);
  }
  function zoom(k,x=layout.W/2,y=layout.H/2){
    alive();
    const z=clamp(number(k,'zoom'),1,8), ratio=z/scale;
    dx=x+(dx-x)*ratio;dy=y+(dy-y)*ratio;scale=z;transform();
    return api;
  }
  function reset() {
    alive();dx=dy=0;scale=1;transform();select(null);return api;
  }
  function snapshot(){
    alive();
    return {type:spec?.type,selected,zoom:scale,x:dx,y:dy,animating:!!moving.length,
      keys:layout?[...layout.map.keys()]:[],diagnostics:layout?[...layout.diagnostics]:[],
      points:layout?[...layout.map.values()].map(r=>({key:r.key,label:r.label,values:r.raw.slice(),text:r.text.slice()})):[]};
  }
  const handlers=[];
  function on(name,fn,opt){svg.addEventListener(name,fn,opt);handlers.push([name,fn]);}
  const keyOf=e=>{const g=e.target.closest('[data-key]');return g?.parentNode===marks?g.getAttribute('data-key'):null;};
  function cursor(e) {
    const box=svg.getBoundingClientRect();
    return [(e.clientX-box.left)*layout.W/box.width,(e.clientY-box.top)*layout.H/box.height];
  }
  on('click',e=>{
    if(!layout||dragged)return;
    const key=keyOf(e);
    if (key!=null || selected!=null) select(key,true);
  });
  on('dblclick',e=>{
    const key=keyOf(e);
    if(key!=null && !dragged)drill(key);
  });
  on('keydown',e=>{
    const key=keyOf(e);
    if(!layout||key==null)return;
    if (e.key==='Enter')drill(key);
    else if(e.key===' ')select(key,true);
    else if(e.key==='Escape'){reset();emit('select',null);}
    else if(e.key==='+'||e.key==='-'){zoom(scale*(e.key==='+'?1.3:1/1.3));emit('zoom',key);}
    else return;
    e.preventDefault();
  });
  on('wheel',e=>{
    if(!layout)return;
    if(scale===1 && layout.extent>layout.H && !e.ctrlKey && !e.metaKey) {
      const old=dy;
      dy-=e.deltaY;transform();
      if(old===dy)return;
      emit('pan',selected);
    } else {
      if(scale===1 && e.deltaY>=0)return;
      zoom(scale*Math.exp(-e.deltaY*.0018),...cursor(e));emit('zoom',selected);
    }
    e.preventDefault();
  },{passive:false});
  on('pointerdown',e=>{
    if(!layout||!e.isPrimary)return;
    dragged=false;
    if(scale===1 && layout.extent<=layout.H)return;
    const [x,y]=cursor(e);
    drag={x,y,dx,dy,id:e.pointerId};
  });
  on('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const [x,y]=cursor(e);
    if(!dragged && Math.hypot(x-drag.x,y-drag.y)<4)return;
    if(!dragged)svg.setPointerCapture(e.pointerId);
    dragged=true;dx=drag.dx+x-drag.x;dy=drag.dy+y-drag.y;transform();
  });
  function release(e){
    if(drag?.id!==e.pointerId)return;
    drag=null;if(dragged)emit('pan',selected);
  }
  on('pointerup',release);on('pointercancel',release);on('lostpointercapture',release);
  on('focusin',e=>{
    if(!layout)return;
    const group=rowsByKey.get(keyOf(e));
    if(!group)return;
    const box=group.getBBox(), y=box.y*scale+dy, h=box.height*scale;
    if(y<0)dy-=y;
    else if(y+h>layout.H)dy+=layout.H-y-h;
    transform();
  });
  function destroy(){
    if(disposed)return;
    disposed=true;
    if(resize)resize.disconnect();
    for(const [name,fn] of handlers)svg.removeEventListener(name,fn);
    svg.remove();graphics.clear();rowsByKey.clear();moving=[];
    layout=spec=drag=null;
  }
  const api={update,frame,select,drill,zoom,reset,snapshot,destroy};
  return api;
}
