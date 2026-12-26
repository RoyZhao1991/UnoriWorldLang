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
  let touched=0;
  for(let j=10;j<records.length;j+=10){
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
  return {size,origin,step,pixels};
}

export function lightShader(light) {
  if(!light)return 'fn irradiance(p: vec3f, n: vec3f) -> vec4f { return vec4f(0.0,0.0,0.0,1.0); }';
  const {origin,step,size}=light;
  const vec=a=>'vec3f('+a.map(x=>x.toExponential(8)).join(',')+')';
  return `@group(1) @binding(6) var radiance: texture_3d<f32>;
fn irradiance(p: vec3f, n: vec3f) -> vec4f {
  let scale = ${vec(size.map(k=>1/k))};
  let uv = ((p - ${vec(origin)}) / ${step.toExponential(8)} + n * 0.62 + 1.0) * scale;
  let t = textureSampleLevel(radiance, envSmp, clamp(uv,scale*0.5,1.0-scale*0.5),0.0);
  return vec4f(t.rgb*t.rgb*16.0, 1.0 - 0.62*t.a);
}`;
}
