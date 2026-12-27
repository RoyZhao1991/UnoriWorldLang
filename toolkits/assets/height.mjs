#!/usr/bin/env node
// Decode the red channel as linear data. Downsample by integrating source
// pixels in non-overlapping bins, then cache height and local gradients.
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {png} from '../../src/image.mjs';
import {compile,defaultRead} from '../../src/compile.mjs';

export function relief(input,resolution=32) {
  if(!Number.isInteger(resolution)||resolution<2||resolution>64) throw Error('resolution must be an integer in [2,64]');
  const {width,height,rgba}=png(input);
  const w=Math.min(width,resolution),h=Math.min(height,resolution);
  if(w<2||h<2)throw Error('sampled height requires a grid at least 2 by 2');
  const values=[];
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let sum=0,count=0;
    const y1=Math.floor((y+1)*height/h),x1=Math.floor((x+1)*width/w);
    for(let j=Math.floor(y*height/h);j<y1;j++)for(let i=Math.floor(x*width/w);i<x1;i++){
      sum+=rgba[(j*width+i)*4];count++;
    }
    values.push(sum/(count*255));
  }
  const vec=values.map((v,i)=>{
    const x=i%w,y=Math.floor(i/w);
    const left=x?x-1:x,right=x===w-1?x:x+1;
    const up=y?y-1:y,down=y===h-1?y:y+1;
    const dx=(values[y*w+right]-values[y*w+left])*(w-1)/(right-left);
    const dz=(values[down*w+x]-values[up*w+x])*(h-1)/(down-up);
    return '  vec4('+[v,dx,dz,0].map(n=>n.toFixed(7)).join(',')+')';
  });
  return `use waves from "std/waves"
program "Height map" {lod_px:0.24}
input amount:f32=0.21
uniform lift:f32=0.0
state texels:[vec4;${w*h}]=[
${vec.join(',\n')}
]
mesh Patch {waves.tile(${Math.max(16,w,h)},0.4)}
material Terrain {
  displace(v){return vec3(0.0,lift*sample_field(texels,${w},v.uv).x,0.0)}
  surface(f){
    let map=sample_field(texels,${w},f.uv)
    let normal=normalize(vec3(-lift*map.y,1.0,-lift*map.z))
    return Surface{normal:normal,albedo:mix(#024368,#e8bb87,map.x),rough:0.45}
  }
}
world{place Patch with Terrain at Transform{}}
on view(_a){
  lift=clamp(amount,-0.4,0.4)
  camera{eye:vec3(0.84,0.69,1.34),look:vec3(0.0,0.09,0.0),near:0.02,fov:44deg}
  sun{dir:normalize(vec3(-0.63,0.48,0.52)),color:vec3(2.2),ambient:1.1,shadow_range:2.8}
}
`;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [, ,file,flag,dest,n]=process.argv;
  if(!file||flag!=='-o'||!dest?.endsWith('.wl')) throw Error('node toolkits/assets/height.mjs source.png -o output.wl [2..64]');
  const source=relief(readFileSync(file),Number(n??32)),entry=resolve(dest);
  compile(entry,{readFile:p=>p===entry?source:defaultRead(p)});
  writeFileSync(entry,source,{flag:'wx'});
}
