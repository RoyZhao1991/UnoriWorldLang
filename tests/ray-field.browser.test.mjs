import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {png} from '../src/image.mjs';
import {harness} from './compute-harness.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const file=new URL('../acceptance/07/mirror-field.wl',import.meta.url);
const sha=b=>createHash('sha256').update(b).digest('hex');
const clamp=x=>Math.max(0,Math.min(1,x));
// Independent bilinear reconstruction in double precision. Width and height
// deliberately differ between grids. The image includes all clamped edges.
function reference(stage){
  const dye=[[.2,.7,0],[0,0,0],[.1,0,.6],[0,0,0],stage>=1?[.66,.1,.25]:[.1,.5,.3],[0,0,0]];
  const film=[[.17],[0],[0],[stage>=2?.07:.84]];
  const back=[[.82,.22,.14],[.24,.62,.94],[.91,.28,.11],[.08,.19,.22],[.43,.75,.08],stage>=3?[.94,.65,.01]:[.36,.11,.88]];
  return (x,y)=>{
    const dx=(x-159.5)/450,dy=(89.5-y)/450;
    const grid=(data,w,z,k)=>{
      const h=data.length/w;
      const a=clamp(.5+k*(z+1.996)*dx)*(w-1);
      const b=clamp(.5+k*(z+1.996)*dy)*(h-1);
      const i=Math.min(w-2,Math.floor(a)),j=Math.min(h-2,Math.floor(b));
      const u=a-i,v=b-j,n=j*w+i;
      return data[0].map((_,c)=>
        (1-u)*(1-v)*data[n][c]+u*(1-v)*data[n+1][c]+(1-u)*v*data[n+w][c]+u*v*data[n+w+1][c]);
    };
    const rgb=grid(back,2,8,.24),alpha=grid(film,2,7,.28)[0];
    const loss=grid(dye,3,4,.48),distance=2*Math.hypot(1,dx,dy);
    return rgb.map((c,k)=>Math.exp(-loss[k]*distance)*(c*(1-alpha)+[.18,.72,.39][k]*alpha));
  };
}

async function checkMemory(t,p,bytes){
  const stats=await p.ev('wl.world.metrics()');
  assert.equal(stats.bytes.fields,bytes);
  assert.equal(stats.gpuKnownBytes,Object.values(stats.bytes).reduce((x,y)=>x+y,0));
  assert.equal(stats.bytes.storage,stats.compute?.bytes??0);
  t.diagnostic(JSON.stringify({gpuKnownBytes:stats.gpuKnownBytes,bytes:stats.bytes}));
}

test('07.03 dynamic grids drive reflected absorption, opacity and emission without duplicate uploads',async t=>{
  const run=await harness(t);
  await run(file,async p=>{
    await p.settle();
    await checkMemory(t,p,256);
    const read=async (stage,label)=>{
      const f=await linearFrame(p,[0,0,320,180]);
      const rgba=sha(f.rgba),hdr=sha(new Float32Array(f.hdr));
      const stats=await p.ev('wl.world.cinema.stats');
      assert.equal(stats.rayTriangles,18);
      assert.deepEqual(await p.ev('[wl.lost,wl.trap,wl.renderer.errors]'),[0,null,[]]);
      checkLinear(t,f,reference(stage),{stage,label,rgba,hdr},320*180*3);
      return {rgba,hdr,builds:stats.rayBuilds};
    };
    const key=async code=>{await p.key(code,true);await p.key(code,false);await p.ev('wl.step(1)');};
    const initial=await read(0,'start');
    await p.ev(`window.transfers=[];window.original=GPUQueue.prototype.writeBuffer;
      GPUQueue.prototype.writeBuffer=function(buffer,offset,source,from,size){
        if(buffer.size===256 && (buffer.usage&GPUBufferUsage.STORAGE)){
          transfers.push([offset,size*source.BYTES_PER_ELEMENT]);
        }
        return original.apply(this,arguments);
      };true`);
    let saved;
    for(let i=1;i<=3;i++){
      await key('Digit'+i);
      const changed=await read(i,'key');
      assert.notEqual(changed.hdr,initial.hdr);
      assert.equal(changed.builds,initial.builds);
      if(i===1){
        saved=changed;
        await p.ev('wl.world.snapshot().then(s=>{window.frame1=s;})');
      }
    }
    const transfers=await p.ev('GPUQueue.prototype.writeBuffer=original;transfers');
    t.diagnostic(JSON.stringify({transfers}));
    assert.deepEqual(transfers,[[64,12],[156,4],[240,12]]);
    await p.ev('wl.world.restore(frame1);wl.frame(0)');
    // Restore intentionally invalidates the placement hierarchy once.
    assert.deepEqual(await read(1,'restore'),{...saved,builds:saved.builds+1});
    await key('KeyR');
    assert.deepEqual(await read(0,'reset'),{...initial,builds:initial.builds+1});
  });
});


const moving=readFileSync(new URL('../acceptance/07/displaced-reflection.wl',import.meta.url),'utf8')
  .replace(/uniform move:[\s\S]*?mesh Card/, `input bias:f32=0.0
state shift:[vec4;4]=[vec4(0.0);4]
state tint:[vec4;4]=[vec4(0.0);4]
state scale:[vec4;6]=[vec4(1.0);6]
on tick(_dt){
  for i in 0..4{
    let dy=if i<2 {0.5} else {-0.5}
    shift[i]=vec4(offset+dy*shear,0.0,0.0,0.0)
    tint[i].y=bias
  }
  scale[5].x=gain
}
mesh Card`)
  .replace('fn slide(p:vec3)->f32 {return move+p.y*tilt}',`fn readShift(uv:vec2)->f32{return sample_field(shift,2,uv).x}
fn slide(v:Vertex)->f32{return readShift(v.uv)}`)
  .replace('slide(v.local)','slide(v)')
  .replace('0.2*v.world.x','0.2*v.world.x+sample_field(tint,2,v.uv).y')
  .replace('f.attr.xyz*exposure','f.attr.xyz*sample_field(scale,3,vec2(1.0)).x')
  .replace(/  move=clamp[\s\S]*$/,'}');
function card({offset,shear,gain,bias}){
  return (x,y)=>{
    const px=(x-159.5)*6.996/180,py=(89.5-y)*6.996/180;
    const u=.5+(offset-1.25+shear*py/1.36-px)/.76,v=.5-py/1.36;
    const margin=Math.min(u,1-u,v,1-v);
    if(Math.abs(margin)<.01)return;
    return margin>0?[u*gain,v*gain,(.5+.2*px+bias)*gain]:[0,0,0];
  };
}
for(const segments of [1,2])test('07.03 field-only vertex motion, independent varyings and partial refits ('+segments+')',async t=>{
  const run=await harness(t);
  const source=moving.replace('cinema {','cinema {reflectionBounces:'+segments+',');
  await run({source},async p=>{
    await p.settle();
    await checkMemory(t,p,224);
    let initial,prior;
    for(const [offset,shear,bias,gain,change] of [
      [0,0,0,1,'init'],[2.5,.5,0,1,'move'],[2.5,.5,.0625,1,'vary'],
      [2.5,.5,.0625,.25,'glow'],[2.5,.5,.0625,.25,'same'],
      [.75,-.4,0,.5,'move'],[0,0,0,1,'move']]){
      const inputs={offset,shear,bias,gain};
      await p.ev('wl.io.write('+JSON.stringify(inputs)+');wl.step(1)');
      const frame=await linearFrame(p,[104,66,216,114]);
      const {rayBuilds,rayRefits,rayVertexPasses}=await p.ev('wl.world.cinema.stats');
      assert.deepEqual(await p.ev('[wl.lost,wl.trap,wl.renderer.errors,wl.stats().views[0].instances]'),[0,null,[],1]);
      const hashes={rgba:sha(frame.rgba),hdr:sha(new Float32Array(frame.hdr))};
      checkLinear(t,frame,card(inputs),{segments,change,...inputs,...hashes,rayBuilds,rayRefits,rayVertexPasses},15500);
      if(!prior){
        assert.ok(rayRefits>0);
        initial=hashes;
      }else{
        assert.equal(rayBuilds,prior.rayBuilds);
        assert.equal(rayRefits,prior.rayRefits+Number(change==='move'));
        assert.equal(rayVertexPasses,prior.rayVertexPasses+Number(change==='move'||change==='vary'));
        if(change==='same')assert.deepEqual(hashes,prior.hashes);
        else assert.notEqual(hashes.hdr,prior.hashes.hdr);
      }
      prior={hashes,rayBuilds,rayRefits,rayVertexPasses};
    }
    assert.deepEqual(prior.hashes,initial);
  });
});

test('07.03 release combines six primary storage inputs, rayEnvironment and a shared field pool',async t=>{
  const run=await harness(t);
  const names=Array.from({length:6},(_,i)=>'g'+i);
  const buffers=names.map(g=>'storage '+g+':[vec4;4]\ncompute seed'+g+'(i) start -> '+g+' {return vec4(0.0)}').join('\n');
  const source=readFileSync(file,'utf8')
    .replace('material Mirror',buffers+'\nmaterial Mirror')
    .replace('metal:1.0','glow:'+names.map(g=>g+'[0].xyz').join('+')+',metal:1.0')
    .replace('cinema {','cinema {rayEnvironment:true,');
  await run({source},async p=>{
    assert.ok(await p.ev('!wl.prog'));
    await checkMemory(t,p,256);
    for(const stage of [0,1]){
      if(stage){
        await p.key('Digit1',true);await p.key('Digit1',false);
        await new Promise(resolve=>setTimeout(resolve,130));
      }
      const f=await linearFrame(p,[0,0,320,180],png(await p.shot()).rgba);
      checkLinear(t,f,reference(stage),{stage,release:true},320*180*3);
    }
  },true);
});

// At depth two the second folding mirror is shaded immediately. At depth
// three the outgoing ray misses and the same hit is replayed with a lamp.
test('07.03 folded secondary rays replay the same grid coordinates and local light',async t=>{
  const run=await harness(t);
  const chain=readFileSync(new URL('../acceptance/07/mirror-chain.wl',import.meta.url),'utf8')
    .replace('0.88,0.74,0.96','1.0,1.0,1.0')
    .replace('0.92,0.96,0.71','1.0,1.0,1.0')
    .replace('material Return {',`state inks:[vec4;4]=[vec4(0.0);4]
input recolor:bool=false
on start {
  inks[0]=vec4(0.1,0.15,0.2,1.0)
  inks[1]=vec4(0.6,0.15,0.2,1.0)
  inks[2]=vec4(0.1,0.7,0.2,1.0)
  inks[3]=vec4(0.6,0.7,0.2,1.0)
}
on tick(_dt){inks[3].z=if recolor {0.8} else {0.2}}
material Return {`)
    .replace('vec3(0.27,0.06,0.025)','sample_field(inks,2,vec2(0.5+0.3*(f.world.z-5.0),f.uv.y)).xyz')
    .replace('  strength=gain',`  light{at:vec3(4.08,0.1,7.0),color:vec3(0.018,0.012,0.009)*gain,size:0.8,radius:3.5}
  strength=gain`);
  const rect=[145,78,175,102],direct=[];
  for(const cap of [2,3]){
    const source=chain.replace('reflectionBounces:3','reflectionBounces:'+cap);
    await run({source},async p=>{
      assert.ok(await p.ev('wl.prog.meta.rayDeferred'));
      for(const [gain,recolor] of [[0,false],[0,true],[1,true]]){
        const input={animate:false,hide:true,fold:true,gain,recolor};
        await p.ev('wl.io.write('+JSON.stringify(input)+');wl.step(1)');
        const image=await linearFrame(p,rect);
        if(!gain){
          checkLinear(t,image,(x,y)=>{
            const u=(x-159.5)/480,v=(89.5-y)/480,L=10.996/(1-u);
            const a=.5+.3*L*u,b=.5-L*v/2.4;
            return [.1+.5*a,.15+.55*b,.2+(recolor?.6*a*b:0)];
          },{cap,gain,recolor},2160);
        }
        const i=Number(gain)+Number(recolor);
        if(cap===2){
          direct.push(image);
          if(gain)assert.ok(image.hdr.filter((x,j)=>x>direct[1].hdr[j]+.01).length>100);
        }else{
          assert.deepEqual(image.hdr,direct[i].hdr);
          for(let y=78;y<102;y++){
            const start=(320*y+145)*4;
            assert.deepEqual(image.rgba.subarray(start,start+120),direct[i].rgba.subarray(start,start+120));
          }
          t.diagnostic(JSON.stringify({cap,gain,recolor,matchedChannels:image.hdr.length}));
        }
      }
    });
  }
});
