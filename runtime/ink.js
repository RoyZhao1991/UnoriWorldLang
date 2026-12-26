import {WordSpan} from './vector.js';
// Composite in sRGB code space when the foreground has an opaque backing.
// Keep system font shaping. Upload only the changed area of the glyph atlas.
// General alpha compositing uses Canvas2D to preserve straight colours.
const inkShader=`
struct Shape {
  @builtin(position) p: vec4f,
  @location(0) local: vec2f,
  @location(1) @interpolate(flat) box: vec4f,
  @location(2) @interpolate(flat) ink: vec4f,
  @location(3) @interpolate(flat) end: vec4f
}
@group(0) @binding(0) var glyphs: texture_2d<f32>;
@vertex fn paint(@builtin(vertex_index) id:u32,
  @location(0) a:vec4f,@location(1) b:vec4f,@location(2) ink:vec4f,
  @location(3) dims:vec4f)->Shape{
  var o:Shape;
  o.end=b;
  let side=f32(id&1u)*2.-1.;
  var p:vec2f;
  if(dims.z>0. || dims.z == -4.){
    var center:vec2f;
    var tangent:vec2f;
    var extent=0.;
    if(dims.z == -4.){
      // One quad per straight segment, including both caps.
      center=(a.xy+a.zw)*.5;
      tangent=a.zw-a.xy;
      extent=.5*length(tangent);
      o.local=vec2f(f32(id>>1u)*2.-1.,side);
    }else{
      let j=f32(id>>1u)-1.;
      let t=saturate(j/dims.z);
      let ab=mix(a.xy,a.zw,t);
      let bc=mix(a.zw,b.xy,t);
      let cd=mix(b.xy,b.zw,t);
      let x=mix(ab,bc,t);
      let y=mix(bc,cd,t);
      tangent=y-x;
      center=mix(x,y,t);
      o.local=vec2f(j-clamp(j,0.,dims.z),side)*(dims.w+1.);
    }
    let axis=tangent*inverseSqrt(max(dot(tangent,tangent),1e-12));
    let axy=abs(axis);
    let h=max(axy.x,axy.y);
    let l=min(axy.x,axy.y);
    // A square pixel projects to the same width along both axes.
    let footprint=.5*(h+l);
    if(dims.z == -4.){o.local*=vec2f(extent,0.)+vec2f(dims.w+footprint);}
    p=center+axis*o.local.x+vec2f(-axis.y,axis.x)*o.local.y;
    o.box=vec4f(footprint,.5*(h-l),dims.w,1.);
    let weight=select(1.,smoothstep(.25,.75,dims.w),extent>0.);
    o.end=vec4f(1./h,.5/(h*max(l,.00001)),extent,weight);
  }else{
    let corner=vec2f(f32(id>>1u),f32(id&1u));
    o.local=(corner*2.-1.)*(a.zw+.5);
    p=a.xy+o.local;
    o.box=vec4f(a.zw,dims.w,dims.z);
    if(dims.z == -2.){p=a.xy+corner*a.zw;o.local=b.xy+corner*a.zw;}
  }
  o.p=vec4f(p*dims.xy+vec2f(-1.,1.),0.,1.);
  o.ink=ink;
  return o;
}
@fragment fn color(i:Shape)->@location(0) vec4f{
  if(i.box.w == -2.){
    let pixel=textureLoad(glyphs,vec2i(i.local),0);
    return vec4f(pixel.rgb*pixel.a,pixel.a);
  }
  if(i.box.w > 0.){
    // Project the square pixel onto the line normal. Its density is
    // trapezoidal. Subtract the CDF at the two sides of the strip.
    let t=vec2f(i.box.z,-i.box.z)-abs(i.local.y);
    let h=max(vec2f(0.),i.box.x-abs(t));
    let tail=h*h*i.end.y;
    let c=select(.5+t*i.end.x,select(tail,1.-tail,t>vec2f(0.)),abs(t)>vec2f(i.box.y));
    let tip=abs(i.local.x)-i.end.z;
    let strip=saturate(c.x-c.y);
    let cap=saturate(.5+i.box.z-length(vec2f(tip,i.local.y)));
    // For subpixel strokes, conserve the area of both semicircles.
    let e=.785398163*i.box.z;
    let narrow=strip*min(2.*(i.end.z+e),saturate(.5+e-tip));
    let wide=select(min(cap,strip),strip,tip<=0.);
    let a=saturate(i.ink.a)*mix(narrow,wide,i.end.w);
    return vec4f(saturate(i.ink.rgb)*a,a);
  }
  let q=abs(i.local)-i.box.xy+vec2f(i.box.z);
  let d=length(max(q,vec2f(0.)))+min(max(q.x,q.y),0.)-i.box.z;
  var coverage=saturate(.5-d);
  if(i.box.z<1.){
    // Intersect each axis with the pixel. Remove four corner patches
    // with the same total area as the rounded cutouts.
    let half=i.box.xy;
    let hit=min(2.*half,saturate(half-abs(i.local)+.5));
    let inner=half-vec2f(sqrt(1.-.785398163)*i.box.z);
    let cutout=hit-min(2.*inner,saturate(inner-abs(i.local)+.5));
    let area=hit.x*hit.y-cutout.x*cutout.y;
    coverage=mix(area,coverage,smoothstep(.4,1.,i.box.z));
  }
  var tint=i.ink;
  // A base with rounded corners goes directly on transparent black.
  if(i.box.w == -3.){
    return select(vec4f(0.),vec4f(tint.rgb,coverage),coverage>=0.5/255.);
  }
  if(i.box.w == -1.){tint=mix(i.ink,i.end,saturate(length(i.local)/i.box.z));}
  let a=saturate(tint.a)*coverage;
  return vec4f(saturate(tint.rgb)*a,a);
}`;

function inkPipeline(dev){
  const module=dev.createShaderModule({code:inkShader});
  const attributes=Array.from({length:4},(_,i)=>({shaderLocation:i,format:'float32x4',offset:16*i}));
  return dev.createRenderPipeline({layout:'auto',primitive:{topology:'triangle-strip'},
    vertex:{module,entryPoint:'paint',buffers:[{arrayStride:64,stepMode:'instance',attributes}]},
    fragment:{module,entryPoint:'color',targets:[{format:'rgba8unorm',blend:{
      color:{srcFactor:'one',dstFactor:'one-minus-src-alpha'},
      alpha:{srcFactor:'one',dstFactor:'one-minus-src-alpha'}
    }}]}});
}

// Linear interpolation error on a subinterval is at most max|B''|/(8*n²).
// Derivative control vectors also bound the speed of a monotone stroke.
export function strokeSteps(v,i,scale=1){
  const x=v[i+2]-v[i],y=v[i+3]-v[i+1];
  const u=v[i+4]-v[i+2],z=v[i+5]-v[i+3];
  const w=v[i+6]-v[i+4],h=v[i+7]-v[i+5];
  const second=Math.max(Math.hypot(u-x,z-y),Math.hypot(w-u,h-z));
  // Cusps, tight turns and retraced strokes retain native path coverage.
  const axisX=x+u+w,axisY=y+z+h;
  // Minimise the tangent projection over [0,1], including its interior
  // extremum. A reversed control vector need not reverse the actual path.
  const a=x*axisX+y*axisY,b=u*axisX+z*axisY,c=w*axisX+h*axisY;
  const speed=b<Math.min(a,c)?a-(a-b)*(a-b)/(a+c-2*b):Math.min(a,c);
  if(!(speed>0))return 0;
  const radius2=v[i+8]+2;
  if(speed*speed*3<second*(axisX*axisX+axisY*axisY)*radius2){
    // The weakest tangent and strongest bend may lie in different pieces.
    // Bound each subinterval by the convex hull of its derivative controls.
    for(let k=0;k<8;k++){
      const t=k/8,s=1-t;
      const a=s*s*x+2*s*t*u+t*t*w,b=s*s*y+2*s*t*z+t*t*h;
      const dx=s*(u-x)+t*(w-u),dy=s*(z-y)+t*(h-z);
      const ex=dx+(w-2*u+x)/8,ey=dy+(h-2*z+y)/8;
      const d=a*a+b*b;
      const m=d+Math.min(0,a*dx+b*dy,a*(dx+ex)+b*(dy+ey))/8;
      if(!(m>0)||3*m*m<d*radius2*Math.max(Math.hypot(dx,dy),Math.hypot(ex,ey)))return 0;
    }
  }
  const n=Math.ceil(Math.sqrt(second*scale*6));
  return n<=128?Math.max(1,n):0;
}

export function createInk(dev){
  let pipeline,filter,sampler;
  // A changing canvas often has more tiny mip levels than useful draw
  // calls. Issue the entire chain in one compute pass, one dispatch per
  // level. The sRGB read view decodes before interpolation. Storage writes
  // to the same bytes are unorm, so encode RGB once and keep alpha linear.
  function pyramid(texture){
    if(!filter){
      const module=dev.createShaderModule({code:`
        @group(0) @binding(0) var src: texture_2d<f32>;
        @group(0) @binding(1) var smp: sampler;
        @group(0) @binding(2) var dst: texture_storage_2d<rgba8unorm,write>;
        @compute @workgroup_size(8,8) fn downsample(@builtin(global_invocation_id) id:vec3u){
          let size=textureDimensions(dst);
          if(any(id.xy>=size)){return;}
          let uv=(vec2f(id.xy)+0.5)/vec2f(size);
          let c=textureSampleLevel(src,smp,uv,0.);
          let rgb=select(1.055*pow(c.rgb,vec3f(1./2.4))-.055,12.92*c.rgb,c.rgb<=vec3f(.0031308));
          textureStore(dst,vec2i(id.xy),vec4f(rgb,c.a));
        }`});
      filter=dev.createComputePipeline({layout:'auto',compute:{module,entryPoint:'downsample'}});
      sampler=dev.createSampler({minFilter:'linear',magFilter:'linear'});
    }
    const levels=[],layout=filter.getBindGroupLayout(0);
    for(let i=1;i<texture.mipLevelCount;i++){
      const src=texture.createView({baseMipLevel:i-1,mipLevelCount:1,format:'rgba8unorm-srgb',usage:GPUTextureUsage.TEXTURE_BINDING});
      const dst=texture.createView({baseMipLevel:i,mipLevelCount:1});
      const group=dev.createBindGroup({layout,entries:[{binding:0,resource:src},{binding:1,resource:sampler},{binding:2,resource:dst}]});
      levels.push([group,Math.ceil(Math.max(1,texture.width>>i)/8),Math.ceil(Math.max(1,texture.height>>i)/8)]);
    }
    return (_,compute)=>{
      const pass=compute();
      pass.setPipeline(filter);
      for(const [group,x,y] of levels){pass.setBindGroup(0,group);pass.dispatchWorkgroups(x,y);}
      pass.end();
    };
  }

  function stream(texture,metrics,density){
    pipeline??=inkPipeline(dev);
    const canvas=new OffscreenCanvas(1,1),ctx=canvas.getContext('2d',{willReadFrequently:true});
    let glyphs,group,width,height,scale;
    function allocate(w,h){
      if(glyphs&&w<=glyphs.width&&h<=glyphs.height)return;
      glyphs?.destroy();
      canvas.width=w;canvas.height=h;
      glyphs=dev.createTexture({format:'rgba8unorm',size:[w,h],
        usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
      group=dev.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:glyphs.createView()}]});
      metrics.auxBytes=w*h*4+vb.size;
    }
    const clearValue=[0,0,0,1];
    const desc={colorAttachments:[{view:null,loadOp:'clear',storeOp:'store',clearValue}]};
    // Four vec4 slots. Secondary control points, gradient colour and
    // atlas origin are mutually exclusive and share the second slot.
    const draws=[],text=[],words=new Float32Array(16*1024);
    const bits=new Int32Array(words.buffer),sent=new WordSpan();
    const vb=dev.createBuffer({size:words.byteLength,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.VERTEX});
    let count,ntext,opaque,valid,corner,dirty=true;
    // Foreground coverage must lie entirely on opaque pixels. If the
    // control hull reaches a corner, retain native straight-alpha paint.
    function inside(x,y,w,h){
      return x>=corner&&x+w<=width-corner || y>=corner&&y+h<=height-corner;
    }
    function add(type,radius){
      const offset=count*16;
      const id=type>0?type*2+6:4;
      const last=draws.at(-1);
      if(last?.vertices===id)last.count++;
      else draws.push({vertices:id,count:1,start:count});
      count++;
      words[offset+12]=2/width;words[offset+13]=-2/height;
      words[offset+14]=type;words[offset+15]=radius;
      return offset;
    }
    function put(j,v,i){
      words[j]=v[i];words[j+1]=v[i+1];words[j+2]=v[i+2];words[j+3]=v[i+3];
    }
    function shape(kind,v,i){
      if(!valid||count>=words.length/16){valid=false;return;}
      const x=v[i],y=v[i+1];
      // A covering opaque rectangle is exactly a render-pass clear.
      // Earlier commands can no longer contribute to any pixel.
      if(kind==='rect'&&x<=0&&y<=0&&v[i+2]+x>=width&&v[i+3]+y>=height&&v[i+7]===1){
        if(v[i+8]===0){
          for(let k=0;k<3;k++)clearValue[k]=Math.min(1,Math.max(0,v[i+4+k]));
          clearValue[3]=1;
          count=ntext=draws.length=corner=0;
          opaque=true;
          return;
        }
        if(!opaque&&v[i+8]>0){
          clearValue.fill(0);opaque=true;
          corner=v[i+8]+1;
        }
      }
      if(!opaque){valid=false;return;}
      if(kind==='curve'||kind==='line'){
        const cubic=kind==='curve',k=i+(cubic?8:4);
        if(v[k]<=0)return;
        const n=cubic?strokeSteps(v,i):1;
        if(!n){valid=false;return;}
        if(corner){
          // The stroke stays in the control hull dilated by its radius.
          const r=v[k]*.5+1;
          let ax=x,ay=y,bx=x,by=y;
          for(let u=i+2;u<k;u+=2){
            ax=Math.min(ax,v[u]);ay=Math.min(ay,v[u+1]);
            bx=Math.max(bx,v[u]);by=Math.max(by,v[u+1]);
          }
          if(!inside(ax-r,ay-r,bx-ax+2*r,by-ay+2*r)){valid=false;return;}
        }
        if(!cubic&&Math.max(Math.abs(v[i+2]-x),Math.abs(v[i+3]-y))<1e-6){valid=false;return;}
        const j=add(cubic?(n===1?1:Math.ceil(n/8)*8):-4,v[k]*.5);
        put(j,v,i);
        if(cubic)put(j+4,v,i+4);
        put(j+8,v,k+1);
      }else if(kind==='rect'){
        const a=v[i+2]/2,b=v[i+3]/2;
        if(a<=0||b<=0){valid=false;return;}
        if(corner&&count&&!inside(x-1,y-1,2*a+2,2*b+2)){valid=false;return;}
        const j=add(corner&&!count?-3:0,Math.max(0,Math.min(a,b,v[i+8])));
        words[j]=x+a;words[j+1]=y+b;words[j+2]=a;words[j+3]=b;
        put(j+8,v,i+4);
      }else{
        const r=v[i+2];if(r<=0)return;
        if(corner&&!inside(x-r-1,y-r-1,r*2+2,r*2+2)){valid=false;return;}
        const j=add(-1,r);
        words[j]=x;words[j+1]=y;words[j+2]=words[j+3]=r;
        put(j+8,v,i+3);put(j+4,v,i+7);
      }
    }
    function label(s,v,i){
      if(!valid||!opaque||count>=words.length/16){valid=false;return;}
      const old=text[ntext],style=v.subarray(i,i+8);
      const j=add(-2,0);
      // Moving a glyph run by whole target pixels preserves its raster
      // phase and its place in the atlas. Only the destination changes.
      if(old?.rect&&old.s===s&&style.every((x,k)=>k<2?Number.isInteger(x-old.style[k]):x===old.style[k])){
        old.j=j;
        for(let k=0;k<2;k++){
          old.rect[k]+=style[k]-old.style[k];
          old.style[k]=style[k];
        }
        if(corner&&!inside(...old.rect))valid=false;
      }else{
        text[ntext]={s,style:style.slice(),j};dirty=true;
      }
      ntext++;
    }
    function sheet(){
      text.length=ntext;
      if(!dirty)return true;
      // Retain metrics and texels for unchanged runs. A line break in
      // atlas packing can move a subsequent run even if its text is static.
      ctx.textBaseline='top';ctx.textRendering='geometricPrecision';
      let u=0,t=0,row=0,extent=0;
      for(const tag of text){
        if(!tag.rect){
          const [x,y,h,r,g,b,a,align]=tag.style;
          ctx.font=`500 ${h/scale}px system-ui,sans-serif`;
          ctx.textAlign=['left','center','right'][align*2]??'left';
          const m=ctx.measureText(tag.s);
          const l=Math.floor(x-scale*m.actualBoundingBoxLeft)-2,top=Math.floor(y-scale*m.actualBoundingBoxAscent)-2;
          const w=Math.ceil(x+scale*m.actualBoundingBoxRight)+2-l,ht=Math.ceil(y+scale*m.actualBoundingBoxDescent)+2-top;
          tag.rect=[l,top,w,ht,-1,-1];
          tag.font=ctx.font;tag.align=ctx.textAlign;
          tag.color=`rgba(${255*r},${255*g},${255*b},${a})`;
        }
        const [,,w,h,x,y]=tag.rect;
        if(u+w>width){u=0;t+=row;row=0;}
        if(w>width||t+h>height||!Number.isFinite(w+h)||(corner&&!inside(...tag.rect))){
          text.length=0;return false;
        }
        tag.redraw=u!==x||t!==y;
        tag.rect[4]=u;tag.rect[5]=t;
        u+=w;row=Math.max(row,h);extent=Math.max(u,extent);
      }
      const old=glyphs;
      allocate(Math.max(1,extent),Math.max(1,t+row));
      let x0=extent,y0=t+row,x1=0,y1=0;
      ctx.textBaseline='top';ctx.textRendering='geometricPrecision';
      for(const tag of text){
        if(glyphs===old&&!tag.redraw)continue;
        const [l,top,w,h,x,y]=tag.rect;
        x0=Math.min(x0,x);y0=Math.min(y0,y);
        x1=Math.max(x1,x+w);y1=Math.max(y1,y+h);
        ctx.resetTransform();
        ctx.clearRect(x,y,w,h);
        ctx.scale(scale,scale);
        ctx.font=tag.font;ctx.textAlign=tag.align;ctx.fillStyle=tag.color;
        ctx.fillText(tag.s,(tag.style[0]-l+x)/scale,(tag.style[1]-top+y)/scale);
      }
      if(x1>x0&&y1>y0){
        const origin=[x0,y0];
        dev.queue.copyExternalImageToTexture({source:canvas,origin},{texture:glyphs,origin},[x1-x0,y1-y0]);
        upload+=4*(x1-x0)*(y1-y0);
      }
      dirty=false;return true;
    }
    // Zoom changes the target and glyph raster phase. The command
    // storage and shaping context are independent of pixel density.
    function retarget(next,s){
      width=next.width;height=next.height;scale=s;
      desc.colorAttachments[0].view=next.createView({format:'rgba8unorm',mipLevelCount:1});
      glyphs?.destroy();glyphs=group=null;
      metrics.auxBytes=vb.size;
      text.length=0;dirty=true;
    }
    let upload;
    retarget(texture,density);
    return {
      retarget,shape,text:label,finish(){},
      reset(){count=corner=ntext=upload=draws.length=0;opaque=false;valid=true;},
      send(){
        if(!valid||!opaque||!sheet())return null;
        for(const tag of text)words.set(tag.rect,tag.j);
        if(sent.update(bits,0,count*16)&&sent.length){
          dev.queue.writeBuffer(vb,sent.first*4,bits,sent.first,sent.length);
          upload+=sent.length*4;
        }
        return upload;
      },
      draw(begin){
        const p=begin(desc);
        p.setPipeline(pipeline);p.setVertexBuffer(0,vb);p.setBindGroup(0,group);
        for(const d of draws)p.draw(d.vertices,d.count,0,d.start);
        p.end();
      },
      destroy(){glyphs?.destroy();vb.destroy();metrics.auxBytes=0;}
    };
  }
  return {stream,pyramid};
}
