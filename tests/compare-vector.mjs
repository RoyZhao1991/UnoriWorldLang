// The reference always uses the previous Canvas2D painter at a fixed
// multiple of the logical canvas. It never runs inside either measured page.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {launch,diff} from './browser.mjs';
const [base,current,size='1280x720',factor='4',count='6']=process.argv.slice(2);
const [width,height]=size.split('x').map(Number);
const zoom=process.argv.includes('zoom'),full=process.argv.includes('full');
const referenceOnly=process.argv.includes('reference');
const supersample=process.argv.includes('supersample');
// A high-density source alone inherits the oracle's texture filtering.
// Resolve four independent camera rays in linear light for a second control.
function resolve2x(data){
  assert.equal(data.length,16*width*height);
  const out=new Uint8Array(4*width*height);
  const linear=Float64Array.from({length:256},(_,i)=>{
    const c=i/255;
    return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
  });
  const srgb=Uint8ClampedArray.from({length:65536},(_,i)=>{
    const c=i/65535;
    return 255*(c<=.0031308?12.92*c:1.055*c**(1/2.4)-.055);
  });
  const stride=width*8;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const p=(y*width+x)*4,j=2*y*stride+x*8;
    for(let k=j;k<j+3;k++){
      const energy=linear[data[k]]+linear[data[k+4]]+linear[data[k+stride]]+linear[data[k+stride+4]];
      out[p+k-j]=srgb[Math.round(energy*65535/4)];
    }
    out[p+3]=255;
  }
  return out;
}
assert.ok(!full||!referenceOnly,'choose either full or reference');
if(zoom)assert.ok(+count>=2&&Number.isInteger(+count));
assert.ok(base&&current&&Number(factor)>=2&&Number(factor)<=4&&Number(count)>0);
const b=await launch({width,height,developer:false});
const result={size,full,referenceOnly,supersample,mode:zoom?'zoom':'poses',factor:+factor,frames:+count,hashes:{},stats:{},samples:[]};
async function reference(scale){
  const proto=OffscreenCanvas.prototype,orig=proto.getContext;
  const sizes=new Set();
  for(const t of wl.prog.meta.textures)if(t.kind==='paint'){
    t.width*=scale;t.height*=scale;
    sizes.add(t.width+'x'+t.height);
  }
  proto.getContext=function(kind,...options){
    const context=orig.call(this,kind,...options);
    if(kind==='2d'&&sizes.has(this.width+'x'+this.height))context.setTransform(scale,0,0,scale,0,0);
    return context;
  };
  await wl.restart();
}
const pages={};
try{
  for(const [name,path]of Object.entries({oracle:base,base,current})){
    result.hashes[name]=createHash('sha256').update(readFileSync(path)).digest('hex');
    const resolution=supersample&&name==='oracle'?2*width+'x'+2*height:size;
    const p=pages[name]=await b.page(pathToFileURL(path).href+'?manual=1&size='+resolution);
    await p.ready(40000);
    if(name==='oracle')await p.ev(`(${reference})(${+factor})`);
    // Control for differences in geometry, caster LOD and visibility.
    if(full||(referenceOnly&&name==='oracle'))await p.ev('wl.opts({lod:0,cull:0})');
    await p.settle();
  }
  // Sweep distance with actual wheel gestures. At close range rotate in
  // both directions to reveal oblique displays. Sample at the same tick.
  const route=zoom?[['approach',-10,0],['recede',10,0]]:[['street',0,0],['middle',-6,0],['near',-5,0],['right',0,-.41],['left',0,.58],['return',11,-.17]];
  let previous;
  for(const [name,dy,dx] of route){
    for(let i=zoom&&dy>0?1:0;i<+count;i++){
      const rgb={};
      for(const [k,p]of Object.entries(pages)){
        if(zoom){
          await p.ev(`(()=>{
            if(${!previous})wl.push('key',wl.prog.meta.keys.Space,1);
            else wl.push('pointer',3,0,0,0,${dy/(+count-1)},0);
            wl.step(1);
          })()`);
        }else await p.ev(`(()=>{
          if(${i===0}){
            wl.push('pointer',3,0,0,0,${dy},0);
            wl.push('pointer',1,0,0,0,0,0);
            wl.push('pointer',0,0,0,${dx},0,0);
            wl.push('pointer',2,0,0,0,0,0);
          }
          wl.step(13)
        })()`);
        const pixels=await p.pixels(.42);
        rgb[k]=supersample&&k==='oracle'?resolve2x(pixels):pixels;
        assert.equal(rgb[k].length,width*height*4);
      }
      const scale=await pages.current.ev('Object.values(wl.textures.stats).map(s=>s.scale||1)');
      const sample={name,i,scale,base:diff(rgb.oracle,rgb.base),current:diff(rgb.oracle,rgb.current)};
      if(zoom){
        // Subtract camera motion using the signed residual against the
        // same high-density frame before comparing successive ticks.
        const residual={};
        for(const k of ['base','current']){
          const d=residual[k]=new Int16Array(rgb[k].length);
          for(let j=0;j<d.length;j++)d[j]=rgb[k][j]-rgb.oracle[j];
          if(previous){
            const {meanAbs,pctOver16,max}=diff(previous[k],d);
            sample[k].motion={meanAbs,pctOver16,max};
          }
        }
        previous=residual;
      }
      result.samples.push(sample);
    }
    console.error(name,result.samples.at(-1).scale);
  }
  for(const [name,p]of Object.entries(pages)){
    assert.deepEqual(await p.ev('[wl.renderer.errors,wl.trap]'),[[],null]);
    assert.deepEqual(p.errors(),[]);
    result.stats[name]=await p.ev('wl.textures.stats');
  }
  console.log(JSON.stringify(result));
}finally{await b.close();}
