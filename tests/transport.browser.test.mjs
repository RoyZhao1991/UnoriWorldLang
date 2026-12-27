import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

test('successive optical layers, offscreen camera and simulation fields resolve independently',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'wl-fields-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const b=await launch({width:320,height:240,developer:false});
  t.after(()=>b.close());
  async function fixture(name,code){
    const file=join(dir,name+'.html');
    writeFileSync(file,webPage(compile(mem,{...src(code),portable:true})));
    const p=await b.page(pathToFileURL(file).href+'?manual=1&size=320x240');
    await p.ready();await p.settle();
    return p;
  }
  // Deliberately non-monotone declaration order. If layers render together,
  // the nearest panel loses the preceding two tints.
  const panel=await fixture('stack',`use s from "std/stock"
    material Blue medium layer 13 {surface(f){return Medium{normal:f.normal,ior:1.0,absorption:vec3(0.0,0.0,5.0),thickness:0.25}}}
    material Red medium layer 1 {surface(f){return Medium{normal:f.normal,ior:1.0,absorption:vec3(5.0,0.0,0.0),thickness:0.25}}}
    material Green medium layer 8 {surface(f){return Medium{normal:f.normal,ior:1.0,absorption:vec3(0.0,5.0,0.0),thickness:0.25}}}
    material Wall {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(0.9),unlit:true}}}
    world{place s.Panel with Wall at transform(vec3(0.0,0.0,-1.0),NO_ROTATION,vec3(8.0))}
    sky(d){return vec3(0.0)}
    on view(a){
      camera{eye:vec3(0.0,0.0,2.5),look:vec3(0.0)}
      grade{bloom:0.0,vignette:0.0}
      if a>0.1{draw s.Panel with Red at transform(vec3(0.0,0.0,-0.5),NO_ROTATION,vec3(5.0))}
      if a>0.3{draw s.Panel with Green at transform(vec3(0.0),NO_ROTATION,vec3(5.0))}
      if a>0.6{draw s.Panel with Blue at transform(vec3(0.0,0.0,0.5),NO_ROTATION,vec3(5.0))}
    }`);
  const px=(a,x=160,y=120)=>Array.from(a.slice(4*(320*y+x),4*(320*y+x)+3));
  const rows=[];
  for(const v of [0,0.2,0.5,0.8,0.2,0])rows.push(px(await panel.pixels(v)));
  t.diagnostic('layer RGB '+JSON.stringify(rows));
  for(let i=1;i<4;i++)for(let j=0;j<3;j++){
    const diff=rows[0][j]-rows[i][j];
    if(j<i)assert.ok(diff>25);else assert.ok(Math.abs(diff)<=3);
  }
  assert.deepEqual(rows[0],rows[5]);assert.deepEqual(rows[1],rows[4]);
  assert.deepEqual(panel.errors(),[]);await panel.close();

  // Projected upper and lower edge of the source lie above the primary
  // view. Only its reflected image fits the frustum.
  const mirror=await fixture('plane',`use s from "std/stock"
    use w from "std/waves"
    uniform power:f32=0.0
    mesh Plane {w.tile(8,0.0)}
    material Dark medium deep {surface(f){return Medium{normal:f.normal,rough:0.06}}}
    material Lamp {surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),glow:vec3(power,0.0,0.0),unlit:true}}}
    world{
      place Plane with Dark at transform(vec3(0.0),NO_ROTATION,vec3(22.0))
      place s.Panel with Lamp at transform(vec3(0.0,2.0,-2.0),NO_ROTATION,vec3(1.6,0.63,1.0))
    }
    sky(d){return vec3(0.0)}
    on view(a){
      camera{eye:vec3(0.0,1.0,4.0),look:vec3(0.0),fov:36deg}
      power=if a>0.1{9.0}else{0.0}
      if a>0.4{reflection{height:0.0}}
      grade{bloom:0.0,vignette:0.0}
    }`);
  function bright(a){let count=0;for(let i=0;i<a.length;i+=4)if(a[i]>100 && a[i+1]<32)count++;return count}
  const lights=[];
  for(const v of [0,0.2,0.6,0.0,0.8])lights.push(bright(await mirror.pixels(v)));
  t.diagnostic('offscreen red pixels '+JSON.stringify(lights));
  assert.ok(lights[0]===0 && lights[1]===0 && lights[2]>300 && lights[3]===0 && lights[4]===lights[2]);
  assert.deepEqual(mirror.errors(),[]);await mirror.close();

  const grid=await fixture('scalar',`use s from "std/stock"
    state a:[vec4;4]=[vec4(0.0);4]
    state b:[vec4;6]=[vec4(0.0);6]
    material Board display {surface(f){return Surface{normal:f.normal,albedo:sample_field(a,2,f.uv).xyz+sample_field(b,3,f.uv).xyz}}}
    world{place s.Panel with Board at transform(vec3(0.0),NO_ROTATION,vec3(2.0))}
    on start{a[0]=vec4(1.0,0.0,0.0,0.0)}
    on tick(dt){b[1]=vec4(0.0,1.0,0.0,0.0)}
    on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
    `);
  const cold=px(await grid.pixels(0));
  await grid.ev('wl.step(1);true');
  const hot=px(await grid.pixels(0));
  t.diagnostic('field '+JSON.stringify([cold,hot]));
  assert.ok(cold[0]>127 && cold[0]<145 && cold[1]===0 && hot[1]>175 && cold[0]===hot[0]);
  assert.deepEqual(grid.errors(),[]);await grid.close();

  // Both instances reference the same source and use different layouts.
  // Mutating one must not move, recompile or overwrite its neighbour.
  const pair=await fixture('instances',`use s from "std/stock"
    use a from "std/plume" with {W:13,H:19}
    use b from "std/plume" with {W:17,H:11}
    material Screen display {surface(f){
      return Surface{normal:f.normal,albedo:vec3(a.read(f.uv).x,b.read(f.uv).y,0.0)}
    }}
    world{place s.Panel with Screen at transform(vec3(0.0),NO_ROTATION,vec3(2.0))}
    on start{a.inject(vec2(0.5),vec2(0.28),vec2(0.0),vec3(0.75,0.0,0.0))}
    on tick(dt){b.inject(vec2(0.5),vec2(0.28),vec2(0.0),vec3(0.0,0.75,0.0))}
    on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
    `);
  const first=px(await pair.pixels(0));
  await pair.ev('wl.step(1);true');
  const next=px(await pair.pixels(0));
  assert.ok(first[0]>200 && first[1]===0 && first[0]===next[0] && next[1]>200);
  t.diagnostic('independent grids '+JSON.stringify([first,next]));
  assert.deepEqual(pair.errors(),[]);await pair.close();
});
