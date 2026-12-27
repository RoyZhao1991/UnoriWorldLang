// Typed, stable argsort over one component of a storage array. Workgroups
// construct the first 256-wide runs in local memory. Every subsequent merge
// uses device-wide steps only for pairs that cross a workgroup boundary.
export const runWidth=256;
export function rankShape(count){
  const capacity=Math.max(runWidth,2**Math.ceil(Math.log2(count)));
  const stages=[[0,0]];
  for(let size=runWidth*2;size<=capacity;size*=2){
    for(let half=size/2;half>=runWidth;half/=2)stages.push([size,half]);
    stages.push([size,0]);
  }
  return {capacity,stages};
}

export function rankJob({name,rate,target,rank}){
  const {source,count,width,axis,descending,type}=rank;
  const {capacity,stages}=rankShape(count);
  const keyType=type==='i32'?'i32':'f32';
  const code=`
struct Merge { size:u32, span:u32 }
@group(0) @binding(0) var<uniform> merge:Merge;
@group(0) @binding(1) var<storage,read_write> order:array<u32>;
@group(0) @binding(2) var<storage,read> keys:array<${keyType}>;
var<workgroup> tile:array<u32,256>;

fn before(a:u32,b:u32)->bool {
  if(a>=${count}u || b>=${count}u){return a<b;}
  let x=keys[a*${width}u+${axis}u];
  let y=keys[b*${width}u+${axis}u];
  if(x==y){return a<b;}
  return x${descending?'>':'<'}y;
}

fn exchange(t:u32,base:u32,size:u32,h:u32){
  let i=2u*t-(t%h); let j=i+h;
  let a=tile[i]; let b=tile[j];
  if(before(b,a)==(((base+i)&size)==0u)){
    tile[i]=b; tile[j]=a;
  }
}

@compute @workgroup_size(128)
fn run(@builtin(local_invocation_index) t:u32,@builtin(workgroup_id) group:vec3u){
  let base=group.x*256u;
  if(merge.span>0u){
    let g=base/2u+t;
    let i=2u*g-g%merge.span; let j=i+merge.span;
    let a=order[i]; let b=order[j];
    if(before(b,a)==((i&merge.size)==0u)){order[i]=b; order[j]=a;}
    return;
  }
  if(merge.size==0u){
    tile[t]=base+t; tile[t+128u]=base+t+128u;
    for(var size=2u;size<=256u;size*=2u){
      for(var h=size/2u;h>0u;h/=2u){
        workgroupBarrier();
        exchange(t,base,size,h);
      }
    }
  }else{
    tile[t]=order[base+t]; tile[t+128u]=order[base+t+128u];
    for(var h=128u;h>0u;h/=2u){
      workgroupBarrier();
      exchange(t,base,merge.size,h);
    }
  }
  workgroupBarrier();
  order[base+t]=tile[t]; order[base+t+128u]=tile[t+128u];
}`;
  return {name,rate,target,reads:[source],code,rank:{stages,groups:capacity/runWidth}};
}
