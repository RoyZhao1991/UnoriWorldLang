import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {pngFixture} from '../png-fixture.mjs';
import {compile,checkOnly} from '../../src/compile.mjs';
import {webPage} from '../../src/web.mjs';
import {createHash} from 'node:crypto';

export const root=fileURLToPath(new URL('./root.wl',import.meta.url));
const leaf=fileURLToPath(new URL('./entries/capacity.wl',import.meta.url));
export function map(w,h,offset=0){
  const stride=1+w*4,data=Buffer.alloc(stride*h);
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
    const k=j*stride+1+i*4;
    data[k]=(11*i+17*j)&255;data[k+1]=(i^j)&255;
    data[k+2]=(65+i*3+j*9)&255;data[k+3]=255;
  }
  data[data.length-2]^=offset;
  return pngFixture(w,h,4,8,data);
}
export function mapInputs({w=7,h=5,space='srgb',filter='mipmap',alter=0,
  rootMap=true,childMap=true,release=false,patch=x=>x}={}){
  const image=map(w,h),other=alter?map(w,h,alter):image;
  const readImage=p=>p.endsWith('leaf.png')?other:image;
  const readFile=p=>{
    const source=readFileSync(p,'utf8');
    if(p!==root&&p!==leaf)return source;
    const child=p===leaf;
    if(!(child?childMap:rootMap))return patch(source,child);
    const name=child?'Other':'Spectrum';
    const decl='texture '+name+' from "'+(child?'leaf':'root')+'.png" '+(child?space:'srgb')+' '+(child?filter:'mipmap')+' '+(child?'repeat':'clamp');
    const result=source.replace('world {',decl+'\nmaterial Finish { surface(f){return Surface{normal:f.normal,albedo:sample2d('+name+',f.uv).xyz*f.tint.xyz,rough:0.33}} }\nworld {')
      .replaceAll('with asset.Brushed','with Finish');
    return patch(result,child);
  };
  return {portable:true,readFile,readImage,release};
}
export function fixture(options={}){
  const opts=mapInputs(options);
  return options.proof?checkOnly(root,opts):compile(root,opts);
}
export function pack(c,streamed=false,inspect=false){
  const pages=new Map();
  const store=b=>{
    const key=createHash('sha256').update(b).digest('hex')+'.wlp';
    pages.set(key,b);
    return key;
  };
  return {pages,html:webPage(c,streamed?store:undefined,{inspectRadiance:inspect})};
}
