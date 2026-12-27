import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {ROOT,overlay} from './util.mjs';
import {launch,diff} from './browser.mjs';

const W=640,H=360,F=.5*H/Math.tan(.91/2);
const file=join(ROOT,'acceptance/04/04.04-mesh.wl');
function projection(id,angle){
  // Independent double precision projection. Use the original OBJ faces,
  // not the sampled field, marching tetrahedra or compiler geometry.
  const image=new Uint8Array(W*H),verts=[];
  const cross=(a,b,x,y)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
  for(const line of readFileSync(join(ROOT,'examples/imported/mesh'+id+'.obj'),'utf8').split('\n')){
    const [kind,...args]=line.trim().split(/\s+/);
    if(kind==='v'){
      const [a,b,c]=args.map(Number);
      const [x,y,z]=id?[a,-c*1.125,b*.6875]:[a*4.25,b*2,c*2];
      const s=Math.sin(angle),q=Math.cos(angle),scale=F/(3.2-x*s-z*q);
      verts.push([W/2+(x*q-z*s)*scale,H/2-y*scale]);
    }else if(kind==='f'){
      const v=args.map(s=>verts[parseInt(s,10)-1]);assert.equal(v.length,3);
      const [a,b,c]=v,side=Math.sign(cross(a,b,...c));
      if(!side)continue;
      const xs=v.map(p=>p[0]),ys=v.map(p=>p[1]);
      const right=Math.min(W,Math.ceil(Math.max(...xs))),bottom=Math.min(H,Math.ceil(Math.max(...ys)));
      for(let y=Math.max(0,Math.floor(Math.min(...ys)));y<bottom;y++)
        for(let x=Math.max(0,Math.floor(Math.min(...xs)));x<right;x++){
          const u=x+.5,w=y+.5;
          if(side*cross(a,b,u,w)>=0&&side*cross(b,c,u,w)>=0&&side*cross(c,a,u,w)>=0)image[x+W*y]=1;
        }
    }
  }
  return image;
}
test('04.04 reconstruct both imported meshes, preserve holes, and replay the same phase',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-fields-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:W,height:H,developer:false});t.after(()=>b.close());
  const entry=join(dir,'scene.html');
  const white=s=>s.replace(/  surface\(p\)\{[\s\S]+?\n  \}/,'  surface(p){return Surface{normal:p.normal,albedo:vec3(0.0),unlit:true,glow:vec3(1.0)}}')
    .replace(/sky\(d\)\{[^\n]+/,'sky(_d){return vec3(0.0)}');
  // Measure geometry with a white emission mask and no light leakage.
  // Separately exercise the original shaders and grade unchanged.
  const mask=s=>white(s).replace('on view(_a){','on view(_a){grade{bloom:0.0,vignette:0.0}');
  const c=compile(file,{portable:true,readFile:overlay({[file]:mask})});
  writeFileSync(entry,webPage(c));
  const p=await b.page(pathToFileURL(entry).href+'?manual=1&size='+W+'x'+H);
  await p.ready(45000);
  assert.equal(await p.ev('wl.io.read().ready'),true);
  const get=async(phase,azimuth)=>{
    await p.ev('wl.io.write('+JSON.stringify({phase,azimuth})+');true');
    return p.pixels();
  };
  for(const angle of [0,.36]){
    const start=await get(0,angle),mid=await get(.5,angle),end=await get(1,angle);
    for(const [id,actual] of [start,end].entries()){
      const reference=projection(id,angle);
      let both=0,total=0;
      for(let k=0;k<reference.length;k++){
        const mask=actual[4*k]>=128;
        if(mask||reference[k])total++;
        if(mask&&reference[k])both++;
      }
      const overlap=both/total;t.diagnostic(JSON.stringify({id,angle,overlap,both,total}));
      assert.ok(both>15000&&overlap>.96);
      if(!angle&&id)for(const sign of [-1,1]){
        const x=Math.round(W/2+sign*.95*F/3.2);
        t.diagnostic(JSON.stringify({x,sign,center:Array.from({length:31},(_,i)=>actual[4*((H>>1)*W+x+i-15)])}));
        for(const dx of [-2,0,2])assert.ok(actual[4*((H>>1)*W+x+dx)]<10);
        for(const dx of [-16,16])assert.ok(actual[4*((H>>1)*W+x+dx)]>150);
      }
    }
    assert.ok(diff(start,mid).max>100&&diff(mid,end).max>100);
    assert.equal(diff(start,await get(0,angle)).max,0);
  }
  assert.deepEqual(await p.ev('[wl.trap,wl.renderer.errors]'),[null,[]]);
  assert.deepEqual(p.errors(),[]);await p.close();
  const shaded=join(dir,'shaded.html');
  writeFileSync(shaded,webPage(compile(file,{portable:true})));
  const q=await b.page(pathToFileURL(shaded).href+'?manual=1&size='+W+'x'+H);
  await q.ready(45000);
  const show=async phase=>{await q.ev('wl.io.write({phase:'+phase+'});true');return q.pixels()};
  const first=await show(0),last=await show(1);
  assert.ok(diff(first,last).pctOver16>1);
  for(const sign of [-1,1]){
    const x=Math.round(W/2+sign*.95*F/3.2);
    const green=dx=>last[4*((H>>1)*W+x+dx)+1];
    t.diagnostic(JSON.stringify({x,shaded:[green(-16),green(0),green(16)]}));
    assert.ok(green(0)+20<Math.min(green(-16),green(16)));
  }
  assert.equal(diff(first,await show(0)).max,0);
  assert.deepEqual(await q.ev('[wl.trap,wl.renderer.errors,wl.io.read().ready]'),[null,[],true]);
  assert.deepEqual(q.errors(),[]);
});
