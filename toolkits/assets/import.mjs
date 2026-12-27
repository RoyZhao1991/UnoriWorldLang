#!/usr/bin/env node
import {resolve,join,dirname,basename,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir,readFile,writeFile,mkdtemp,rename,rm,lstat} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import sharp from 'sharp';
import {readGltf} from './gltf.mjs';
import {buildSolid,audit} from './solid.mjs';
import {emit,obj} from './emit.mjs';
import {compile} from '../../src/compile.mjs';
import {parseObj} from '../../src/mesh.mjs';
import {traceMask,outlineModule,distribute} from '../../src/outline.mjs';

function single(ctx,name,model,material={}) {
  ctx.nodes.push({id:0,parent:null,name,translation:[0,0,0],rotation:[0,0,0,1],scale:[1,1,1]});
  ctx.meshes.push(model);
  ctx.draws.push({node:0,mat:0,mesh:0});
  ctx.materials.push(material);
  for(let i=0;i<model.pos.length;i+=3) ctx.bounds(model.pos.slice(i,i+3));
}

async function imageAsset(ctx,file,svg,depth) {
  const input=sharp(await readFile(file),{density:svg?144:72,limitInputPixels:16777216});
  if((await input.metadata()).pages>1) ctx.warn('first image frame only');
  const {data,info:{width:w,height:h}}=await input.autoOrient().toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const raw={width:w,height:h,channels:4};
  if(svg||depth) {
    const mask=new Uint8Array(w*h);
    for(let i=0;i<mask.length;i++) mask[i]=data[i*4+3]>=128;
    const loops=traceMask(mask,w,h);
    if(loops.length) {
      ctx.outline=outlineModule(distribute(loops,Math.max(512,3*loops.length)));
      if(depth) {
        const paths=loops.map(r=>r.map(([x,y])=>[(x-w/2)/h,(h/2-y)/h]));
        ctx.warn('extruded alpha silhouette; source colors available in original image only');
        return single(ctx,basename(file),await buildSolid({type:'extrude',loops:paths,height:depth}));
      }
    } else if(depth) throw Error('no opaque pixels to extrude');
    if(svg) ctx.warn('SVG rasterized at 144 dpi; source paths are not retained');
  }
  ctx.flat=true;
  const r=w/h*.5;
  ctx.images.push({name:basename(file),space:'srgb',address:'clamp',filter:'mipmap',data:await sharp(data,{raw}).png().toBuffer()});
  single(ctx,basename(file),{pos:[-r,-.5,0,r,-.5,0,r,.5,0,-r,.5,0],uv:[0,1,1,1,1,0,0,0],idx:[0,1,2,0,2,3]},
    {display:true,two:true,alpha:'BLEND',base:[1,1,1,1],maps:{BaseColor:0}});
}

export async function convert(input,output,{notice,depth=0}={}) {
  const file=resolve(input), ext=extname(file).toLowerCase(), destination=resolve(output);
  if(await lstat(destination).catch(e=>{if(e.code!=='ENOENT')throw e})) throw Error('choose a new output directory');
  const warnings=new Set(), low=[Infinity,Infinity,Infinity], high=low.map(x=>-x);
  const ctx={nodes:[],draws:[],meshes:[],images:[],materials:[],clips:[],low,high,
    bounds(p){ p.forEach((x,j)=>{low[j]=Math.min(low[j],x);high[j]=Math.max(high[j],x)}) },
    warn:s=>warnings.add(s)};
  const image=/^\.(svg|png|jpe?g|webp|gif|tiff?|avif)$/.test(ext);
  if(!Number.isFinite(depth)||depth<0||depth&&!image) throw Error('depth requires an image and a positive number');
  if(ext==='.glb'||ext==='.gltf') await readGltf(file,ctx);
  else if(ext==='.obj') {
    const text=await readFile(file,'utf8');
    if(/^\s*(mtllib|usemtl|g|o)\s/m.test(text)) ctx.warn('OBJ groups flattened; material libraries not imported');
    single(ctx,basename(file),parseObj(text));
  } else if(file.toLowerCase().endsWith('.solid.json')) single(ctx,basename(file),await buildSolid(JSON.parse(await readFile(file,'utf8'))));
  else if(image) await imageAsset(ctx,file,ext==='.svg',depth);
  else throw Error('unsupported asset '+ext);
  if(!ctx.draws.length) throw Error('no drawable meshes');
  const notices=[ctx.copyright,notice&&await readFile(notice,'utf8')].filter(s=>typeof s==='string'&&s.trim());
  const manifest={format:'worldlang-import-1',source:basename(file),nodes:ctx.nodes,draws:ctx.draws,materials:ctx.materials,
    clips:ctx.clips.map(({name,duration,tracks})=>({name,duration,channels:tracks.map(({node,path,lane,mode})=>({node,path,lane,mode}))})),
    images:[],meshes:[],bounds:[low,high],notices,warnings:[...warnings]};
  await mkdir(dirname(destination),{recursive:true});
  const tmp=await mkdtemp(destination+'.stage-'), write=(name,data)=>writeFile(join(tmp,name),data);
  try {
    for(const [i,{data,name,space,filter,address}] of ctx.images.entries()) {
      const {data:png,info:{width,height}}=await sharp(data,{limitInputPixels:16777216}).toColourspace('srgb').ensureAlpha().png({palette:false}).toBuffer({resolveWithObject:true});
      const file='image'+i+'.png';
      await write(file,png);
      manifest.images.push({name,file,width,height,space,filter,address});
    }
    for(const [i,m] of ctx.meshes.entries()) {
      const file='mesh'+i+(m.rig?'.wlrig':'.obj');
      const topology=m.topology??audit(m);
      if(topology.degenerate===topology.triangles) throw Error('all triangles degenerate');
      await write(file,m.rig?JSON.stringify({...m.rig,notices}):obj(m));
      manifest.meshes.push({file,topology,solid:m.solid,anchor:m.anchor,drivers:m.drivers,
        joints:m.rig?.joints,targets:m.rig?.targets.map(t=>t.name)});
    }
    if(notices.length) await write('NOTICE.txt',notices.join('\n\n'));
    if(ctx.outline) await write('outline.wl',ctx.outline);
    await write('main.wl',emit(ctx));
    await write('manifest.json',JSON.stringify(manifest,null,2)+'\n');
    compile(join(tmp,'main.wl'),{assetNotices:notices});
    await rename(tmp,destination);
    return manifest;
  } catch(e) {
    await rm(tmp,{recursive:true,force:true});
    throw e;
  }
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    const {values,positionals}=parseArgs({allowPositionals:true,options:{output:{short:'o',type:'string'},help:{short:'h',type:'boolean'},
      depth:{type:'string'},notice:{type:'string'}}});
    const usage='node toolkits/assets/import.mjs FILE -o NEW_DIRECTORY [--notice FILE] [--depth IMAGE_EXTRUSION]';
    if(values.help) console.log(usage);
    else {
      if(positionals.length!==1||!values.output) throw Error(usage);
      const manifest=await convert(positionals[0],values.output,{notice:values.notice,depth:Number(values.depth??0)});
      console.log(join(values.output,'main.wl'),manifest.nodes.length+' nodes,',manifest.meshes.length+' meshes,',manifest.clips.length+' clips');
      for(const warning of manifest.warnings) console.warn('warning:',warning);
      if(manifest.notices.length) console.log('For distribution, add --notice '+join(values.output,'NOTICE.txt'));
    }
  } catch(e) {console.error(e.message);process.exitCode=1}
}
