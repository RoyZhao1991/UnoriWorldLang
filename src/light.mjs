// Stationary diffuse transfer on an author-bounded grid. The outer ring
// is black, keeping the trilinear lookup continuous outside the region.
export function bakeLight(records) {
  if(!records.length)return;
  if(!records.every(Number.isFinite))throw Error('non-finite light volume');
  const origin=Array.from(records.slice(0,3)), step=records[6];
  const size=origin.map((o,i)=>Math.ceil((records[3+i]-o)/step)+2);
  const [w,h,d]=size, layer=w*h, n=layer*d;
  if(size.some(k=>!(k>=3 && k<=256)) || n>524288)
    throw Error('light volume exceeds 256 cells per axis or 524288 cells including border; increase the cell size');
  if(records.length===10)return;
  const blocks=new Uint8Array(n), seed=new Float32Array(n*3);
  const disks=[];
  let touched=0;
  for(let j=10;j<records.length;j+=10){
    if(records[j+9]<0){
      const center=Array.from(records.slice(j,j+3));
      if(disks.length===4)throw Error('up to four diffuse reflectors per volume');
      if(center.some((x,i)=>x<origin[i] || x>=records[i+3]))throw Error('reflector is outside the volume');
      disks.push({center,normal:Array.from(records.slice(j+3,j+6)),albedo:Array.from(records.slice(j+6,j+9)),radius:-records[j+9]});
      continue;
    }
    if(origin.some((o,i)=>records[j+i]+records[j+i+3]<o || records[j+i]-records[j+i+3]>=records[i+3]))
      throw Error("light source or wall is outside the volume");
    const coord=side=>origin.map((o,i)=>1+Math.floor((records[j+i]-o+side*records[j+3+i])/step));
    const low=coord(-1).map(x=>Math.max(1,x)), high=coord(1).map((x,i)=>Math.min(x,size[i]-2));
    touched+=(high[0]-low[0]+1)*(high[1]-low[1]+1)*(high[2]-low[2]+1);
    if(touched>8*1024*1024)throw Error('too many overlapping light boxes');
    for(let z=low[2];z<=high[2];z++)for(let y=low[1];y<=high[1];y++)for(let x=low[0];x<=high[0];x++){
      const i=x+y*w+z*layer;
      if(records[j+9])blocks[i]=1;
      else for(let k=0;k<3;k++)seed[3*i+k]+=Math.min(16,records[j+6+k]);
    }
  }
  const pixels=new Uint8Array(n*4);
  let a=new Float32Array(n),b=new Float32Array(n);
  // Fixed sources, diffuse scattering at each hop, absorbing walls. Bound
  // runtime and memory independently of how many sources touch a cell.
  for(let k=0;k<4;k++){
    a.fill(0);b.fill(0);
    for(let pass=0;pass<(k===3?4:16);pass++){
      for(let z=1;z<d-1;z++) for(let y=1;y<h-1;y++) {
        const row=z*layer+y*w;
        for(let i=row+1;i<row+w-1;i++){
          if(blocks[i])b[i]=k===3?1:0;
          else {
            const near=a[i-1]+a[i+1]+a[i-w]+a[i+w]+a[i-layer]+a[i+layer];
            b[i]=k===3?near*0.14:Math.min(16,seed[3*i+k]+near*0.152);
          }
        }
      }
      [a,b]=[b,a];
    }
    for(let i=0;i<n;i++)pixels[4*i+k]=Math.round(255*(k===3?a[i]:Math.sqrt(a[i])*0.25));
  }
  if(!disks.length)return {size,origin,step,pixels};
  // Visibility and diffuse disk form factors are reciprocal. One channel
  // per disk, shared by the CPU lighting update and GPU receiver lookup.
  const transfer=new Uint8Array(n*4);
  for(const [k,{center,normal,radius}] of disks.entries()){
    const [cx,cy,cz]=center.map((x,i)=>(x-origin[i])/step+1);
    const r=radius/step;
    const occupied=(x,y,z)=>blocks[Math.floor(x)+w*Math.floor(y)+layer*Math.floor(z)];
    if(occupied(cx,cy,cz))throw Error('reflector center is inside a light blocker');
    let samples=0;
    for(let z=1;z<d-1;z++)for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const dx=x+0.5-cx,dy=y+0.5-cy,dz=z+0.5-cz;
      const dot=dx*normal[0]+dy*normal[1]+dz*normal[2],d2=dx*dx+dy*dy+dz*dz;
      if(dot<=0 || d2>=64*r*r)continue;
      const i=x+y*w+z*layer;
      if(blocks[i])continue;
      const steps=Math.ceil(2*Math.max(Math.abs(dx),Math.abs(dy),Math.abs(dz)));
      let blocked=false;
      for(let j=1;j<steps;j++){
        const f=j/steps;
        if(occupied(cx+dx*f,cy+dy*f,cz+dz*f)){blocked=true;break;}
      }
      if(blocked)continue;
      const gain=dot/Math.sqrt(d2)*r*r/(r*r+d2)*(1-d2/(64*r*r))**2;
      transfer[4*i+k]=Math.round(Math.sqrt(gain)*255);
      if(transfer[4*i+k])samples++;
    }
    if(!samples)throw Error('reflector has no reachable cells; check its normal, radius and grid pitch');
  }
  return {size,origin,step,pixels,transfer,transport:{origin,step,disks}};
}

export function lightShader(light,stage='raster') {
  if(stage!=='ray'&&stage!=='raster')throw TypeError('Unknown irradiance stage '+stage);
  const [group,slot,grid,weights]=stage==='ray'?[0,21,'rayGrid','rayWeights']:[1,6,'radiance','transport'];
  if(!light)return 'fn irradiance(p: vec3f, n: vec3f) -> vec4f { return vec4f(0.0,0.0,0.0,1.0); }';
  const {origin,step,size}=light;
  const vec=a=>'vec3f('+a.map(x=>x.toExponential(8)).join(',')+')';
  const bounce=light.transport?`
  let weights=textureSampleLevel(${weights},envSmp,q,0.0);
  let w=weights*weights;
  rgb+=${light.transport.disks.map((_,i)=>`lamps.bounce[${i}].xyz*w[${i}]`).join('+')};`:'';
  return `${bounce?`@group(${group}) @binding(${slot+1}) var ${weights}: texture_3d<f32>;`:''}
@group(${group}) @binding(${slot}) var ${grid}: texture_3d<f32>;
fn irradiance(p: vec3f, n: vec3f) -> vec4f {
  let scale = ${vec(size.map(k=>1/k))};
  let uv = ((p - ${vec(origin)}) / ${step.toExponential(8)} + n * 0.62 + 1.0) * scale;
  let q=clamp(uv,scale*0.5,1.0-scale*0.5);
  let t=textureSampleLevel(${grid},envSmp,q,0.0);
  var rgb=t.rgb*t.rgb*16.0;${bounce}
  return vec4f(rgb, 1.0 - 0.62*t.a);
}`;
}
