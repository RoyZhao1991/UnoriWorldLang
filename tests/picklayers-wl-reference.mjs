// Independent binary64 oracle. Compute intersections with oriented rectangles
// in world space. It does not read WL buffers, invert transforms or intersect
// triangles. Assign the face diagonal only after locating the rectangle.
export const source=new URL('../acceptance/09/mesh-layer.wl',import.meta.url);
export const screen=(x,y)=>[(x-159.5)/90,(89.5-y)/90];
export const defaults={cursor:screen(168,86),glass:1.53,core:1.21,offset:0,shutter:.48,
  through:false,layers:31,cutoff:0,segments:12,depth:4};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=a=>{const l=Math.hypot(...a);return a.map(x=>x/l)};
const neg=a=>a.map(x=>-x);
const fract=a=>a-Math.floor(a);
const alpha=[.1,.07,.24,1,1];
const paint=[[.07,.66,.94],[.94,.79,.32],[0,.26,.35],[1,.23,.04]];
function pigment(id,o){
  if(id<4)return paint[id];
  const u=fract(o[0]*1.25+.13),v=fract(o[1]*1.25+.37);
  if(Math.hypot(u-.5,v-.5)<.26)return [.98,.72,.4];
  return u<.055||v<.055?[.14,.28,.36]:[.009,.026,.064];
}
function geometry(options){
  const faces=[];
  function rectangle(id,first,center,u,v,normal){
    const us=dot(u,u),vs=dot(v,v);
    faces.push({id,first,center,u,v,us,vs,normal});
  }
  function box(id,pos,h,angle){
    const c=Math.cos(angle),s=Math.sin(angle);
    const axes=[[c,0,-s],[0,1,0],[s,0,c]];
    const edge=axes.map((axis,k)=>axis.map(x=>x*h[k]));
    const [x,y,z]=edge;
    for(const [face,axis,sign,a,b] of [
      [0,2,1,x,y],[2,2,-1,neg(x),y],[4,0,-1,z,y],[6,0,1,neg(z),y],
      [8,1,1,x,neg(z)],[10,1,-1,x,z]
    ]){
      const center=pos.map((p,k)=>p+sign*edge[axis][k]);
      rectangle(id,face,center,a,b,axes[axis].map(x=>sign*x));
    }
  }
  function panel(id,pos,w,h,angle){
    const c=Math.cos(angle)/2,s=Math.sin(angle)/2;
    rectangle(id,0,pos,[w*c,w*s,0],[-h*s,h*c,0],[0,0,1]);
  }
  box(0,[0,0,1.5],[1.55,1.10,.72],2*Math.asin(.1));
  box(1,[options.offset,0,1.5],[.80,.74,.32],-2*Math.asin(.04));
  panel(2,[-.35,0,-.2],2.8,2.3,2*Math.asin(.12));
  panel(3,[options.shutter,0,-1.1],.46,3.1,-2*Math.asin(.05));
  panel(4,[0,0,-2],28,17,0);
  return faces;
}
function closest(faces,o,d){
  let hit;
  for(const f of faces){
    const {center:c,normal:n,u,v}=f;
    const speed=dot(n,d);
    if(Math.abs(speed)<1e-10)continue;
    const x=o[0]-c[0],y=o[1]-c[1],z=o[2]-c[2];
    const t=-(n[0]*x+n[1]*y+n[2]*z)/speed;
    if(t<.0001||t>50||t>=(hit?.t??Infinity))continue;
    const a=x+d[0]*t,b=y+d[1]*t,h=z+d[2]*t;
    const du=(a*u[0]+b*u[1]+h*u[2])/f.us,dv=(a*v[0]+b*v[1]+h*v[2])/f.vs;
    if(Math.max(Math.abs(du),Math.abs(dv))>1)continue;
    hit={id:f.id,t,tri:f.first+(du<dv?1:0),normal:speed<0?n:neg(n),front:speed<0};
  }
  return hit;
}

export function scene(changes={}){
  const opt={...defaults,...changes},faces=geometry(opt);
  const ior=id=>id===0?opt.glass:id===1?opt.core:1;
  return (xy=opt.cursor)=>{
    let o=[0,0,5],d=unit([...xy,-1]);
    const path=[],selected=[],stack=[],rgb=[0,0,0];
    let t=0,reflection=0,status=1,weight=1;
    for(let j=0;j<opt.segments;j++){
      const h=closest(faces,o,d);
      if(!h){status=stack.length===0?0:2;break;}
      const {id,tri,normal:n,front}=h;
      t+=h.t;
      o=o.map((x,k)=>x+h.t*d[k]);
      const a=alpha[id],ink=pigment(id,o);
      if(a>=opt.cutoff&&(opt.layers&(1<<id))&&!selected.includes(id))selected.push(id);
      for(let k=0;k<3;k++)rgb[k]+=weight*a*ink[k];
      weight*=1-a;
      let action=0;
      if(id<2){
        if(!front&&stack.at(-1)!==id){status=2;action=3;}
        else{
          // Snell's law from incident and transmitted tangential lengths.
          const ratio=ior(stack.at(-1))/ior(front?id:stack.at(-2));
          const tangent=d.map((x,k)=>x-dot(n,d)*n[k]);
          const sine=ratio*Math.hypot(...tangent);
          if(sine>1){
            d=unit(tangent.map((x,k)=>2*x-d[k]));
            reflection++;action=2;
          }else if(front&&stack.length>=opt.depth){status=3;action=3;}
          else{
            d=unit(tangent.map((x,k)=>ratio*x-Math.sqrt(1-sine*sine)*n[k]));
            if(front)stack.push(id);else stack.pop();
            action=front?1:-1;
          }
        }
      }
      path.push([id,t,tri,action]);
      if(status>=2)break;
      if(id===4||(!opt.through&&a===1)){status=0;break;}
    }
    const bg=[.02,.033,.06];
    return {ids:[...selected,-1,-1,-1,-1].slice(0,4),
      color:[...rgb.map((v,k)=>v+weight*bg[k]),status],
      counts:[path.length,selected.length,reflection,stack.length],path};
  };
}
export const srgb=x=>Math.round(255*(x<=.0031308?12.92*x:1.055*x**(1/2.4)-.055));
