// Sample one horizontal, uniformly styled DOM text run. The owner decides
// when the layout and its fonts are ready, and when a new sample is needed.
export function createImprint(root){
  const doc=root.ownerDocument,win=doc.defaultView;
  const segmenter=win.Intl.Segmenter&&new win.Intl.Segmenter(undefined,{granularity:'grapheme'});
  let canvas;
  /*inkprofile:start*/// Profile normals and margins need a denser raster than coverage alone.
  // Enforce the existing budget on the rounded canvas dimensions too.
  function profileScale(width,height,count){
    let hi=Math.min(32,16384/width,16384/height,Math.max(1,Math.sqrt(64*count/(width*height))));
    const fits=s=>{
      const w=Math.ceil(width*s),h=Math.ceil(height*s);
      return w<=16384&&h<=16384&&w*h<=8388608;
    };
    if(fits(hi))return hi;
    let lo=0;
    for(let n=0;n<32;n++){
      const mid=(lo+hi)/2;
      if(fits(mid))lo=mid;else hi=mid;
    }
    return lo;
  }
  // The view supplies an identity scoped to the DOM source and font epoch.
  // Only raw, successful samples live here. Never retain masks, DOM nodes,
  // motion buffers, or any assignment derived from an earlier source.
  const recent=new Map(),budget=8*1024*1024;
  let retained=0;
  function remember(key,out){
    const bytes=out.points.buffer.byteLength+out.profile.buffer.byteLength+2*key.length+256;
    if(bytes>budget)return;
    while(recent.size>=64||retained+bytes>budget){
      const oldest=recent.keys().next().value;
      retained-=recent.get(oldest).bytes;recent.delete(oldest);
    }
    recent.set(key,{bytes,out});retained+=bytes;
  }
  /*inkprofile:end*/return function sample(el,count/*inkprofile:start*/,profile,scope/*inkprofile:end*/){
    const valid=Number.isInteger(count)&&count>0&&count<=1048576;
    const out={status:-3,points:new Float32Array(valid?4*count:0),clusters:0,width:0,height:0};
    const fail=status=>{out.status=status;return out;};
    if(!valid)return out;
    if(!el?.isConnected||!root.contains(el))return fail(-1);
    const box=el.getBoundingClientRect(),style=win.getComputedStyle(el);
    const {width,height}=box;
    out.width=width;out.height=height;
    if(!width||!height||style.visibility!=='visible'||!el.textContent.trim())return fail(-1);
    if(!segmenter||el.namespaceURI!=='http://www.w3.org/1999/xhtml'||el.childNodes.length!==1||
       el.firstChild.nodeType!==3||style.writingMode!=='horizontal-tb'||style.direction!=='ltr'||
       style.textTransform!=='none'||style.fontVariantCaps!=='normal'||!['100%','normal'].includes(style.fontStretch)||
       !['normal','tabular-nums'].includes(style.fontVariantNumeric)||style.fontFeatureSettings!=='normal'||
       style.fontVariationSettings!=='normal')return fail(-2);
    const text=el.firstChild;
    if(text.length>16384||width>16384||height>16384||width*height>8388608)return out;
    // Layout rectangles already contain zoom and ancestor transforms.
    let sx=el.currentCSSZoom||1,sy=sx;
    for(let a=el;a;a=a.parentElement){
      const s=win.getComputedStyle(a);
      if((s.rotate&&s.rotate!=='none'&&s.rotate!=='0deg')||s.perspective!=='none')return fail(-2);
      if(s.scale&&s.scale!=='none'){
        const [x,y=x,z=1]=s.scale.split(' ').map(Number);
        if(!(x>0&&y>0&&z===1))return fail(-2);
        sx*=x;sy*=y;
      }
      if(s.transform==='none')continue;
      const m=new win.DOMMatrixReadOnly(s.transform);
      if(!m.is2D||m.b||m.c||m.a<=0||m.d<=0)return fail(-2);
      sx*=m.a;sy*=m.d;
    }
    const range=doc.createRange();
    range.selectNodeContents(el);
    const rows=range.getClientRects();
    if(!rows.length)return fail(-1);
    const top=rows[0].top;
    if(Array.from(rows).some(r=>Math.abs(r.top-top)>.25))return fail(-2);
    const ink=[];
    for(const {segment,index} of segmenter.segment(text.data)){
      const ordinal=out.clusters++;
      if(!segment.trim())continue;
      range.setStart(text,index);range.setEnd(text,index+segment.length);
      const rect=range.getBoundingClientRect();
      if(!rect.width)continue;
      const left=rect.left-box.left,right=rect.right-box.left;
      if(ink.length&&left<ink.at(-1).left-.25)return fail(-2);
      ink.push({ordinal,segment,left,right,mass:0});
    }
    if(!ink.length)return fail(-1);
    /*inkprofile:start*/let key;
    if(profile&&scope!==undefined){
      // Compare the actual glyph boxes before skipping rasterization.
      // Equal outer bounds do not imply equal alignment or kerning.
      key=JSON.stringify([scope,count,text.data,width,height,top-box.top,sx,sy,
        el.closest('[lang]')?.lang||'',style.font,style.fontStyle,style.fontWeight,style.fontSize,style.fontFamily,
        style.fontKerning,style.fontStretch,style.fontVariantNumeric,style.letterSpacing,
        ink.map(g=>[g.ordinal,g.left,g.right])]);
      const hit=recent.get(key);
      if(hit){
        recent.delete(key);recent.set(key,hit);
        return {...hit.out,cached:true};
      }
    }
    /*inkprofile:end*/// Rasterize the source glyphs with opaque paint even for a transparent
    // handoff. Bound scratch space independently from the output budget.
    const scale=/*inkprofile:start*/profile?profileScale(width,height,count):/*inkprofile:end*/Math.min(4,16384/width,16384/height,Math.sqrt(8388608/(width*height)),
      Math.max(1,Math.sqrt(8*count/(width*height))));
    const w=Math.ceil(width*scale),h=Math.ceil(height*scale);
    try{
      canvas??=doc.createElement('canvas');
      canvas.lang=el.closest('[lang]')?.lang||'';
      if(canvas.width!==w)canvas.width=w;
      if(canvas.height!==h)canvas.height=h;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      if(!ctx)return out;
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
      if('lang' in ctx)ctx.lang=canvas.lang||'inherit';
      ctx.font=style.fontStyle+' '+style.fontWeight+' '+style.fontSize+' '+style.fontFamily;
      ctx.fontKerning=style.fontKerning;
      ctx.letterSpacing=style.letterSpacing==='normal'?'0px':style.letterSpacing;
      ctx.direction='ltr';ctx.textAlign='left';ctx.textBaseline='alphabetic';
      const ascent=ctx.measureText('M').fontBoundingBoxAscent;
      if(!Number.isFinite(ascent))return out;
      ctx.setTransform(sx*w/width,0,0,sy*h/height,0,(top-box.top)*h/height);
      // Preserve contextual shaping within words. Canvas has no numeric
      // variant selector, so center each tabular digit in its actual DOM cell.
      const tabular=g=>style.fontVariantNumeric==='tabular-nums'&&/^[0-9]$/.test(g.segment);
      for(let i=0;i<ink.length;){
        const g=ink[i++];
        let word=g.segment,x=g.left/sx;
        if(tabular(g))x+=((g.right-g.left)/sx-ctx.measureText(word).width)/2;
        else while(i<ink.length&&ink[i].ordinal===ink[i-1].ordinal+1&&!tabular(ink[i]))word+=ink[i++].segment;
        ctx.fillText(word,x,ascent);
      }
      const mask=ctx.getImageData(0,0,w,h).data;
      // Assign each column to its DOM grapheme, ignoring whitespace but
      // preserving whitespace in the ordinals. No list of opaque pixels.
      const columns=new Uint32Array(w);
      for(let x=0,j=0;x<w;x++){
        const cx=(x+.5)*width/w;
        while(j+1<ink.length&&2*cx>=ink[j].right+ink[j+1].left)j++;
        columns[x]=j;
      }
      let total=0;
      for(let y=0,p=3;y<h;y++)for(let x=0;x<w;x++,p+=4){
        const alpha=mask[p];
        if(alpha){total+=alpha;ink[columns[x]].mass+=alpha;}
      }
      if(!total)return fail(-1);
      // Reserve one sample per inked grapheme if possible. Cumulative
      // rounding and stratified quantiles make the total exact and stable.
      const visible=ink.reduce((n,g)=>n+(g.mass>0),0);
      const reserve=count>=visible?visible:0;
      let sum=0,used=0,at=0;
      for(const g of ink){
        if(!g.mass)continue;
        sum+=g.mass;
        const target=Math.round(sum*(count-reserve)/total);
        g.start=at;g.quota=target-used+(reserve?1:0);g.seen=0;g.written=0;
        used=target;at+=g.quota;
      }
      const frac=x=>x-Math.floor(x);
      for(let y=0,p=3;y<h;y++)for(let x=0;x<w;x++,p+=4){
        const alpha=mask[p];
        if(!alpha)continue;
        const g=ink[columns[x]];
        g.seen+=alpha;
        while(g.written<g.quota){
          const i=g.start+g.written;
          if((g.written+frac(.5+i*.61803398875))*g.mass>=g.seen*g.quota)break;
          const k=4*i;
          out.points[k]=(x+frac(.5+i*.75487766625))/w;
          out.points[k+1]=(y+frac(.5+i*.569840291))/h;
          out.points[k+2]=alpha/255;out.points[k+3]=g.ordinal;
          g.written++;
        }
      }
      /*inkprofile:start*/if(profile){
        const attributes=profile(mask,w,h,out.points);
        if(!(attributes instanceof Float32Array)||attributes.length!==out.points.length)
          throw Error('invalid ink profile');
        out.profile=attributes;
      }
      /*inkprofile:end*/out.status=1;
      /*inkprofile:start*/if(key)remember(key,out);
      /*inkprofile:end*/return out;
    }catch{/*inkprofile:start*/if(profile)out.points.fill(0);/*inkprofile:end*/return fail(-3);}
  };
}
