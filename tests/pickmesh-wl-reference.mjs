// Independent reference. Parse the original position-only OBJ, transform every
// vertex into world space in binary64 and intersect planes followed by edge
// half-spaces. No renderer mesh data, inverse rays or broad-phase pruning.
import {readFileSync} from 'node:fs';
export const source=new URL('../acceptance/09/mesh-pick.wl',import.meta.url);
export const asset=new URL('../examples/orrery/finial.obj',import.meta.url);
export const probes=[
  [[.037,.117,80],[0,0,-7]],
  [[.037,.117,-80],[0,0,3]],
  [[.037,.117,80],[0,0,-2],[81,85]],
  [[.037,.117,80],[0,0,-2],[0,70]],
  [[.300,.117,80],[0,0,-1]],
  [[1.801,.127,80],[0,0,-1]],
  [[3.48,.15,80],[0,0,-1]],
  [[5.315,-.01,80],[0,0,-1]],
  [[-5.21,.10,3],[6.984,.027,-3]],
  [[.01,.121,.005],[.55,.01,.28]],
  [[-15.9,-7.9,16],[-.32,.056,-1.4]],
  [[-55.969,-63.9,45],[0,0,-1]],
  [[54.30,62.04,45],[0,0,-1]],
  [[-71,.1,50],[-.02,0,-1]],
  [[.037,.117,80],[0,0,0]]
];
export function mesh(){
  const xyz=[],tri=[];
  for(const row of readFileSync(asset,'utf8').trim().split('\n')){
    const [k,...args]=row.trim().split(/\s+/);
    if(k==='v')xyz.push(...args.map(Number));
    if(k==='f'){
      const v=args.map(a=>3*(Number(a)-1));
      for(let j=2;j<v.length;j++)tri.push(v[0],v[j-1],v[j]);
    }
  }
  return {xyz,tri};
}
export function reference(){
  const {xyz,tri}=mesh(),p=new Float64Array(xyz.length);
  const rays=probes.map(([o,d,[near,far]=[.001,256]])=>{
    const n=Math.hypot(...d);
    return {o,d:d.map(v=>v/(n||1)),near,far,hit:[-1,0,0,0]};
  });
  for(let i=0;i<8192;i++){
    const x=(i%64-32)*1.75,y=(((i%4096)>>6)-32)*2-.74,z=i<4096?0:-3;
    const sx=.75+.125*((i>>2)%3),sy=.5+.0625*(i%3),sz=.85+.03125*(i%5);
    const angle=i%4===1?2*Math.atan2(.6,.8):i%4===2?2*Math.atan2(.28,.96):i%4===3?-2*Math.atan2(.28,.96):0;
    const s=Math.sin(angle),c=Math.cos(angle);
    for(let j=0;j<xyz.length;j+=3){
      const a=xyz[j]*sx,b=xyz[j+1]*sy,h=xyz[j+2]*sz;
      if(i%4===1){p[j]=x+c*a+s*h;p[j+1]=y+b;p[j+2]=z-s*a+c*h;}
      else{p[j]=x+a;p[j+1]=y+c*b-s*h;p[j+2]=z+s*b+c*h;}
    }
    for(let f=0;f<tri.length;f+=3){
      const ia=tri[f],ib=tri[f+1],ic=tri[f+2];
      const ax=p[ia],ay=p[ia+1],az=p[ia+2];
      const ux=p[ib]-ax,uy=p[ib+1]-ay,uz=p[ib+2]-az;
      const vx=p[ic]-ax,vy=p[ic+1]-ay,vz=p[ic+2]-az;
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
      const nn=nx*nx+ny*ny+nz*nz;
      for(let k=0;k<rays.length;k++){
        const r=rays[k],d=r.d,o=r.o;
        const den=nx*d[0]+ny*d[1]+nz*d[2];
        if(Math.abs(den)<1e-13)continue;
        const t=(nx*(ax-o[0])+ny*(ay-o[1])+nz*(az-o[2]))/den;
        if(t<r.near||t>r.far||(r.hit[0]>=0&&t>=r.hit[1]))continue;
        const qx=o[0]+t*d[0]-ax,qy=o[1]+t*d[1]-ay,qz=o[2]+t*d[2]-az;
        const a=nx*(uy*qz-uz*qy)+ny*(uz*qx-ux*qz)+nz*(ux*qy-uy*qx);
        if(a<0||a>nn)continue;
        const b=nx*(qy*vz-qz*vy)+ny*(qz*vx-qx*vz)+nz*(qx*vy-qy*vx);
        if(b<0||b+a>nn)continue;
        r.hit=[i,t,f/3,den<0?1:-1];
      }
    }
  }
  return rays.map(r=>r.hit);
}
