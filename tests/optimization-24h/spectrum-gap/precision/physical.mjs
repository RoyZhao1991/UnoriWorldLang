// Independent binary64 pinhole, ray/triangle, perspective interpolation
// and analytic studio illumination. No program, shader or runtime imports.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const base=process.env.WL_COMPARISON_EVIDENCE;
const evidence=path=>JSON.parse(readFileSync(base+path+'.json'));
const {min,max,cos,sin,pow,floor,sqrt,abs}=Math;
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
const subtract=(a,b)=>a.map((x,i)=>x-b[i]);
const add=(...v)=>v.reduce((a,b)=>a.map((x,i)=>x+b[i]));
const scale=(a,v)=>a.map((x,i)=>x*(typeof v==='number'?v:v[i]));
const normalize=a=>scale(a,1/sqrt(max(1e-37,dot(a,a))));
const smooth=(a,b,x)=>{const f=max(0,min(1,(x-a)/(b-a)));return f*f*(3-2*f);};
const mix=(a,b,w)=>add(scale(a,1-w),scale(b,w));
const quant=(x,m)=>{
  if(x<0||!Number.isFinite(x))throw Error('non-finite unorm');
  const step=2**(max(-14,floor(Math.log2(x)))-m),q=x/step,f=floor(q);
  return {step,lo:f*step,hi:(f+1)*step,nearest:(q-f<.5||(q-f===.5&&f%2===0)?f:f+1)*step,boundary:(f+.5)*step};
};
function radiance(v,id,control){
 const [t,,,power]=control,n=normalize(v.normal),eye=normalize(subtract([0,0,7],v.world));
 const delta=subtract([4.5*sin(.69*t),3.2,2.1+1.3*cos(t)],v.world);
 const light=normalize(delta),intensity=17*power/(.6+dot(delta,delta));
 const u=smooth(-.35,.6,sin(.13*id+v.world[1]-3*t));
 const pigment=mix([.03,.55,.81],[.96,.26,.049],u);
 const incident=scale(pigment,.1+.58*intensity*max(0,dot(n,light)));
 const r=subtract(scale(n,2*dot(n,eye)),eye);
 const base=mix([.018,.025,.046],[.21,.32,.37],smooth(-.6,.55,r[1]));
 const cool=scale([4.2,5.8,7.4],smooth(.92,.995,cos(7.8*r[0]-2.9*r[2]))*smooth(.17,.56,r[1]));
 const warm=scale([3.4,1.3,.32],smooth(.86,.99,cos(13*r[1]+1.1*r[0]))*smooth(-.12,.62,r[2]));
 const fresnel=pow(1-min(1,max(0,dot(n,eye))),5);
 const specular=scale([5.8,5.2,4.1],pow(max(0,dot(r,light)),48+132*u)*intensity);
 const shine=scale(add(base,cool,warm),mix(scale(pigment,.74),[1,1,1],fresnel));
 const emission=scale(pigment,.52*pow(.5+.5*cos(v.uv[0]*18.849556+2.5*t+.31*id),29));
 return {rgb:add(incident,specular,shine,emission),incident,specular,shine,emission};
}
function hit(w,x,y,samples,control){
 const [t,yaw,swing]=control,h=w*9/16;
 const rotate=([a,b,c])=>[a*cos(yaw)+c*sin(yaw),b,c*cos(yaw)-a*sin(yaw)];
 const entries=Array(samples.length).fill(null);
 for(let id=0;id<72;id++){
   const b=.149*(id-35.5),points=[];
   for(let i=0;i<=64;i++)for(let j=0;j<=16;j++){
     const v=5.4*i/64-2.7,f=2.7*j/16-1.35;
     const p=1.9*v+1.15*b-3*t,q=1.7*b-1.1*v+2.4*t;
     const height=swing*(sin(p)+.45*cos(q)),slope=swing*(1.9*cos(p)+.495*sin(q));
     const world=rotate([b+.067*sin(f),v,height+.067*cos(f)]);
     const normal=rotate([sin(f),-cos(f)*slope,cos(f)]),inv=1/(7-world[2]);
     points.push({uv:[i/64,j/16],world,normal,inv,x:w/2+h*world[0]*inv-x,y:h/2-h*world[1]*inv-y});
   }
   for(let i=0;i<64;i++)for(let j=0;j<16;j++){
     const k=17*i+j;
     for(const tri of [[k,k+17,k+18],[k,k+18,k+1]]){
       const [a,b,c]=tri.map(v=>points[v]);
       if(max(a.x,b.x,c.x)<0||min(a.x,b.x,c.x)>1||max(a.y,b.y,c.y)<0||min(a.y,b.y,c.y)>1)continue;
       const bx=b.x-a.x,by=b.y-a.y,cx=c.x-a.x,cy=c.y-a.y,D=bx*cy-by*cx;
       if(!D)continue;
       const bary=([u,v])=>{
         const p=((u-a.x)*cy-(v-a.y)*cx)/D,q=((v-a.y)*bx-(u-a.x)*by)/D;
         return [1-p-q,p,q];
       };
       const project=weights=>weights.map((v,l)=>v*[a,b,c][l].inv);
       for(const [s,p]of samples.entries()){
         const weights=bary(p);
         if(min(...weights)<0)continue;
         const depth=.1*project(weights).reduce((x,y)=>x+y,0);
         if(entries[s]&&depth<=entries[s].depth)continue;
         const center=bary([.5,.5]),alpha=project(center),z=1/alpha.reduce((x,y)=>x+y,0);
         const evaluate=key=>add(...[a,b,c].map((v,l)=>scale(v[key],alpha[l]*z)));
         const vertex={world:evaluate('world'),normal:evaluate('normal'),uv:evaluate('uv')};
         entries[s]={id,tri,depth,z,worst:min(...center),vertex,...radiance(vertex,id,control)};
       }
     }
   }
 }
 return entries;
}
export {hit,quant,evidence};
if(process.argv[1]?.endsWith('physical.mjs'))for(const w of [1920,3840]){
 const {header,runs}=evidence('relief-cold/samples-opaque-'+w);
 const offsets=evidence('mesh-relief/interpolation-'+w).result.traces.center.map(x=>x.slice(6,8));
 const frame=runs.world.frames[0],control=frame.state.uniform;
 const entries=hit(w,header.x,header.y,offsets,control),outputs=[];
 for(const [s,row] of entries.entries()){
   const get=key=>runs[key].frames[0].native[16+s];
   const a=get('world'),b=get('three');assert.deepEqual(b,get('babylon'));
   assert.deepEqual(a.slice(3),b.slice(3));
   if(!row){assert.equal(a[4],0);continue;}
   const zError=row.z-(a[5]+a[6]),depthError=row.depth-a[4];
   const quantized=row.rgb.map((v,k)=>quant(v,k===2?5:6));
   const nearest=quantized.map(v=>v.nearest);
   outputs.push({s,a,b,zError,depthError,...row,quantized});
   console.log(w,s,row.id,row.tri,'zError',zError.toExponential(4),'depthError',depthError.toExponential(4),
     'blue',row.rgb[2].toFixed(8),'half-ulp',quantized[2].boundary,'nearest',nearest,'raw',a[2],b[2]);
 }
 writeFileSync('pinhole-'+w+'.json',JSON.stringify({w,control,offsets,x:header.x,y:header.y,outputs},null,2)+'\n');
}
