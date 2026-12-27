import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {ROOT,build} from './util.mjs';

const pitch=5/128,width=65,height=33,layers=9;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];

// These two OBJ assets are extrusions. Extract their planar contours from
// the wall faces, bypassing the cap triangulation and WL's +Z ray test.
function prism(id){
  const vertices=[],welded=new Set(),edges=new Map(),walls=new Map(),levels=new Set();
  const file=join(ROOT,'examples/imported/mesh'+id+'.obj');
  let volume=0,faces=0;
  for(const line of readFileSync(file,'utf8').split(/\r?\n/)){
    const [kind,...items]=line.split(/\s+/);
    if(kind==='v'){
      const [x,y,z]=items.map(Number);
      const p=id?[x,-1.125*z,.6875*y]:[4.25*x,2*y,2*z];
      vertices.push(p);welded.add(String(p));levels.add(p[2]);
    }
    if(kind!=='f')continue;
    const tri=items.map(s=>vertices[parseInt(s)-1]);
    assert.equal(tri.length,3);
    faces++;
    volume+=dot(tri[0],cross(tri[1],tri[2]))/6;
    for(let i=0;i<3;i++){
      const edge=[tri[i],tri[(i+1)%3]].map(String).sort().join('/');
      edges.set(edge,(edges.get(edge)??0)+1);
    }
    const xy=new Map(tri.map(([x,y])=>[x+','+y,[x,y]]));
    if(xy.size===2)walls.set([...xy.keys()].sort().join('/'),[...xy.values()]);
  }
  assert.equal(levels.size,2);
  assert.ok([...edges.values()].every(n=>n===2));
  assert.equal(welded.size-edges.size+faces,id?-2:2);
  const half=Math.max(...levels);
  assert.equal(Math.min(...levels),-half);
  // Winding-independent horizontal scanline parity in the wall outline,
  // combined with exact distance to a planar segment and a closed slab.
  function distance(x,y,z){
    let inside=false,nearest=Infinity;
    for(const [[ax,ay],[bx,by]] of walls.values()){
      const dx=bx-ax,dy=by-ay;
      const t=Math.min(1,Math.max(0,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
      nearest=Math.min(nearest,Math.hypot(x-ax-t*dx,y-ay-t*dy));
      if((ay>y)!==(by>y)&&x<ax+dx*(y-ay)/dy)inside=!inside;
    }
    const q=inside?-nearest:nearest,r=Math.abs(z)-half;
    return Math.min(0,Math.max(q,r))+Math.hypot(Math.max(q,0),Math.max(r,0));
  }
  return {distance,volume:Math.abs(volume)};
}

test('04.04 two OBJ meshes bake directly into the vertex field, all nodes agree with independent extrusions',t=>{
  const c=compile(join(ROOT,'acceptance/04/04.04-mesh.wl'),{portable:true,verify:validate});
  assert.ok(c.proof.ok);
  assert.equal(c.meta.fields.length,1);
  assert.match(c.wgsl,/grid_sample\(0u,65u,513u,/);
  const [data]=c.meta.fields;
  assert.equal(data.words,65*513*4);
  const p=instantiate(c),start=performance.now();
  p.init();
  const initMs=performance.now()-start;
  const api=ports(p).api;
  assert.equal(api.read().ready,true);
  const values=p.f32.subarray(data.addr>>2,(data.addr>>2)+data.words);
  const references=[prism(0),prism(1)];
  const worst=[0,0];
  let boundary=Infinity;
  for(let z=0;z<layers;z++)for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const k=4*(x+width*(y+height*z));
    for(let ch=0;ch<2;ch++){
      const d=values[k+ch],expected=references[ch].distance((x-32)*pitch,(y-16)*pitch,(z-4)*pitch);
      worst[ch]=Math.max(worst[ch],Math.abs(d-expected));
      assert.equal(d<0,expected<0,'wrong sign at '+[x,y,z,ch,d,expected]);
      if(!x||!y||!z||x===64||y===32||z===8)boundary=Math.min(boundary,d);
    }
    assert.equal(values[k+2],0);
    assert.equal(values[k+3],0);
  }
  assert.ok(values.subarray(4*width*height*layers).every(x=>x===0));
  t.diagnostic(JSON.stringify({initMs,nodesPerMesh:width*height*layers,worst,boundary}));
  assert.ok(worst.every(e=>e<1e-6));
  assert.ok(boundary>pitch);
  const initial=values.slice();
  for(const phase of [0,.5,1]){
    api.write({phase});p.tick();p.view(0,640,360);
    assert.deepEqual(values,initial,'view or tick rewrote the baked field');
  }
});

function inspect(data){
  const vertices=new Map(),edges=new Map(),links=[],parents=[];
  let volume=0;
  function root(i){while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;}
  function index(p){
    const key=String(p);
    if(!vertices.has(key)){
      parents.push(vertices.size);links.push(new Map());vertices.set(key,vertices.size);
    }
    return vertices.get(key);
  }
  for(let i=0;i<data.length;i+=9){
    const [a,b,c]=[0,3,6].map(j=>[data[i+j],data[i+j+1],data[i+j+2]]);
    const n=cross(sub(b,a),sub(c,a));
    assert.ok(dot(n,n)>0,'invalid or zero area');
    volume+=dot(n,a)/6;
    const ids=[index(a),index(b),index(c)];
    for(let j=0;j<3;j++){
      const u=ids[j],v=ids[(j+1)%3],w=ids[(j+2)%3];
      links[u].set(v,w);parents[root(u)]=root(v);
      const k=Math.min(u,v)*data.length+Math.max(u,v);
      if(edges.has(k)){
        assert.equal(edges.get(k),v,'winding or incidence');
        edges.set(k,-1);
      }else edges.set(k,u);
    }
  }
  assert.ok([...edges.values()].every(x=>x===-1),'unpaired boundary');
  assert.equal(new Set(parents.map((_,i)=>root(i))).size,1);
  for(const link of links){
    const first=link.keys().next().value;
    let v=first,size=0;
    do{v=link.get(v);size++;}while(v!==first&&size<=link.size);
    assert.equal(size,link.size,'non-manifold vertex');
  }
  const triangles=data.length/9,euler=vertices.size-edges.size+triangles;
  return {volume,triangles,euler};
}
test('04.04 mesh fields reconstruct one closed oriented surface, from zero to two through holes',t=>{
  const c=build(`use pair from "../acceptance/04/mesh-field-pair.wl"
    input phase:f32=0.0
    state ready:bool=false
    state points:[vec3;589824]=[vec3(0.0);589824]
    state count:i32=0
    fn append(v:vec3){points[count]=v;count+=1}
    on start{ready=pair.bake()}
    on tick(_dt){
      count=0
      for i in 0..pair.TILES{
        for j in 0..6*pair.SIDE*pair.SIDE*pair.SIDE{
          let f=pair.section(i,j,phase)
          if f.faces>0{append(f.a);append(f.b);append(f.c)}
          if f.faces>1{append(f.a);append(f.c);append(f.d)}
        }
      }
    }`);
  const p=instantiate(c);p.init();
  assert.ok(p.state('main.ready'));
  const api=ports(p).api,offset=c.meta.state['main.points'].addr>>2;
  // Closest grid column to a hole axis. At its centre the mixed
  // signed distance changes sign and the blind recess breaks through.
  const a=prism(0).distance(24*pitch,0,0),b=prism(1).distance(24*pitch,0,0);
  const critical=a/(a-b);
  assert.ok(critical>.625&&critical<.75);
  for(const phase of [0,.25,.5,.625,critical-.00001,critical+.00001,.75,1]){
    api.write({phase});p.tick();
    const result=inspect(p.f32.subarray(offset,offset+3*p.state('main.count')));
    if(phase===0||phase===1)result.relativeError=Math.abs(result.volume/prism(phase).volume-1);
    t.diagnostic(JSON.stringify({phase,...result}));
    assert.ok(result.volume>0);
    assert.equal(result.euler,phase<critical?2:-2);
    if(phase===0||phase===1)assert.ok(result.relativeError<.015);
  }
});

test('std/meshfield handles projected shared edges, an exact four-face vertex, reversed order and degenerate faces',()=>{
  const c=build(`use g from "std/meshfield" with {NX:12,NY:12,NZ:12,PITCH:0.125}
    state distances:[vec2;2197]=[vec2(0.0);2197]
    state check:vec2=vec2(0.0)
    state ok:bool=false
    fn octa(reverse:bool)->bool{
      g.begin()
      for i in 0..8{
        let j=if reverse{7-i}else{i}
        let a=vec3(if (j&1)==0{0.5}else{-0.5},0.0,0.0)
        let b=vec3(0.0,if (j&2)==0{0.5}else{-0.5},0.0)
        let c=vec3(0.0,0.0,if (j&4)==0{0.5}else{-0.5})
        if reverse{g.face(c,b,a)}else{g.face(a,b,c)}
      }
      return g.finish(reverse)
    }
    on start{
      if !octa(false) || !octa(true){return}
      g.begin()
      let a=vec3(0.0)
      let b=vec3(1.0,0.0,0.0)
      let p=vec3(0.5,2.0,0.0)
      g.face(a,a,b)
      if g.finish(false){return}
      check=vec2(g.triangle2(p,a,b,b+b),g.triangle2(p,a,a,a))
      for i in 0..2197{
        let point=vec3(f32(i%13-6),f32((i/13)%13-6),f32(i/169-6))*g.PITCH
        distances[i]=g.node(point)
      }
      ok=true
    }`);
  const p=instantiate(c);p.init();
  assert.ok(p.state('main.ok'));
  assert.deepEqual(p.state('main.check'),[4,4.25]);
  const offset=c.meta.state['main.distances'].addr>>2;
  for(let i=0;i<2197;i++){
    const q=[1,13,169].map(k=>Math.abs(Math.floor(i/k)%13-6)/8).sort((a,b)=>b-a);
    const [x,y,z]=q;
    // Euclidean projection onto the closed L1 ball of radius 0.5.
    const sum=x+y+z-.5,threshold=Math.max(x-.5,(x+y-.5)/2,sum/3);
    const expected=sum<0?sum/Math.sqrt(3):Math.hypot(...q.map(v=>Math.min(v,threshold)));
    for(let ch=0;ch<2;ch++){
      const d=p.f32[offset+2*i+ch];
      assert.ok(Math.abs(d-expected)<1e-6,'distance at '+[i,ch,d,expected]);
      assert.equal(d<0,expected<0);
    }
  }
});
