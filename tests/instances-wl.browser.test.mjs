// All instance production, including updates, is written in .wl. The browser
// harness advances the clock, queries pixels and checks public readbacks.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launch} from './browser.mjs';
import {ROOT,mem,src} from './util.mjs';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';

async function run(t,id,job,source=null){
  const dir=mkdtempSync(join(tmpdir(),'wl-instance-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const width=320,height=240;
  const b=await launch({width,height,developer:false});t.after(()=>b.close());
  const html=join(dir,'world.html');
  const file=source?mem:resolve(ROOT,'acceptance',id.slice(0,2),id+'.wl');
  writeFileSync(html,webPage(compile(file,{...(source?src(source):{}),portable:true})));
  const p=await b.page(pathToFileURL(html).href+'?manual=1&size='+width+'x'+height);
  await p.ready(35000);
  const result=await p.ev('('+job+')(wl.world.cloud,wl.world)',60000);
  assert.deepEqual(p.errors(),[]);
  assert.deepEqual(await p.ev('wl.renderer.errors'),[]);
  assert.equal(await p.ev('!!wl.trap'),false);
  return result;
}

const probe=`
program "Pose probe" {tick_rate:60hz}
universe {adaptive:false}
cloud {count:3, baseId:203, mesh:[-1,-1,0,1,-1,0,0,1,0], positions:"pos", colors:"tint",
       rotations:"turn", scales:"sizes", data:"message", flags:"mask"}
storage pos:[vec4;3]
storage tint:[vec4;3]
storage turn:[vec4;3]
storage sizes:[vec4;3]
storage message:[i32;3]
storage mask:[i32;3]
compute positionSlot(i) start -> pos {return vec4(2.0*f32(i)-2.0,0.0,0.0,1.0)}
compute paint(i) start -> tint {return vec4(1.0,1.0,0.3*f32(i),1.0)}
compute rotateSlot(i) start -> turn {
  if i==0{return vec4(0.0,0.0,1.0,1.0)}
  if i==1{return vec4(sin(PI*0.125),0.0,0.0,cos(PI*0.125))}
  return vec4(0.0)
}
compute rotateAgain(i) tick -> turn {return if i==0{vec4(0.0,0.0,0.0,1.0)}else{turn[i]}}
compute labelSlot(i) start -> message {return 87654321+i}
compute markSlot(i) start -> mask {return 7-i}
compute scaleSlot(i) start -> sizes {
  return if i==0{vec4(1.2,0.45,1.0,0.0)}else{vec4(0.7,1.4,1.0,0.0)}
}
sky(_d){return vec3(0.0)}
on view(_a){camera{eye:vec3(0.0,0.0,5.0),look:vec3(0.0),near:0.05,range:100.0,fov:90deg}}
`;

test('01.05 transformed mesh pixels and analytical triangle picks agree before and after a tick',async t=>{
  const r=await run(t,'01.05',async(c,w)=>{
    const sample=async()=>{
      const img=await wl.pixels(),x=118,y=102;
      const red=(u,v)=>img[4*(u+320*v)];
      return {hit:await c.pick(x,y),miss:await c.pick(130,119),on:red(x,y),off:red(130,119)};
    };
    const first=await sample(),snap=await w.snapshot();
    const tilted=await c.pick(160,105,{data:[87654322,87654322],flags:6});
    const none=await c.pick(160,105,{flags:7}),zero=await c.pick(208,124);
    const track=await c.track(203);
    wl.step(1);const changed=await sample();
    w.restore(snap);const replay=await sample();
    return {first,changed,replay,tilted,none,zero,track};
  },probe);
  assert.equal(r.first.hit?.id,203,JSON.stringify(r));assert.equal(r.first.miss,null);
  assert.ok(r.first.on>r.first.off+40,JSON.stringify(r));
  assert.equal(r.changed.hit,null);assert.ok(r.changed.on<r.first.on-40);
  assert.deepEqual(r.replay.hit,r.first.hit);
  assert.equal(r.tilted?.id,204);
  // X-axis rotation by 45 degrees gives z = y. A 15-pixel offset at
  // focal length 120 yields z / (5-z) = 1/8 and depth = 40/9.
  assert.ok(Math.abs(r.tilted.depth-40/9)<1e-4,JSON.stringify(r.tilted));
  assert.equal(r.none,null);assert.equal(r.zero?.id,205);
  assert.deepEqual(r.track.rotation,[0,0,1,1]);
  assert.deepEqual(r.track.scaleXYZ,[Math.fround(1.2),Math.fround(0.45),1]);
  assert.equal(r.track.data,87654321);assert.equal(r.track.flags,7);
});

test('01.05 131072 independent transforms change on the GPU and all centers remain visible',async t=>{
  const x=await run(t,'01.05',async(c,w)=>{
    await wl.pixels();
    const a=await c.track(500001),b=await c.track(631072);
    wl.step(7);
    const img=await wl.pixels();
    const f=await c.track(500001),q=await c.query({limit:2});
    let lit=0;for(let i=2;i<img.length;i+=4)if(img[i]>50)lit++;
    return {a,b,f,lit,count:q.total,drawn:c.stats.drawn,io:w.compute.stats.downloaded};
  });
  assert.equal(x.drawn,131072);assert.equal(x.count,131072);assert.ok(x.lit>4000);
  assert.equal(x.io,0);
  assert.notDeepEqual(x.a.rotation,x.b.rotation);
  assert.notDeepEqual(x.a.rotation,x.f.rotation);
  assert.notDeepEqual(x.a.position,x.f.position);
  assert.notDeepEqual(x.a.scaleXYZ,x.f.scaleXYZ);
  assert.ok(Math.abs(Math.hypot(...x.f.rotation)-1)<1e-5);
  console.log('01.05',JSON.stringify({drawn:x.drawn,total:x.count,lit:x.lit}));
});

test('02.06 32-bit data, flags, visibility, radius, generation and ping-pong rewind',async t=>{
  const x=await run(t,'02.06',async(c,w)=>{
    const pixels=await wl.pixels();
    const at=u=>pixels[4*(u+320*120)+1];
    const q=await c.query(),probe=await c.pick(165,120,{flags:2147483648,data:[16777219,16777219]});
    const wrong=await c.pick(165,120,{data:[16777220,16777220]});
    const miss=await c.pick(168,120),a=await c.track(1203);
    const hidden=[await c.pick(184,120),await c.pick(208,120)];
    wl.step(1);await wl.pixels();
    const b=await c.track(1203),snap=await w.snapshot();
    wl.step(31);await wl.pixels();
    const next=await c.pick(168,120),d=await c.track(1203);
    w.restore(snap);await wl.pixels();const replay=await c.track(1203);
    return {lit:at(160),dark:at(184),total:q.total,probe,wrong,miss,hidden,a,b,d,next,replay};
  });
  assert.equal(x.total,3);assert.ok(x.lit>x.dark+40);assert.deepEqual(x.hidden,[null,null]);
  assert.equal(x.probe?.id,1203);assert.equal(x.wrong,null);assert.equal(x.miss,null);
  for(const h of [x.a,x.probe]){assert.equal(h.data,16777219);assert.equal(h.flags,4294967295);assert.equal(h.radius,7);}
  assert.equal(x.b.data,16777229);assert.equal(x.b.radius,7.0625);
  assert.equal(x.d.data,16777539);assert.equal(x.d.radius,9);assert.equal(x.d.generation,1);
  assert.equal(x.next?.id,1203);assert.equal(x.next.generation,x.d.generation);
  assert.deepEqual(x.b,x.replay);
});

test('02.01 all 1048576 slots simulate and render without adaptive density',async t=>{
  const x=await run(t,'02.01',async(c,w)=>{
    const last=await c.track(1048576);
    wl.step(2);
    const img=await wl.pixels(),after=await c.track(1048576);
    let lit=0;for(let i=2;i<img.length;i+=4)if(img[i]>32)lit++;
    return {last,after,lit,drawn:c.stats.drawn,steps:c.stats.steps,density:c.stats.density,sim:w.metrics().cloud.count};
  });
  assert.equal(x.drawn,1048576);assert.equal(x.sim,1048576);assert.equal(x.density,1);
  assert.ok(x.lit>2000);assert.ok(x.steps>=2);
  assert.notDeepEqual(x.last.position,x.after.position);
  console.log('02.01',JSON.stringify({drawn:x.drawn,lit:x.lit,steps:x.steps}));
});

test('02.02 delayed birth and repeated generations preserve slot identities',async t=>{
  const x=await run(t,'02.02',async c=>{
    await wl.pixels();const early=(await c.query()).total;
    wl.step(7);await wl.pixels();const active=(await c.query()).total;
    const old=await c.track(35);wl.step(30);const next=await c.track(35);
    return {early,active,id:next.id,births:next.generation-old.generation};
  });
  assert.ok(x.early>0&&x.early<4096);assert.equal(x.active,4096);assert.equal(x.id,35);assert.equal(x.births,2);
});

test('02.03 the 2:1 areas of two triangles govern their emission ratio',async t=>{
  const x=await run(t,'02.03',async c=>{
    const a=new Float32Array((await c.snapshot()).particles);
    let first=0,out=0;
    for(let i=0;i<a.length;i+=24){
      const x=a[i],y=a[i+1],z=a[i+2],u=z===0?(x+2)/2:x-1,v=(y+1)/2;
      if(z===0)first++;
      if((z!==0&&z!==1)||u<0||v<0||u+v>1.000001)out++;
    }
    return {first,out};
  });
  assert.equal(x.out,0);assert.ok(Math.abs(x.first/8192-2/3)<0.025);
  console.log('02.03',JSON.stringify(x));
});

test('02.04 trilinear vector samples combine with all procedural forces',async t=>{
  const x=await run(t,'02.04',async c=>{
    const a=await c.track(517);wl.step(1);const b=await c.track(517);
    return {a,b};
  });
  const [px,py,pz]=x.a.position;
  const r=Math.hypot(px,py,pz),dx=-px/r,dy=-py/r,dz=-pz/r;
  const v=[0.1+0.3*dx-0.63*dz+0.4*px,
    -0.35+0.3*dy+0.8*(0.65+0.05*py),0.3*dz+0.63*dx+0.4*pz];
  for(let k=0;k<3;k++){
    const noise=0.15*(Math.sin(1.7*x.a.position[(k+1)%3])+Math.cos(1.7*x.a.position[(k+2)%3]));
    const expected=(v[k]+noise)*Math.exp(-0.06/60)/60;
    assert.ok(Math.abs(x.b.velocity[k]-expected)<1e-6,JSON.stringify({k,x,expected}));
  }
});

test('02.05 bounded-density interactions match an independent all-pairs sum',async t=>{
  const x=await run(t,'02.05',async c=>{
    const a=new Float32Array((await c.snapshot()).particles);
    wl.step(1);const b=new Float32Array((await c.snapshot()).particles);
    let pairs=0,error=0;
    for(let i=0;i<a.length;i+=24){
      const v=[0,0,0];
      for(let j=0;j<a.length;j+=24)if(i!==j){
        const d=[a[i]-a[j],a[i+1]-a[j+1],a[i+2]-a[j+2]],l=Math.hypot(...d);
        if(l>=0.125)continue;
        if(i<j)pairs++;
        for(let k=0;k<3;k++)v[k]+=d[k]/l*(0.125-l)*32/60;
      }
      for(let k=0;k<3;k++)error=Math.max(error,Math.abs(b[i+4+k]-v[k]));
    }
    return {pairs,error};
  });
  assert.ok(x.pairs>50);assert.ok(x.error<1e-5,JSON.stringify(x));
  console.log('02.05',JSON.stringify(x));
});

test('02.07 four historical samples follow the authored curve after rewind',async t=>{
  const x=await run(t,'02.07',async(c,w)=>{
    wl.step(9);await wl.pixels();
    const snap=await w.snapshot();
    wl.step(5);const a=await c.snapshot();w.restore(snap);wl.step(5);const b=await c.snapshot();
    const history=new Float32Array(snap.cloud.history);
    const ref=new Uint32Array(a.history),other=new Uint32Array(b.history);
    return {samples:Array.from(history.slice(0,16)),same:ref.every((w,i)=>w===other[i])};
  });
  assert.ok(x.same);
  const keep=Math.exp(-4/60/0.3);
  const trail=Array.from({length:4},()=>[2,0,0]);
  for(let k=1;k<=8;k++){
    const t=k*4/60;
    let point=[2*Math.cos(t),1.7*Math.sin(t),Math.sin(2*t)];
    for(let i=0;i<4;i++)point=trail[i]=point.map((v,j)=>v*(1-keep)+trail[i][j]*keep);
  }
  for(let i=0;i<4;i++)for(let j=0;j<3;j++)
    assert.ok(Math.abs(x.samples[4*i+j]-trail[i][j])<1e-5,JSON.stringify(x));
});

test('02.08 density and distance cull draw candidates without reducing simulation slots',async t=>{
  const x=await run(t,'02.08',async c=>{
    wl.step(2);await wl.pixels();
    const q=await c.query(),d=c.stats.drawn,last=await c.track(1024);
    c.select(1024);await wl.pixels();const picked=await c.query();
    return {total:q.total,nearOnly:q.hits.every(h=>h.id%2===1),d,last,retained:picked.total,
      found:picked.hits.some(h=>h.id===1024),count:c.stats.count};
  });
  assert.equal(x.count,1024);assert.equal(x.d,768);assert.equal(x.total,384);
  assert.ok(x.nearOnly&&x.found);assert.equal(x.retained,385);assert.ok(x.last.age>0);
});
