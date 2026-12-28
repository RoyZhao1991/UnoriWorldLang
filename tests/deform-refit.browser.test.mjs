// Both pages embed the very same portable program. Only the previous
// renderer rebuilds its CPU partition on every change of placement.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {webPage} from '../src/web.mjs';
import {validate} from '../verify/index.mjs';
import {mem,ROOT,src} from './util.mjs';
import {digest,openPages} from './scatter-beam.mjs';
import {replay} from './beam-cost.mjs';
import {linearFrame,checkLinear} from './ray-linear.mjs';

const options={portable:true,verify:validate};
const width=320,height=180;
const key=async(p,k)=>{await p.key(k,true);await p.key(k,false);};
const image=r=>[r.hdr,r.rgba];
const counters=({rayBuilds,rayReuses,rayPartitions,rayRefits,rayVertexPasses,rayCacheBytes})=>
  ({rayBuilds,rayReuses,rayPartitions,rayRefits,rayVertexPasses,rayCacheBytes});

async function compare(t,name,c,source,visit){
  assert.ok(c.proof.ok&&c.meta.rayDeform);
  const pages={previous:webPage(c,undefined,{deformRefit:false}),current:webPage(c)};
  const hashes={previous:digest(pages.previous),current:digest(pages.current)};
  assert.notEqual(hashes.previous,hashes.current);
  await openPages(width,pages,async open=>{
    const one=async(p,version)=>{
      const adapter=await p.ev('wl.world.metrics().adapter');
      assert.equal(adapter.fallback,false);
      const rows=await visit(p,version);
      for(const r of rows){
        for(const hash of image(r))assert.match(hash,/^[0-9a-f]{64}$/);
        assert.equal(r.rayBuilds,r.rayReuses+r.rayPartitions);
        assert.ok(r.rayRefits>0&&r.rayVertexPasses>=r.rayRefits);
        if(version==='previous'){
          assert.equal(r.rayReuses,0);
          assert.equal(r.rayCacheBytes,0);
        }else assert.ok(r.rayCacheBytes>0);
      }
      return {rows,adapter};
    };
    const a=await open('previous',p=>one(p,'previous'));
    const b=await open('current',p=>one(p,'current'));
    assert.deepEqual(b.adapter,a.adapter);
    assert.equal(a.rows.length,b.rows.length);
    const frames=b.rows.map((r,i)=>{
      const old=a.rows[i];
      const {rayReuses,rayPartitions,rayCacheBytes,...common}=r;
      const {rayReuses:unused,rayPartitions:partitions,rayCacheBytes:bytes,...baseline}=old;
      assert.deepEqual(common,baseline,name+' frame '+i);
      return {...common,previous:{rayReuses:unused,rayPartitions:partitions,rayCacheBytes:bytes},
        current:{rayReuses,rayPartitions,rayCacheBytes}};
    });
    assert.ok(b.rows.at(-1).rayReuses>0);
    assert.ok(b.rows.at(-1).rayPartitions<a.rows.at(-1).rayPartitions);
    t.diagnostic(JSON.stringify({name,width,height,source:digest(source),wasm:digest(c.wasm),
      pages:hashes,adapter:b.adapter,previous:counters(a.rows.at(-1)),current:counters(b.rows.at(-1)),frames}));
  });
}

// Inspect the authored body and both wings of each bird. A still camera
// and a changing clock alone would not establish any change in placement.
function headlandState(){
  const {meta,i32,f32}=wl.prog;
  const base=meta.layout.insts.addr>>2;
  const flock=new Map();
  for(let i=meta.nStatic;i<meta.nStatic+wl.stats().dynamic;i++){
    const offset=base+16*i,batch=meta.batches[i32[offset+3]];
    if(meta.materials[batch.mat].name!=='Petrel')continue;
    const x=f32[offset];
    flock.set(x,(flock.get(x)??0)+1);
  }
  const {rayTriangles,rayBuilds,rayReuses,rayPartitions,rayRefits,rayVertexPasses,rayCacheBytes}=wl.world.cinema.stats;
  return {frame:wl.state('main.frame'),active:!!wl.state('main.active'),light:!!wl.state('main.lightOn'),
    strikes:wl.state('main.strikes'),flock:[...flock],rayTriangles,rayBuilds,rayReuses,rayPartitions,
    rayRefits,rayVertexPasses,rayCacheBytes};
}
const actions=new Map([
  [0,['KeyR','Space','KeyH']],[2,['KeyB']],[3,['KeyB']],[7,['KeyC']],[8,['Space']],
  [16,['KeyB']],[22,['KeyB']],[26,['Space']],[27,['KeyW']],[28,['KeyW']],[29,['Space']],
  [31,['KeyR','Space','KeyH']]
]);
const drops=[['mousePressed',160,130],['mouseMoved',190,135],['mouseReleased',190,135]];

test('07.03 Headland refits animated waves and six birds across pauses, splashes and beacon topology changes',async t=>{
  const file=join(ROOT,'examples/breakwater/main.wl');
  const c=compile(file,options);
  assert.ok(c.meta.rayDeep&&c.meta.rayDeform.positionFields.length);
  await compare(t,'breakwater',c,readFileSync(file),async(p,version)=>{
    const rows=[];
    let frame=0;
    for(let i=0;i<32;i++){
      const keys=actions.get(i)??[],drop=drops[i-4];
      for(const code of keys)await key(p,code);
      if(drop){
        await p.mouse(...drop,{button:'left',buttons:i===6?0:1});
        await p.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))');
      }
      const ticks=i===1?9:i===30?37:1;
      const shot=await p.ev('('+replay+')('+ticks+',320,180)',60000);
      const {flock,...state}=await p.ev('('+headlandState+')()');
      const active=(i>=8&&i<26)||i===29||i===30;
      if(i===31)frame=0;
      if(active)frame+=ticks;
      assert.deepEqual([state.frame,state.active,state.light,state.strikes],
        [frame,active,i!==2&&(i<16||i>=22),i===4?1:i===5||i===6?2:0]);
      assert.equal(state.rayTriangles,state.light?12906:12904);
      assert.equal(flock.length,6);
      for(const [x,parts] of flock){
        assert.equal(parts,3);
        const expected=52*(.486+.036*frame/60+.028*flock.findIndex(v=>v[0]===x)-.5);
        assert.ok(Math.abs(x-expected)<.00002);
      }
      const row={...state,...shot,ticks,keys,drop:drop??null,birds:flock.map(([x])=>x)};
      const prior=rows.at(-1);
      if(prior){
        if(state.light!==prior.light){
          assert.equal(row.rayPartitions,prior.rayPartitions+1);
          assert.equal(row.rayReuses,prior.rayReuses);
        }
        if(active){
          assert.equal(row.rayRefits,prior.rayRefits+1);
          assert.equal(row.rayBuilds,prior.rayBuilds+1);
          assert.ok(row.birds.every((x,j)=>x!==prior.birds[j]));
          assert.notEqual(shot.hdr,prior.hdr);
        }
        if(i===4||i===5){
          assert.equal(row.rayBuilds,prior.rayBuilds);
          assert.equal(row.rayRefits,prior.rayRefits+1);
          assert.notEqual(shot.hdr,prior.hdr);
        }
      }
      rows.push(row);
    }
    for(const i of [1,3,7,31])assert.deepEqual(image(rows[i]),image(rows[0]));
    for(const [a,b] of [[5,6],[25,26],[25,28]])assert.deepEqual(image(rows[a]),image(rows[b]));
    for(const i of [2,4,27])assert.notDeepEqual(image(rows[i]),image(rows[i-1]));
    if(version==='current')assert.ok(rows.at(-1).rayReuses>=16);
    return rows;
  });
});

// Two 64-triangle cards share indices. Their materials differ in whether
// they displace the mesh. A swap retains the face count, but changes which
// ancestors of the CPU tree have to be updated by the GPU.
const cards=`use s from "std/stock"
program "Moving charts" {tick_rate:60hz,aspect:1.7777778}
universe {adaptive:false}
cinema {reflection:1.0,rayMaterials:true,rayTriangles:130,curve:"linear"}
input swap:bool=false
input translation:f32=0.0
input shift:f32=0.0
input shade:f32=0.0
uniform offset:f32=0.0
mesh Grid {
  displaced(0.5,0.5)
  for j in 0..5{
    for i in 0..9{
      let u=f32(i)/8.0
      let v=f32(j)/4.0
      let k=vert_full(vec3(u-0.5,v-0.5,0.0),vec3(0.0,0.0,1.0),vec2(u,1.0-v))
      if i>0 && j>0 {quad(k-10,k-9,k,k-1)}
    }
  }
  seal()
}
material Red {
  displace(v){return vec3(offset,0.0,0.0)}
  varying(v){return vec4(v.uv,0.5+0.09375*v.world.x+v.tint.x,1.0)}
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:f.attr.xyz}}
}
material Blue {
  varying(v){return vec4(1.0-v.uv.x,v.uv.y,0.5+0.125*v.world.y+v.tint.y,1.0)}
  surface(f){return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:f.attr.xyz}}
}
material Mirror {surface(f){return Surface{normal:f.normal,metal:1.0,rough:0.0,albedo:vec3(1.0)}}}
sky(_d){return vec3(0.0)}
world {place s.Panel with Mirror at transform(vec3(0.0),NO_ROTATION,vec3(3.6,2.1,1.0)) radiance vec3(0.0)}
on view(_a){
  offset=shift
  camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0),fov:0.927295218}
  sun{dir:vec3(0.0,0.0,1.0),color:vec3(0.0),ambient:0.0}
  grade{bloom:0.0,vignette:0.0}
  let back=quat(0.0,1.0,0.0,0.0)
  let left=transform(vec3(-1.5,translation,3.004),back,vec3(2.0))
  let right=transform(vec3(1.5,-translation,3.004),back,vec3(2.0))
  if swap {
    draw Grid with Blue at left tint vec4(shade)
    draw Grid with Red at right tint vec4(shade)
  } else {
    draw Grid with Red at left tint vec4(shade)
    draw Grid with Blue at right tint vec4(shade)
  }
}`;
function chart(x,y,{swap,translation,shift,shade}){
  const px=(x-159.5)/36,py=(89.5-y)/36;
  const left=px<0,red=left!==swap;
  const dx=px-(left?-1.5:1.5)-(red?shift:0),dy=py-(left?translation:-translation);
  if(Math.abs(dx)>1||Math.abs(dy)>1)return [0,0,0];
  return [.5+(red?-.5:.5)*dx,.5-.5*dy,.5+shade+(red?.09375*px:.125*py)];
}

test('07.03 equal-size material swaps refresh 40-word face records, transforms and displaced varyings',async t=>{
  const c=compile(mem,{...options,...src(cards)});
  assert.ok(c.meta.rayDeform.varying);
  assert.equal(c.meta.rayDeform.displaced.length,1);
  const start={swap:false,translation:0,shift:0,shade:0};
  const sequence=[start,{translation:.25},{shift:.25},{shade:.125},{swap:true},
    {translation:-.25},{shift:-.25},{swap:false},start];
  await compare(t,'charts',c,cards,async(p,version)=>{
    const rows=[];
    let state;
    for(const [i,patch] of sequence.entries()){
      state={...state,...patch};
      await p.ev('wl.io.write('+JSON.stringify(state)+');wl.step(1)');
      const frame=await linearFrame(p,[0,0,width,height]);
      const {rayTriangles,...stats}=await p.ev('wl.world.cinema.stats');
      const hashes={hdr:digest(new Float32Array(frame.hdr)),rgba:digest(frame.rgba)};
      if(version==='current')checkLinear(t,frame,(x,y)=>chart(x,y,state),{kind:'cards',i,...state,...hashes},width*height*3);
      const row={...state,...hashes,rayTriangles,...counters(stats)};
      assert.equal(rayTriangles,130);
      if(i){
        const previous=rows.at(-1);
        assert.notEqual(row.hdr,previous.hdr);
        assert.equal(row.rayRefits,previous.rayRefits+1);
        if(version==='current'){
          const changed=row.swap!==previous.swap;
          const placement=changed||row.translation!==previous.translation||row.shade!==previous.shade;
          assert.equal(row.rayPartitions,previous.rayPartitions+Number(changed));
          assert.equal(row.rayReuses,previous.rayReuses+Number(placement&&!changed));
        }
      }
      rows.push(row);
    }
    assert.deepEqual(image(rows[0]),image(rows.at(-1)));
    return rows;
  });
});
