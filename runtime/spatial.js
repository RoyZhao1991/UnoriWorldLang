// Packed geometry authoring and streaming for WorldLang. No DOM or WebGPU dependency.
// The host owns resource creation and disposal. Nothing is fetched implicitly.
export function createSpatial(){
  const check=(ok,msg)=>{if(!ok)throw RangeError(msg)};
  const finite=Number.isFinite;
  const vector=a=>a?.length===3&&finite(a[0])&&finite(a[1])&&finite(a[2]);
  const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
  const add=(a,b)=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
  const mul=(a,b)=>[a[0]*b,a[1]*b,a[2]*b];
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const length=a=>Math.hypot(...a);
  const norm=a=>{const l=length(a);check(l>0&&finite(l),'degenerate direction');return mul(a,1/l)};
  const at=(p,i)=>[p[3*i],p[3*i+1],p[3*i+2]];
  const fract=x=>x-Math.floor(x);
  const smooth=t=>t*t*t*(10+t*(6*t-15));
  const clamp=t=>Math.min(1,Math.max(0,t));
  function packed(p){
    check(p?.length>0&&p.length%3===0&&p.every(finite),'expected packed finite xyz');
    return p.length/3;
  }
  function weighted(items,count,visit){
    let sum=0;
    for(const e of items)sum+=e.mass;
    check(sum>0&&finite(sum),'empty sample support');
    let i=0,base=0;
    for(let j=0;j<count;j++){
      const w=sum*((j+0.5)/count);
      while(i+1<items.length&&base+items[i].mass<=w)base+=items[i++].mass;
      visit(items[i],(w-base)/items[i].mass,j);
    }
  }
  // Projected-area importance sampling. A line passing through N faces is drawn N
  // times as often, so each inside interval is weighted by length/N. Works for
  // disconnected and concave solids, including closed cavities via odd parity.
  function interior(tris,count){
    const rows=tris.filter(t=>t.n[0]!==0);
    let y0=Infinity,z0=Infinity,y1=-Infinity,z1=-Infinity;
    for(const t of rows){
      t.mass=Math.abs(t.n[0]);
      const {a,b,c}=t;
      t.y0=Math.min(a[1],b[1],c[1]); t.y1=Math.max(a[1],b[1],c[1]);
      t.z0=Math.min(a[2],b[2],c[2]); t.z1=Math.max(a[2],b[2],c[2]);
      y0=Math.min(y0,t.y0); y1=Math.max(y1,t.y1);
      z0=Math.min(z0,t.z0); z1=Math.max(z1,t.z1);
    }
    check(y1>y0&&z1>z0,'zero solid extent');
    const side=Math.max(1,Math.min(256,Math.ceil(Math.sqrt(rows.length/8))));
    const iy=y=>Math.floor(clamp((y-y0)/(y1-y0))*(side-1));
    const iz=z=>Math.floor(clamp((z-z0)/(z1-z0))*(side-1));
    const bins=Array.from({length:side*side},()=>[]),wide=[];
    for(const t of rows){
      const ys=iy(t.y0),ye=iy(t.y1),zs=iz(t.z0),ze=iz(t.z1);
      if((ye-ys+1)*(ze-zs+1)>128){wide.push(t);continue;}
      for(let y=ys;y<=ye;y++)for(let z=zs;z<=ze;z++)bins[y*side+z].push(t);
    }
    const spans=[];
    weighted(rows,Math.max(1024,Math.min(count,262144)),(face,_,i)=>{
      const u=Math.sqrt(fract((i+.5)*.7548776662466927)),v=fract((i+.5)*.5698402909980532);
      const y=face.a[1]+u*(face.ab[1]*(1-v)+face.ac[1]*v);
      const z=face.a[2]+u*(face.ab[2]*(1-v)+face.ac[2]*v);
      const hits=[];
      for(const list of [bins[iy(y)*side+iz(z)],wide])for(const {a,ab,ac,n} of list){
        const dy=y-a[1],dz=z-a[2];
        const s=(dy*ac[2]-dz*ac[1])/n[0],t=(dz*ab[1]-dy*ab[2])/n[0];
        if(s>=0&&t>=0&&s+t<=1)hits.push(a[0]+s*ab[0]+t*ac[0]);
      }
      if(hits.length%2)return; // discard numerically ambiguous edge ties
      hits.sort((a,b)=>a-b);
      for(let k=1;k<hits.length;k+=2){
        const size=hits[k]-hits[k-1];
        if(size>0)spans.push({a:[hits[k-1],y,z],ab:[size,0,0],mass:size/hits.length});
      }
    });
    // Break periodic coupling between repeated interval lengths and midpoint
    // allocation, e.g. nested cuboids with alternating lengths.
    let seed=173;
    for(let i=spans.length-1;i>0;i--){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const j=Math.floor((i+1)*seed/4294967296);
      [spans[i],spans[j]]=[spans[j],spans[i]];
    }
    return spans;
  }
  // Surface and edge samples are stratified by area or length. Outline selects
  // view-dependent silhouette and boundary edges before projection, not a depth test.
  function sample({pos,idx:faces,positions:p=pos,indices:idx=faces},count,mode='surface',{eye,view=[0,0,1]}={}){
    const n=packed(p);
    check(Number.isSafeInteger(count)&&count>0&&count<=16777216,'bad sample count');
    check(['surface','volume','wire','outline'].includes(mode),'unknown sampling mode');
    check(idx?.length>0&&idx.length%3===0,'triangle indices required');
    if(mode==='outline')check(eye?vector(eye):vector(view)&&length(view)>0,'invalid sight line');
    const tris=[],edges=new Map(),weld=new Map();
    const key=(x,i)=>{
      const s=x.join(',');
      if(!weld.has(s))weld.set(s,i);
      return weld.get(s);
    };
    for(let j=0;j<idx.length;j+=3){
      const ids=[idx[j],idx[j+1],idx[j+2]];
      check(ids.every(i=>Number.isInteger(i)&&i>=0&&i<n),'triangle index out of range');
      const vs=ids.map(i=>at(p,i)),[a,b,c]=vs;
      const ab=sub(b,a),ac=sub(c,a),normal=cross(ab,ac),mass=length(normal);
      if(!mass)continue;
      if(mode==='surface'||mode==='volume')tris.push({a,b,c,ab,ac,n:normal,mass});
      if(mode==='surface')continue;
      const face=mode==='outline'?dot(normal,eye?sub(eye,a):view):0;
      const keys=vs.map((v,i)=>key(v,ids[i]));
      for(let k=0;k<3;k++){
        const next=(k+1)%3,x=keys[k],y=keys[next];
        const id=x<y?x+':'+y:y+':'+x;
        let e=edges.get(id);
        if(!e){
          const line=sub(vs[next],vs[k]);
          edges.set(id,e={a:vs[k],ab:line,mass:length(line),count:0,front:false,back:false});
        }
        e.count++; e.front||=face>0; e.back||=face<=0;
      }
    }
    let items=tris;
    if(mode==='volume'){
      for(const e of edges.values())check(e.count===2,'volume needs a watertight 2-manifold');
      items=interior(tris,count);
    }else if(mode!=='surface'){
      items=Array.from(edges.values()).filter(e=>mode==='wire'||e.count===1||(e.front&&e.back));
    }
    const out=new Float32Array(count*3);
    weighted(items,count,({a,ab,ac},q,i)=>{
      // The within-interval variate must not equal q for volume. For a box
      // every column has equal weight so q would be 0.5 for every point.
      const r=ac?Math.sqrt(fract((i+.5)*.7548776662466927)):mode==='volume'?fract((i+.5)*.6180339887498949):q;
      const t=ac?r*fract((i+.5)*.5698402909980532):0;
      for(let k=0;k<3;k++)out[3*i+k]=a[k]+(r-t)*ab[k]+(ac?t*ac[k]:0);
    });
    return out;
  }

  // Three stable 10-bit counting passes over Morton codes. Memory O(n), no
  // nearest-neighbour matrix. Returned IDs refer to unpermuted input records.
  function mortonOrder(p){
    const n=p.length/3,lo=at(p,0),hi=lo.slice();
    for(let i=0;i<p.length;i+=3)for(let k=0;k<3;k++){
      lo[k]=Math.min(lo[k],p[i+k]);hi[k]=Math.max(hi[k],p[i+k]);
    }
    const scale=lo.map((x,i)=>hi[i]>x?1023/(hi[i]-x):0);
    function spread(v){
      v=(v|(v<<16))&0x030000ff;
      v=(v|(v<<8))&0x0300f00f;
      v=(v|(v<<4))&0x030c30c3;
      return (v|(v<<2))&0x09249249;
    }
    const keys=new Uint32Array(n),counts=new Uint32Array(1024);
    let ids=new Uint32Array(n),next=new Uint32Array(n);
    for(let i=0;i<n;i++){
      ids[i]=i;
      keys[i]=spread((p[3*i]-lo[0])*scale[0]+.5)|
        spread((p[3*i+1]-lo[1])*scale[1]+.5)<<1|
        spread((p[3*i+2]-lo[2])*scale[2]+.5)<<2;
    }
    for(let bit=0;bit<30;bit+=10){
      counts.fill(0);
      for(let j=0;j<n;j++)counts[(keys[j]>>>bit)&1023]++;
      for(let k=0,base=0;k<1024;k++){
        const c=counts[k];counts[k]=base;base+=c;
      }
      for(let j=0;j<n;j++){
        const id=ids[j];
        next[counts[(keys[id]>>>bit)&1023]++]=id;
      }
      [ids,next]=[next,ids];
    }
    return ids;
  }
  function match(a,b){
    const na=packed(a),nb=packed(b),n=Math.max(na,nb);
    const left=mortonOrder(a),right=mortonOrder(b);
    const source=new Uint32Array(n),target=new Uint32Array(n);
    const multiplicityA=new Uint32Array(na),multiplicityB=new Uint32Array(nb);
    for(let i=0;i<n;i++){
      const x=left[Math.floor((i+.5)*na/n)],y=right[Math.floor((i+.5)*nb/n)];
      const j=na>=nb?x:y;
      source[j]=x;target[j]=y;
      multiplicityA[x]++; multiplicityB[y]++;
    }
    return {source,target,multiplicityA,multiplicityB};
  }
  // Use once at authoring time. Keep index pairs for reverse playback, lineage
  // and partial assemblies. Reuse output arrays or upload the endpoints to GPU.
  function morph(a,b,{pairs=match(a,b),mask,delay,bend,rgbaA,rgbaB}={}){
    const na=packed(a),nb=packed(b);
    const {source,target,multiplicityA,multiplicityB}=pairs,n=source.length;
    check(n===Math.max(na,nb)&&n===target.length&&multiplicityA.length===na&&multiplicityB.length===nb,'pair dimensions');
    check(source.every(i=>i<na&&multiplicityA[i]>0)&&target.every(i=>i<nb&&multiplicityB[i]>0),'invalid correspondence');
    const data=(p,size)=>p?.length===size&&p.every(finite);
    if(mask)check(data(mask,n),'mask per slot');
    if(delay)check(data(delay,n)&&delay.every(v=>v>=0&&v<1),'delay must be in [0,1)');
    if(bend)check(data(bend,n*3),'bend xyz per slot');
    if(rgbaA||rgbaB)check(data(rgbaA,na*4)&&data(rgbaB,nb*4),'rgba per original endpoint');
    const positions=new Float32Array(3*n),weights=new Float32Array(n);
    const colors=rgbaA?new Float32Array(4*n):null;
    const frame={positions,weights,colors,pairs};
    function evaluate(u){
      check(finite(u),'invalid time');
      for(let i=0;i<n;i++){
        const x=source[i],y=target[i],d=delay?.[i]??0;
        const t=smooth(clamp((u-d)/(1-d)))*clamp(mask?.[i]??1);
        const back=1-t,curve=4*t*back;
        weights[i]=back/multiplicityA[x]+t/multiplicityB[y];
        for(let k=0;k<3;k++)positions[3*i+k]=back*a[3*x+k]+t*b[3*y+k]+(bend?curve*bend[3*i+k]:0);
        if(colors)for(let k=0;k<4;k++)colors[4*i+k]=back*rgbaA[4*x+k]+t*rgbaB[4*y+k];
      }
      return frame;
    }
    // Each position storage row is xyz plus the endpoint multiplicity weight.
    // Optional timing, bend and RGBA stores support per-piece schedules in kernels.
    function upload(compute,{from,to,timing,offset,fromColor,toColor}){
      const names=[from,to,timing,offset,fromColor,toColor].filter(Boolean);
      check(from&&to&&new Set(names).size===names.length,'distinct storage names required');
      if(fromColor||toColor)check(rgbaA&&rgbaB,'no RGBA endpoints');
      const slot=new Float32Array(4*n);
      function endpoint(name,points,ids,mult){
        for(let i=0;i<n;i++){
          const j=ids[i];
          for(let k=0;k<3;k++)slot[4*i+k]=points[3*j+k];
          slot[4*i+3]=1/mult[j];
        }
        compute.write(name,slot);
      }
      endpoint(from,a,source,multiplicityA);
      endpoint(to,b,target,multiplicityB);
      if(timing){
        slot.fill(0);
        for(let i=0;i<n;i++){
          slot[4*i]=delay?.[i]??0;
          slot[4*i+1]=clamp(mask?.[i]??1);
        }
        compute.write(timing,slot);
      }
      if(offset){
        slot.fill(0);
        if(bend)for(let i=0;i<n;i++)for(let k=0;k<3;k++)slot[4*i+k]=bend[3*i+k];
        compute.write(offset,slot);
      }
      for(const [name,ids,rgba] of [[fromColor,source,rgbaA],[toColor,target,rgbaB]])if(name){
        for(let i=0;i<n;i++)for(let k=0;k<4;k++)slot[4*i+k]=rgba[4*ids[i]+k];
        compute.write(name,slot);
      }
      return n;
    }
    return {pairs,evaluate,upload};
  }
  // 64-bit host coordinates are rebased before conversion to f32. Keep the
  // authoritative points in Float64Array rather than adding small motions to the GPU copy.
  class World {
    constructor(chunk=1024){
      check(finite(chunk)&&chunk>0,'invalid rebase chunk');
      this.chunk=chunk;
      this.origin=[0,0,0];
    }
    shift(eye){
      check(vector(eye),'finite eye required');
      const prev=this.origin,c=this.chunk;
      this.origin=Array.from(eye,v=>Math.round(v/c)*c);
      return sub(prev,this.origin);
    }
    local(point){return sub(point,this.origin)}
    global(point){return add(point,this.origin)}
    pack(p,out=new Float32Array(p.length)){
      packed(p);check(out.length===p.length,'packed buffer size');
      for(let i=0;i<p.length;i++)out[i]=p[i]-this.origin[i%3];
      return out;
    }
  }
  function camera({eye,look,up=[0,1,0],fov,aspect,near=0,range}){
    check(vector(eye)&&vector(look)&&vector(up)&&finite(fov)&&fov>0&&fov<Math.PI&&finite(aspect)&&aspect>0&&near>=0&&finite(range)&&range>near,'invalid camera');
    const forward=norm(sub(look,eye)),right=norm(cross(forward,up)),vertical=cross(right,forward);
    const tangent=Math.tan(fov*.5),tx=tangent*aspect;
    const normals=[norm(add(mul(forward,tx),right)),norm(sub(mul(forward,tx),right)),
      norm(add(mul(forward,tangent),vertical)),norm(sub(mul(forward,tangent),vertical))];
    const radius=range*Math.hypot(1,tangent,tx);
    function visible(p,r){
      const d=sub(p,eye),z=dot(d,forward);
      if(z<near-r||z>range+r)return false;
      for(const n of normals)if(dot(d,n)<-r)return false;
      return true;
    }
    return {eye,radius,visible,pixels:(p,r,h)=>h*r/(Math.max(1e-12,dot(sub(p,eye),forward))*tangent)};
  }

  // Multiscale loose grid. A sphere lives in one center cell at the smallest
  // supported level where its diameter fits, so updates never duplicate IDs.
  class Index{
    constructor(step=1){
      check(finite(step)&&step>0,'invalid cell size');
      this.step=step;
      this.levels=new Map();
      this.items=new Map();
    }
    delete(id){
      const e=this.items.get(id);
      if(!e)return false;
      this.items.delete(id);
      const layer=this.levels.get(e.cell),bin=layer.get(e.key);
      bin.delete(e);
      if(!bin.size)layer.delete(e.key);
      if(!layer.size)this.levels.delete(e.cell);
      return true;
    }
    set(id,center,radius=0,data){
      check(vector(center)&&finite(radius)&&radius>=0,'invalid bound');
      const cell=this.step*2**Math.max(0,Math.ceil(Math.log2(2*radius/this.step)));
      const [x,y,z]=Array.from(center,v=>Math.floor(v/cell));
      check(finite(cell)&&[x,y,z].every(Number.isSafeInteger),'index coordinate overflow');
      const key=x+','+y+','+z;
      let item=this.items.get(id);
      if(item&&item.key===key&&item.cell===cell){
        item.center=Array.from(center);item.radius=radius;item.data=data;
        return item;
      }
      if(item)this.delete(id);
      if(!this.levels.has(cell))this.levels.set(cell,new Map());
      const layer=this.levels.get(cell);
      if(!layer.has(key)){
        const bin=new Set();
        bin.center=[(x+.5)*cell,(y+.5)*cell,(z+.5)*cell];
        bin.radius=(1+Math.sqrt(3))*.5*cell;
        layer.set(key,bin);
      }
      item={id,center:Array.from(center),radius,cell,key,data};
      layer.get(key).add(item);
      this.items.set(id,item);
      return item;
    }
    query(center,radius,accept,coarse){
      check(vector(center)&&finite(radius)&&radius>=0,'invalid query');
      const hits=[];
      const visit=bin=>{
        if(!bin||coarse&&!coarse(bin.center,bin.radius))return;
        for(const e of bin){
          const x=e.center[0]-center[0],y=e.center[1]-center[1],z=e.center[2]-center[2];
          if(x*x+y*y+z*z<=(radius+e.radius)**2&&(!accept||accept(e.center,e.radius,e)))hits.push(e);
        }
      };
      for(const [cell,layer] of this.levels){
        const lo=Array.from(center,v=>Math.floor((v-radius)/cell-.5));
        const hi=Array.from(center,v=>Math.floor((v+radius)/cell+.5));
        const cells=(hi[0]-lo[0]+1)*(hi[1]-lo[1]+1)*(hi[2]-lo[2]+1);
        // Very large queries should never walk empty space or overflow integer cells.
        if(cells>layer.size*2||!lo.every(Number.isSafeInteger)||!hi.every(Number.isSafeInteger)){
          for(const bin of layer.values())visit(bin);
        }else{
          for(let x=lo[0];x<=hi[0];x++)for(let y=lo[1];y<=hi[1];y++)for(let z=lo[2];z<=hi[2];z++)visit(layer.get(x+','+y+','+z));
        }
      }
      return hits;
    }
    visible(view){
      const f=camera(view);
      return this.query(f.eye,f.radius,f.visible,f.visible);
    }
    // Find an unobstructed boom near the requested shot. Reject a candidate if the
    // camera would pass through an obstacle while moving there. Explicitly report
    // an unresolved view rather than teleporting through a wall.
    avoid(eye,goal,target,{radius=.1,up=[0,1,0],accept}={}){
      check(vector(eye)&&vector(goal)&&vector(target)&&vector(up)&&finite(radius)&&radius>=0,'invalid camera sweep');
      const v=sub(goal,target),r=length(v);
      const dir=norm(v);
      const right=norm(Math.abs(dot(dir,norm(up)))<.9999?cross(dir,up):cross(dir,Math.abs(dir[0])<.8?[1,0,0]:[0,0,1]));
      const vertical=cross(right,dir);
      let best=null,score=Infinity;
      function consider(idx,axis){
        const to=add(target,mul(axis,r));
        const blocked=idx.cast(target,to,radius,accept);
        if(blocked&&blocked.distance<=radius)return;
        const position=blocked?add(target,mul(axis,blocked.distance*(1-1e-5))):to;
        const cost=length(sub(position,goal));
        if(cost>=score||idx.cast(eye,position,radius,accept))return;
        score=cost;best=position;
      }
      consider(this,dir);
      for(const angle of [.125,.25,.5,1,1.5]){
        if(score<=r*Math.sin(angle))break;
        for(let j=0;j<8;j++){
          const phase=j*Math.PI/4;
          const radial=add(mul(right,Math.cos(phase)),mul(vertical,Math.sin(phase)));
          consider(this,add(mul(dir,Math.cos(angle)),mul(radial,Math.sin(angle))));
        }
      }
      return {eye:best??Array.from(eye),resolved:best!==null};
    }
    // Exact narrow phase for swept spherical cameras or ray probes against spherical bounds.
    cast(from,to,clearance=0,accept){
      check(vector(from)&&vector(to)&&finite(clearance)&&clearance>=0,'invalid sweep');
      const move=sub(to,from),len=length(move),d=len?mul(move,1/len):[0,0,0];
      let first=null;
      for(const e of this.query(add(from,mul(move,.5)),len*.5+clearance)){
        if(accept&&!accept(e))continue;
        const rel=sub(e.center,from),r=e.radius+clearance;
        const along=dot(rel,d),side=sub(rel,mul(d,along)),disc=r*r-dot(side,side);
        if(disc<0)continue;
        const half=Math.sqrt(disc),dist=Math.max(0,along-half);
        if(along+half<0||dist>len||(first&&first.distance<=dist))continue;
        first={item:e,distance:dist,point:add(from,mul(d,dist))};
      }
      return first;
    }
  }
  // Levels are specified coarse to fine. The thresholds use projected diameter
  // in pixels. Account for pending I/O and both copies during a crossfade.
  const counters=['cpu','gpu','particles','lights'];
  class Tiles{
    constructor({load,drop=()=>{},step=128,fade=.25,lead=.4,parallel=6,...limits}={}){
      check(typeof load==='function'&&typeof drop==='function','need load and drop functions');
      check(finite(fade)&&fade>=0&&finite(lead)&&lead>=0&&Number.isInteger(parallel)&&parallel>0,'invalid streaming options');
      this.limits={};this.used={};
      for(const c of counters){
        const l=limits[c]??Infinity;
        check(l===Infinity||Number.isSafeInteger(l)&&l>=0,'invalid budget');
        this.limits[c]=l;this.used[c]=0;
      }
      this.load=load;this.drop=drop;this.fade=fade;this.lead=lead;this.parallel=parallel;
      this.index=new Index(step);this.pending=new Set();this.active=new Map();this.errors=[];
    }
    add({id,center,radius,levels}){
      check(!this.index.items.has(id)&&levels?.length>0&&finite(radius)&&radius>0,'invalid or duplicate tile');
      let prev=-1;
      const lod=levels.map((l,i)=>{
        const pixels=l.pixels??0;
        check(finite(pixels)&&pixels>prev&&(i!==0||pixels===0),'start levels at zero, then increase pixels');
        prev=pixels;
        const entry={...l,pixels};
        for(const c of counters){
          entry[c]??=0;
          check(Number.isSafeInteger(entry[c])&&entry[c]>=0,'invalid level budget');
        }
        return Object.freeze(entry);
      });
      this.index.set(id,center,radius,lod);
      return this;
    }
    remove(id){
      for(const slot of this.active.values())if(slot.item.id===id)this.retire(slot);
      return this.index.delete(id);
    }
    clear(){
      for(const slot of this.active.values())this.retire(slot);
    }
    async settle(){await Promise.all(this.pending)}
    retire(s){
      this.active.delete(s.level);
      if(!s.ready){s.abort.abort();return;}
      try{this.drop(s.asset,s.item.id,s.level)}
      finally{for(const c of counters)this.used[c]-=s.level[c]}
    }
    reserve(item,level){
      const s={item,level,abort:new AbortController(),ready:false,alpha:0};
      this.active.set(level,s);
      for(const c of counters)this.used[c]+=level[c];
      const task=Promise.resolve().then(()=>{
        if(!s.abort.signal.aborted)return this.load(item.id,level,s.abort.signal);
      }).then(asset=>{
        if(s.abort.signal.aborted){
          for(const c of counters)this.used[c]-=level[c];
          if(asset!==undefined)this.drop(asset,item.id,level);
        }else{
          s.asset=asset;s.ready=true;
        }
      },error=>{
        for(const c of counters)this.used[c]-=level[c];
        if(this.active.get(level)===s)this.active.delete(level);
        if(!s.abort.signal.aborted)this.errors.push({id:item.id,error});
      }).finally(()=>this.pending.delete(task));
      this.pending.add(task);
    }
    update(view,{dt=0,velocity=[0,0,0],future}={}){
      check(finite(dt)&&dt>=0&&vector(velocity)&&finite(view.height)&&view.height>0,'invalid time or frame');
      const shift=mul(velocity,this.lead);
      const predicted=future??{...view,eye:add(view.eye,shift),look:add(view.look,shift)};
      const candidates=new Map();
      for(const v of [view,predicted]){
        const f=camera(v);
        for(const item of this.index.query(f.eye,f.radius,f.visible,f.visible)){
          const pixels=f.pixels(item.center,item.radius,v.height??view.height);
          const prev=candidates.get(item);
          candidates.set(item,{item,pixels:Math.max(pixels,prev?.pixels??0),visible:v===view||!!prev?.visible});
        }
      }
      // Visible before prefetched. Fall back through progressively coarser levels.
      const order=[...candidates.values()].sort((a,b)=>Number(b.visible)-Number(a.visible)||b.pixels-a.pixels);
      const left={...this.limits},plan=new Map(),skipped=[];
      for(const {item,pixels,visible} of order){
        const level=item.data.findLast(l=>pixels>=l.pixels&&counters.every(c=>l[c]<=left[c]));
        if(!level){if(visible)skipped.push(item.id);continue;}
        for(const c of counters)left[c]-=level[c];
        plan.set(item,{level,visible});
      }
      // Old LOD remains visible while its replacement loads, provided both fit.
      // Preserve the weights when a transition reverses halfway.
      for(const s of this.active.values()){
        const p=plan.get(s.item);
        if(p?.level===s.level)continue;
        if(!p?.visible||!s.ready||!s.alpha||!counters.every(c=>s.level[c]<=left[c]))this.retire(s);
        else for(const c of counters)left[c]-=s.level[c];
      }
      for(const [item,{level}] of plan){
        if(this.active.has(level)||this.pending.size>=this.parallel)continue;
        if(counters.every(c=>level[c]+this.used[c]<=this.limits[c]))this.reserve(item,level);
      }
      const ready=new Map();
      for(const s of this.active.values()){
        if(!s.ready||!plan.get(s.item)?.visible){s.alpha=0;continue;}
        if(!ready.has(s.item))ready.set(s.item,[]);
        ready.get(s.item).push(s);
      }
      const draw=[];
      for(const [item,list] of ready){
        const desired=this.active.get(plan.get(item).level);
        const sum=list.reduce((t,s)=>t+s.alpha,0);
        const gain=!sum||!this.fade?1:Math.min(1,dt/this.fade);
        const take=desired?.ready?Math.min(1,desired.alpha+gain):0;
        const prev=sum-(desired?.alpha??0);
        for(const s of list){
          if(s===desired)s.alpha=prev<=1e-10?1:take;
          else if(prev>0)s.alpha*=(1-take)/prev;
          if(s.alpha>1e-9)draw.push({id:item.id,level:s.level,asset:s.asset,weight:s.alpha});
          else if(s!==desired)this.retire(s);
        }
      }
      const errors=this.errors;this.errors=[];
      return {draw,used:{...this.used},skipped,pending:this.pending.size,errors};
    }
  }
  return Object.freeze({sample,match,morph,World,Index,Tiles});
}
