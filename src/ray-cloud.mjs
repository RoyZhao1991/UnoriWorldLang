// Secondary views use the same point footprint as the primary renderer.
// The reflected camera basis is carried through straight sheets and folds.
import {readFileSync} from 'node:fs';
import {cloudTree} from '../runtime/ray-cloud.js';
const primary=readFileSync(new URL('../runtime/cloud.js',import.meta.url),'utf8');
const coverage=primary.slice(primary.indexOf('fn coverage('),primary.indexOf('fn rotateY('))
  .replace('fn coverage(','fn cloudCoverage(').replace('F[7].y','cloudTree[1].y');
const random=primary.slice(primary.indexOf('fn scramble('),primary.indexOf('fn random('))
  .replace('fn scramble(','fn cloudHash(');

export function cloudRays(cloud,cinema){
  const {count,leaf,faces,start,stride,segments}=cloudTree(cloud);
  // Trails use head depth across the entire projected strip. Its visible
  // tail can be on either side of the ray interval, even behind its origin.
  // Test the unbounded line against the tree and clip individual heads.
  const enter=segments?'-3.4e38':'after',leave=segments?'3.4e38':'stop';
  const inside=cinema.rayCloudGaps?`let t0=max(after,max(near.x,max(near.y,near.z)));
    let t1=min(stop,min(far.x,min(far.y,far.z)));
    var hit=lower.w>=0.&&!any(parallel&((lo>pad)|(hi< -pad)))&&t0<=t1;
    if(hit&&upper.w>r){
      // The clipped ray is convex. It misses every padded point if
      // both ends stay strictly within the shrunken empty cube.
      let offset=p-.5*(lower.xyz+upper.xyz);
      let extent=max(abs(offset+t0*d),abs(offset+t1*d));
      let margin=pad+.000008*(vec3f(1.)+abs(offset)+max(abs(lo),abs(hi)));
      if(all(extent+margin<vec3f(upper.w))){hit=false;}
    }
    if(hit){`:`if(lower.w>=0.&&!any(parallel&((lo>pad)|(hi< -pad)))&&
       max(${enter},max(near.x,max(near.y,near.z)))<=min(${leave},min(far.x,min(far.y,far.z)))){`;
  const lod=cloud.lodFar>(cloud.lodNear??0);
  const additive=cloud.additive!==false;
  const oit=!additive&&cinema.oit;
  const absorb=cinema.rayMedia;
  const compose=alpha=>`
      let opacity=saturate(${alpha});
      let color=tint.rgb${absorb?'*exp(-loss*max(0.,t-travelled))':''};${oit?`
      let weight=opacity*(.05+opacity*opacity)/(1.+.03*depthZ*depthZ);
      light+=min(color,vec3f(512.))*weight;
      weights+=weight;
      retain*=max(.000001,1.-opacity);`:additive?`
      light+=color*opacity;`:`
      light=mix(light,color,opacity);
      retain*=1.-opacity;`}
      found=found||opacity>0.;`;
  return `
@group(0) @binding(24) var<storage,read> cloudTree:array<vec4f>;
struct CloudLens {x:vec3f,y:vec3f,z:vec3f,depth:f32,pixel:f32}
var<private> cloudFirst:CloudLens;
fn cloudFold(a:CloudLens,n:vec3f,at:f32)->CloudLens{
  return CloudLens(reflect(a.x,n),reflect(a.y,n),reflect(a.z,n),at,a.pixel);
}
fn cloudLens(n:vec3f,z:f32)->CloudLens{
  let dx=2.*F[5].xyz/extent().x;
  let dy=-2.*F[6].xyz/extent().y;
  let a=CloudLens(dx/dot(dx,dx),dy/dot(dy,dy),F[3].xyz,z,max(length(dx),length(dy)));
  return cloudFold(a,n,z);
}
${absorb?`// Parallel transport of the screen frame at an interface preserves
// authored pixel radii. The central ray carries Snell's direction.
fn cloudTurn(a:CloudLens,d:vec3f,outgoing:vec3f,t:f32)->CloudLens{
  let at=a.depth+dot(a.z,d)*t;
  if(all(d==outgoing)){var b=a;b.depth=at;return b;}
  return cloudFold(cloudFold(a,d,at),unit(d+outgoing),at);
}
`:''}${lod?random:''}${faces?'':coverage}
${faces?`// A shared edge belongs to one triangle, including mixed winding.
fn cloudOwn(a:vec2f,b:vec2f,positive:bool)->bool{
  return (a.y<b.y||(a.y==b.y&&a.x<b.x))==positive;
}
`:''}fn cloudSegment(p:vec3f,d:vec3f,after:f32,stop:f32,eye:CloudLens${absorb?',loss:vec3f,travelled:f32':''})->vec4f{
  var light=vec3f(0.);
  var retain=1.;var found=false;${oit?'var weights=0.;':''}
  let forward=dot(d,eye.z);
  ${faces?`let ad=abs(d);
  let axis=select(select(2u,1u,ad.y>ad.z),0u,ad.x>max(ad.y,ad.z));
  let rd=rayAxes(d,axis);
  let shear=rd.xy/rd.z;`:`if(forward<=1e-7){return vec4f(0.,0.,0.,-1.);}
  let horizontal=eye.x-eye.z*(dot(d,eye.x)/forward);
  let vertical=eye.y-eye.z*(dot(d,eye.y)/forward);`}
  let parallel=d==vec3f(0.);
  let inv=1./select(d,vec3f(1.),parallel);
  // Depth-first order without a per-ray stack. A skipped right subtree
  // returns to the first ancestor whose right child has not been read.
  var node=1u;
  loop{
    let lower=cloudTree[2u*node];
    let upper=cloudTree[2u*node+1u];
    let lo=lower.xyz-p;let hi=upper.xyz-p;
    ${faces?'let r=0.;':`let zmax=eye.depth+dot(select(lo,hi,eye.z>=vec3f(0.)),eye.z);
    let r=max(0.,zmax)*lower.w*eye.pixel;`}
    let pad=vec3f(r)+.000002*(abs(p)+max(abs(lo),abs(hi))+vec3f(1.));
    let aa=(lo-pad)*inv;let bb=(hi+pad)*inv;
    let near=select(min(aa,bb),vec3f(${enter}),parallel);
    let far=select(max(aa,bb),vec3f(${leave}),parallel);
    ${inside}
      if(node<${leaf}u){node*=2u;continue;}
      let base=(node-${leaf}u)*8u;
      for(var i=base;i<min(base+8u,${count}u);i++){
        let k=${start}u+${stride}u*i;
        let tint=cloudTree[k+1u];
        if(tint.w<=0.){continue;}
        let head=cloudTree[k];let delta=head.xyz-p;
        let axial=dot(delta,eye.z);let z=eye.depth+axial;${lod?`
        let lod=cloudTree[0];
        if(head.w>0.&&z>lod.x&&lod.y>lod.x){
          let f=mix(1.,lod.z,smoothstep(lod.x,lod.y,z));
          let id=bitcast<u32>(cloudTree[1].w)+${faces?'i/'+faces+'u':'i'};
          if(f32(cloudHash(id)>>8u)*(1./16777216.)>=f){continue;}
        }`:''}
        ${faces?`let a=rayAxes(cloudTree[k+2u].xyz-p,axis);
        let b=rayAxes(cloudTree[k+3u].xyz-p,axis);
        let c=rayAxes(cloudTree[k+4u].xyz-p,axis);
        let pa=a.xy-a.z*shear;let pb=b.xy-b.z*shear;let pc=c.xy-c.z*shear;
        let w=vec3f(rayEdge(pb,pc),rayEdge(pc,pa),rayEdge(pa,pb));
        if(any(w<vec3f(0.))&&any(w>vec3f(0.))){continue;}
        let den=w.x+w.y+w.z;
        let positive=den>0.;
        if((w.x==0.&&!cloudOwn(pb,pc,positive))||
           (w.y==0.&&!cloudOwn(pc,pa,positive))||
           (w.z==0.&&!cloudOwn(pa,pb,positive))){continue;}
        let det=den*rd.z;
        if(det==0.){continue;}
        let t=dot(w,vec3f(a.z,b.z,c.z))/det;
        let depthZ=eye.depth+t*forward;
        if(t<=after||t>=stop||depthZ<F[7].w){continue;}
        ${compose('tint.w')}`:`
        let t=axial/forward;
        if(t<=after||t>=stop||z<F[7].w){continue;}
        let depthZ=z;
        let radius=abs(head.w);
        let centre=vec2f(dot(horizontal,delta),dot(vertical,delta))/z;
        ${segments?`var first=centre;
        for(var j=0u;j<${segments}u;j++){
          let tail=cloudTree[k+2u+j].xyz-p;
          let endZ=eye.depth+dot(eye.z,tail);
          var last=centre;
          if(endZ>=F[7].w){last=vec2f(dot(horizontal,tail),dot(vertical,tail))/endZ;}
          let coverage=cloudCoverage(vec2f(0.),first,last,radius,j);
          first=last;
          if(coverage<=0.){continue;}
          ${compose('tint.w*coverage')}
        }`:`if(dot(centre,centre)>=radius*radius){continue;}
        ${compose('tint.w*cloudCoverage(vec2f(0.),centre,centre,radius,0u)')}`}`}
      }
    }
    node=(node>>firstTrailingBit(0xffffffffu^node))+1u;
    if(node==1u){break;}
  }
  ${oit?'light*=(1.-retain)/max(weights,1e-7);':''}
  return vec4f(light,select(-1.,retain,found));
}
`;
}
