// Sample one horizontal, uniformly styled DOM text run. The owner decides
// when the layout and its fonts are ready, and when a new sample is needed.
export function createImprint(root/*inkwarm:start*/,warm/*inkwarm:end*/){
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
  // Only raw, successful samples and compact alpha checks live here.
  // Never retain DOM nodes, motion buffers or previous assignments.
  /*inkfield:start*/// Uses the original exact per-grapheme quotas and starts, but stratifies
  // the ink in two dimensions. Keep the existing sampler for unprofiled runs.
  function sampleBands(mask,w,h,columns,ink,points,total,bounds){
    const count=points.length/4;
    const rows=Math.max(1,Math.round(Math.sqrt(total/(255*count))));
    for(let y=0;y<h;y+=rows)band(y,mask,w,h,rows,bounds,columns,ink,points);
    function band(y,mask,w,h,rows,bounds,columns,ink,points){
      const end=Math.min(h,y+rows);
      let left=0,right=w;
      if(bounds){
        left=w;right=0;
        for(let j=y;j<end;j++){
          left=Math.min(left,bounds[2*j]);
          right=Math.max(right,bounds[2*j+1]);
        }
      }
      for(let x=left;x<right;x++){
        let mass=0,sy=0;
        for(let j=y,p=4*(y*w+x)+3;j<end;j++,p+=4*w){
          const a=mask[p];
          mass+=a;sy+=a*j;
        }
        if(!mass)continue;
        const g=ink[columns[x]],seen=g.seen;
        g.seen+=mass;
        while(g.written<g.quota){
          const goal=(g.written+.5)*g.mass/g.quota-seen;
          if(goal>=mass)break;
          const k=4*(g.start+g.written++);
          let u=x+goal/mass,v=.5+sy/mass;
          let a=mask[(Math.floor(v)*w+x)*4+3];
          // A centroid can straddle a gap. Stay on the same grapheme, in
          // this one-pitch band, preferring an immediately adjacent ink cell.
          if(a<128){
            for(let j=y;j<end;j++){
              for(let col=Math.max(0,x-1);col<=Math.min(w-1,x+1);col++){
                const q=mask[(j*w+col)*4+3];
                if(q>a&&ink[columns[col]]===g){a=q;u=col+.5;v=j+.5;}
              }
            }
          }
          points[k]=u/w;points[k+1]=v/h;
          points[k+2]=a/255;points[k+3]=g.ordinal;
        }
      }
    }
    if(ink.some(g=>g.mass&&g.written!==g.quota))throw Error('Incomplete ink sampling');
  }
  /*inkfield:end*/const recent=new Map(),budget=8*1024*1024;
  let retained=0/*inkwarm:start*/,serial=0/*inkwarm:end*/;
  /*inkwarm:start*/// Equal metrics do not imply equal glyphs. The downstream samplers
  // read only alpha. Compare all 256 coverage levels, including edges and
  // sites below half coverage, before crossing a DOM mount boundary.
  function identicalMask(alpha,mask){
    if(!alpha||alpha.length*4!==mask.length)return false;
    for(let i=0;i<alpha.length;i++)if(alpha[i]!==mask[4*i+3])return false;
    return true;
  }
  /*inkwarm:end*/
  function remember(key,out){/*inkfield:start*/
    const budget=out.grid?48*1024*1024:8*1024*1024;/*inkfield:end*/
    const bytes=/*inkwarm:start*/(out.alpha?.byteLength??0)+
      (out.back?out.back.map.byteLength+2*out.back.key.length+128:0)+/*inkwarm:end*/out.points.buffer.byteLength+out.profile.buffer.byteLength+2*key.length+256/*inkfield:start*/+(out.grid?.byteLength??0)/*inkfield:end*/;
    if(bytes>budget)return;
    /*inkwarm:start*/if(recent.has(key)){retained-=recent.get(key).bytes;recent.delete(key);}
    /*inkwarm:end*/
    while(recent.size>=64||retained+bytes>budget){
      const oldest=recent.keys().next().value;
      retained-=recent.get(oldest).bytes;recent.delete(oldest);
    }
    recent.set(key,{bytes,out/*inkwarm:start*/,serial:++serial/*inkwarm:end*/});retained+=bytes;
  }
  /*inkprofile:end*/return function sample(el,count/*inkprofile:start*/,profile,scope/*inkfield:start*/,side/*inkwarm:start*/,guess,face,prior/*inkwarm:end*//*inkfield:end*//*inkprofile:end*/){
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
    /*inkprofile:start*//*inkwarm:start*/if(face){
      const scale=profileScale(width,height,count);
      if(!profile||!side||side>1024||count>65536||Math.ceil(width*scale)*Math.ceil(height*scale)>1048576){
        if(face.predict)return;
        face=null;
      }
    }
    /*inkwarm:end*/let key;
    if(profile&&scope!==undefined){
      // Compare the actual glyph boxes before skipping rasterization.
      // Equal outer bounds do not imply equal alignment or kerning.
      /*inkwarm:start*/if(guess){
        if(!side||style.fontVariantNumeric!=='tabular-nums'||ink.length!==guess.length||
           ink.length!==text.data.length||!/^\d+$/.test(text.data))return;
        for(const g of ink)g.segment=guess[g.ordinal];
      }
      const scopeKey=face?[face.owner,...face.epoch]:scope;
      /*inkwarm:end*/key=JSON.stringify([/*inkwarm:start*/scopeKey??/*inkwarm:end*/scope,count,/*inkfield:start*/side,/*inkfield:end*//*inkwarm:start*/guess??/*inkwarm:end*/text.data,width,height,top-box.top,sx,sy,
        el.closest('[lang]')?.lang||'',/*inkwarm:start*/face?null:/*inkwarm:end*/style.font,style.fontStyle,/*inkwarm:start*/face?.weight??/*inkwarm:end*/style.fontWeight,style.fontSize,/*inkwarm:start*/face?.font??/*inkwarm:end*/style.fontFamily,
        style.fontKerning,style.fontStretch,style.fontVariantNumeric,style.letterSpacing,
        ink.map(g=>[g.ordinal,g.left,g.right])]);
      const hit=recent.get(key);
      /*inkwarm:start*/if((guess||face?.predict)&&hit)return;
      if(!guess&&!face&&warm){
        const prepared=warm.take(key,prior?.key);
        if(prepared&&!hit){
          const old=prior&&recent.get(prior.key),hint=prepared.plan;
          const plan=old&&hint?.key===prior.key&&old.serial===hint.serial?
            {...hint,basis:old.out.points}:null;
          remember(key,prepared.out);
          return {...prepared.out,cacheKey:key,preparedField:prepared.field,plan};
        }
      }
      /*inkwarm:end*/if(/*inkwarm:start*/!face&&/*inkwarm:end*/hit){
        recent.delete(key);recent.set(key,hit);
        /*inkwarm:start*/const source=prior&&recent.get(prior.key),back=source?.out.back;
        const plan=back&&back.key===key&&back.serial===hit.serial?
          {basis:source.out.points,map:back.map,aspect:back.aspect,beforeText:prior.text,afterText:text.data}:null;
        /*inkwarm:end*/return {...hit.out,cached:true/*inkwarm:start*/,cacheKey:key,plan/*inkwarm:end*/};
      }
    }
    /*inkprofile:end*/// Rasterize the source glyphs with opaque paint even for a transparent
    // handoff. Bound scratch space independently from the output budget.
    const scale=/*inkprofile:start*/profile?profileScale(width,height,count):/*inkprofile:end*/Math.min(4,16384/width,16384/height,Math.sqrt(8388608/(width*height)),
      Math.max(1,Math.sqrt(8*count/(width*height))));
    const w=Math.ceil(width*scale),h=Math.ceil(height*scale);
    /*inkwarm:start*/// Bound speculative image, point and field storage independently.
    if((guess||face?.predict)&&(!key||side>1024||w*h>1048576||count>65536))return;
    /*inkwarm:end*/try{
      canvas??=doc.createElement('canvas');
      canvas.lang=el.closest('[lang]')?.lang||'';
      if(canvas.width!==w)canvas.width=w;
      if(canvas.height!==h)canvas.height=h;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      if(!ctx)return out;
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
      if('lang' in ctx)ctx.lang=canvas.lang||'inherit';
      ctx.font=style.fontStyle+' '+/*inkwarm:start*/(face?.weight??/*inkwarm:end*/style.fontWeight/*inkwarm:start*/)/*inkwarm:end*/+' '+style.fontSize+' '+/*inkwarm:start*/(face?.font??/*inkwarm:end*/style.fontFamily/*inkwarm:start*/)/*inkwarm:end*/;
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
      /*inkwarm:start*/if(guess||face?.predict){
        const old=guess&&!face&&prior&&recent.get(prior.key);
        const reverse=old&&{key:prior.key,serial:old.serial,text:prior.text,
          aspect:old.out.width/old.out.height,points:old.out.points.slice()};
        warm.run({key,mask,w,h,width,height,count,side,ink,clusters:out.clusters,face:!!face,reverse,afterText:guess},
          assemble,sampleBands,profile,writeInkField,matchInk);
        return;
      }
      if(face&&key){
        const hit=recent.get(key),prepared=warm?.take(key);
        if(hit&&identicalMask(hit.out.alpha,mask)){
          recent.delete(key);recent.set(key,hit);
          return {...hit.out,cached:true};
        }
        if(prepared&&identicalMask(prepared.out.alpha,mask)){
          remember(key,prepared.out);
          return {...prepared.out,preparedField:prepared.field};
        }
      }
      assemble(mask,w,h,width,ink,count,out,side,profile,sampleBands,!!face);
      if(out.status!==1)return out;
      function assemble(mask,w,h,width,ink,count,out,side,profile,sampleBands,retainAlpha){
      const fail=status=>{out.status=status;return out;};
      /*inkwarm:end*/// Assign each column to its DOM grapheme, ignoring whitespace but
      // preserving whitespace in the ordinals. No list of opaque pixels.
      const columns=new Uint32Array(w);
      for(let x=0,j=0;x<w;x++){
        const cx=(x+.5)*width/w;
        while(j+1<ink.length&&2*cx>=ink[j].right+ink[j+1].left)j++;
        columns[x]=j;
      }
      let total=0;
      /*inkfield:start*/let bounds;
      if(side){
        const image=/*inkwarm:start*/retainAlpha?(out.alpha=new Uint8Array(w*h)):/*inkwarm:end*/null;
        bounds=new Uint16Array(2*h);

        const mass=new Uint32Array(w);
        for(let y=0;y<h;y++)collect(y,w,mask,mass,image,bounds);
        for(let x=0;x<w;x++){
          total+=mass[x];ink[columns[x]].mass+=mass[x];
        }
        function collect(y,w,mask,mass,image,bounds){
          let lo=w,hi=0;
          for(let x=0,k=y*w;x<w;x++,k++){
            const alpha=mask[4*k+3];
            if(image)image[k]=alpha;
            if(!alpha)continue;
            if(lo===w)lo=x;
            hi=x+1;mass[x]+=alpha;
          }
          bounds[y*2]=lo;bounds[y*2+1]=hi;
        }
      }else{
      /*inkfield:end*/for(let y=0,p=3;y<h;y++)for(let x=0;x<w;x++,p+=4){
        const alpha=mask[p];
        if(alpha){total+=alpha;ink[columns[x]].mass+=alpha;}
      }
      /*inkfield:start*/}
      /*inkfield:end*/if(!total)return fail(-1);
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
      /*inkfield:start*/if(side)sampleBands(mask,w,h,columns,ink,out.points,total,bounds);
      else{
      /*inkfield:end*/const frac=x=>x-Math.floor(x);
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
      /*inkfield:start*/}
      if(side)out.grid=new Float32Array(side*side);
      /*inkfield:end*//*inkprofile:start*/if(profile){
        const attributes=profile(mask,w,h,out.points/*inkfield:start*/,out.grid,bounds,total,/*inkwarm:start*/retainAlpha??/*inkwarm:end*/false/*inkfield:end*/);
        if(!(attributes instanceof Float32Array)||attributes.length!==out.points.length)
          throw Error('invalid ink profile');
        out.profile=attributes;
      }
      /*inkprofile:end*/out.status=1;/*inkwarm:start*/
      }/*inkwarm:end*/
      /*inkprofile:start*/if(key)remember(key,out);/*inkwarm:start*/
      if(key&&warm&&!face)out.cacheKey=key;/*inkwarm:end*/
      /*inkprofile:end*/return out;
    }catch{/*inkwarm:start*/if(guess||face?.predict)throw Error('Unable to prepare a speculative imprint');/*inkwarm:end*//*inkprofile:start*/if(profile)out.points.fill(0);/*inkprofile:end*/return fail(-3);}
  };
}
