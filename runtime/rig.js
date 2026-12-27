// Absolute rigid transforms are [R | pivot' - R*pivot]. Pose vectors are
// exponential coordinates, in radians. Zero is a valid rest pose.
function rotation(out,k,x,y,z){
  const angle=Math.sqrt(x*x+y*y+z*z);
  const a=angle<1e-6?1:Math.sin(angle)/angle;
  const b=angle<1e-6?0.5:(1-Math.cos(angle))/(angle*angle);
  out[k]=1-b*(y*y+z*z);out[k+1]=b*x*y-a*z;out[k+2]=b*x*z+a*y;
  out[k+4]=b*x*y+a*z;out[k+5]=1-b*(x*x+z*z);out[k+6]=b*y*z-a*x;
  out[k+8]=b*x*z-a*y;out[k+9]=b*y*z+a*x;out[k+10]=1-b*(x*x+y*y);
}
function pivot(m,k,p){
  for(let r=k;r<k+12;r+=4)m[r+3]=p[(r-k)/4]-m[r]*p[0]-m[r+1]*p[1]-m[r+2]*p[2];
}
function compose(m,d,p,local){
  for(let i=0;i<12;i+=4){
    const a=m[p+i],b=m[p+i+1],c=m[p+i+2];
    for(let j=0;j<4;j++)m[d+i+j]=a*local[j]+b*local[4+j]+c*local[8+j];
    m[d+i+3]+=m[p+i+3];
  }
}
export function solvePose(r,pose,weights,m,local=new Float32Array(12)){
  const base=r.base;
  for(let j=0;j<r.joints.length;j++){
    const joint=r.joints[j], k=base+12*j;
    rotation(local,0,pose[3*j],pose[3*j+1],pose[3*j+2]);
    pivot(local,0,joint.pivot);
    if(joint.parent<0)m.set(local,k);
    else compose(m,k,base+joint.parent*12,local);
  }
  let dst=base+r.joints.length*12;
  for(const t of r.twists){
    const a=t.axis,i=t.driver*3,x=pose[i],y=pose[i+1],z=pose[i+2];
    const len=Math.hypot(x,y,z);
    const half=Math.atan2((a[0]*x+a[1]*y+a[2]*z)*(len>0?Math.sin(len*.5)/len:0),Math.cos(len*.5));
    const rad=t.gain*2*Math.atan2(Math.sin(half)*Math.sign(Math.cos(half)||1),Math.abs(Math.cos(half)));
    rotation(local,0,rad*a[0],rad*a[1],rad*a[2]);
    pivot(local,0,r.joints[t.follow].pivot);
    compose(m,dst,base+12*t.follow,local);dst+=12;
  }
  if(weights)m.set(weights,dst);
}
export function poseBank(dev,meta,mem,bytes){
  const flags=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST;
  const palette=new Float32Array(meta.skinFloats),tmp=new Float32Array(12);
  const source=dev.createBuffer({size:bytes.byteLength,usage:flags});
  const motion=dev.createBuffer({size:palette.byteLength,usage:flags});
  dev.queue.writeBuffer(source,0,bytes);
  const channel=key=>{
    const {addr,words}=meta.state[key];
    return new Float32Array(mem.buffer,addr,words);
  };
  const bindings=meta.rigs.map(r=>{
    const pose=channel(r.pose),weights=r.morph&&channel(r.morph);
    return {r,pose,weights,prev:new Float32Array(pose.length).fill(NaN),last:weights&&new Float32Array(weights.length)};
  });
  function changed(a,b){for(let i=0;i<a.length;i++)if(a[i]!==b[i])return true;return false}
  // Read-only joint positions in mesh space, evaluated only when requested.
  function joints(mesh){
    const r=meta.rigs.find(row=>row.mesh===mesh);
    if(!r)return [];
    return r.joints.map(({name,parent,pivot:p},j)=>{
      const m=r.base+j*12;
      function component(i){return palette[i]*p[0]+palette[i+1]*p[1]+palette[i+2]*p[2]+palette[i+3]}
      return {name,parent,position:[component(m),component(m+4),component(m+8)]};
    });
  }
  // The secondary pass shares this exact CPU palette with the vertex
  // shader uploads, including off-camera rigs. Mesh ownership is stable
  // across views. Unregistered rigs only invalidate the primary pass.
  let rayChanged=false,initialized=false;
  return {source,motion,joints,
    get palette(){return initialized?palette:null;},
    get rayChanged(){return rayChanged;},
    update(){
    let dirty=false;rayChanged=false;
    for(const {r,pose,weights,prev,last} of bindings){
      if(!changed(pose,prev)&&!(weights&&changed(weights,last)))continue;
      prev.set(pose);if(weights)last.set(weights);
      solvePose(r,pose,weights,palette,tmp);
      const words=12*(r.joints.length+r.twists.length)+r.targets.length;
      dev.queue.writeBuffer(motion,r.base*4,palette,r.base,words);
      if(meta.meshes[r.mesh].ray)rayChanged=true;
      dirty=true;
    }
    initialized=true;
    return dirty;
  }};
}
