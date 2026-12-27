import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {compile} from '../src/compile.mjs';
import {instantiate} from '../wl.mjs';
import {ports} from '../runtime/ports.js';
import {validate} from '../verify/index.mjs';
import {ROOT,build} from './util.mjs';
import {field,reference,ball,major,tube,pitch} from './isosurface-reference.mjs';

// A CPU caller of the same public reconstruction routine as the vertex
// material. Pack only active triangles. No shader output or geometry mock.
function sampler(){
  const code=`use field from "../acceptance/04/reconstruction-field.wl"
    input phase:f32=0.0
    state corners:[vec4;180000]=[vec4(0.0);180000]
    state count:i32=0
    state culled:i32=0
    fn append(p:vec3,id:i32){
      corners[count]=vec4(p,f32(id))
      count+=1
    }
    on tick(_dt){
      count=0
      culled=0
      for i in 0..512{
        let origin=field.origin(i)
        let present=field.possible(origin,phase)
        for j in 0..384{
          let id=i*384+j
          let p=field.section(origin,j,phase)
          if p.faces>0{
            if !present{culled+=1}
            append(p.a,id);append(p.b,id);append(p.c,id)
          }
          if p.faces>1{append(p.a,id);append(p.c,id);append(p.d,id)}
        }
      }
    }`;
  const c=build(code,{verify:validate});
  assert.ok(c.proof.ok);
  const p=instantiate(c);
  p.init();
  const api=ports(p).api,start=c.meta.state['main.corners'].addr>>2;
  return phase=>{
    api.write({phase});p.tick();
    assert.equal(p.state('main.culled'),0,'active surface was culled');
    return p.f32.subarray(start,start+4*p.state('main.count'));
  };
}
const axes=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
function cell(id){
  const tile=Math.floor(id/384),cube=Math.floor(id%384/6);
  const origin=[0,1,2].map(k=>4*(tile>>(3*k)&7)+(cube>>(2*k)&3)-16);
  const permutation=axes[id%6];
  const nodes=[origin];
  for(const axis of permutation){
    const n=nodes.at(-1).slice();
    n[axis]++;
    nodes.push(n);
  }
  return {origin,permutation,nodes};
}
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const nodeID=([x,y,z])=>x+16+33*(y+16+33*(z+16));
const toWorld=grid=>grid.map(x=>x*pitch);
function inspect(corners,phase){
  const vertices=new Map(),edges=new Map(),links=[],parents=[],samples=new Map();
  let volume=0,worstFraction=0,borderEdges=0;
  function root(i){while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;}
  function value(n){
    const id=nodeID(n);
    if(!samples.has(id))samples.set(id,field(toWorld(n),phase));
    return samples.get(id);
  }
  for(let i=0;i<corners.length;i+=12){
    const slot=corners[i+3],{origin,permutation,nodes}=cell(slot);
    const points=[],idx=[];
    let out,support=0;
    for(let j=i;j<i+12;j+=4){
      assert.equal(corners[j+3],slot);
      const p=[corners[j],corners[j+1],corners[j+2]];
      // The only nonzero barycentric coordinates must correspond to
      // the endpoints of one open edge in this tetrahedron.
      const [a,b,c]=permutation.map(k=>p[k]/pitch-origin[k]);
      const w=[1-a,a-b,b-c,c];
      assert.ok(w.every(v=>v>=0&&v<1));
      const u=w.findIndex(v=>v>0),v=w.findLastIndex(x=>x>0);
      assert.equal(w[u]+w[v],1);
      support|=(1<<u)|(1<<v);
      const lo=nodes[u],hi=nodes[v],f=value(lo),g=value(hi);
      assert.notEqual(f<0,g<0);
      worstFraction=Math.max(worstFraction,Math.abs(w[v]-f/(f-g)));
      if(!out)out=f<0?sub(hi,lo):sub(lo,hi);
      const id=nodeID(lo)*35937+nodeID(hi);
      const prev=vertices.get(id);
      if(prev){
        assert.ok(prev.p[0]===p[0]&&prev.p[1]===p[1]&&prev.p[2]===p[2],'cracked edge');
        idx.push(prev.index);
      }else{
        const index=vertices.size;
        links.push(new Map());parents.push(index);idx.push(index);vertices.set(id,{index,p});
      }
      points.push(p);
    }
    // Positive weights on all four nodes put the face interior strictly
    // inside its own tetrahedron, disjoint from other tetrahedra.
    assert.equal(support,15);
    const [a,b,c]=points,normal=cross(sub(b,a),sub(c,a));
    assert.ok(dot(normal,out)>0,'zero area or inward winding');
    volume+=dot(a,normal)/6;
    for(let e=0;e<3;e++){
      const u=idx[e],v=idx[(e+1)%3];
      links[u].set(v,idx[(e+2)%3]);
      parents[root(u)]=root(v);
      const key=Math.min(u,v)*200000+Math.max(u,v);
      const first=edges.get(key);
      if(!first)edges.set(key,{u,v,slot,opposite:false});
      else{
        assert.ok(!first.opposite&&first.u===v&&first.v===u,'same direction or excess incidence');
        first.opposite=true;
        if(Math.floor(first.slot/384)!==Math.floor(slot/384))borderEdges++;
      }
    }
  }
  assert.ok([...edges.values()].every(e=>e.opposite),'open boundary');
  // Directed edge pairing alone cannot detect two surfaces pinched at
  // one welded point. Every vertex must have exactly one cyclic link.
  for(const link of links){
    const start=link.keys().next().value;
    let k=start,count=0;
    do{k=link.get(k);count++;}while(k!==start&&count<=link.size);
    assert.equal(count,link.size);
  }
  assert.equal(new Set(parents.map((_,i)=>root(i))).size,1);
  assert.ok(borderEdges>200);
  const faces=corners.length/12,euler=vertices.size-edges.size+faces;
  return {phase,volume,faces,euler,worstFraction,borderEdges};
}
test('04.04 finite oriented closed sections, shared tile edges, volume, and a genuine change of genus',t=>{
  const read=sampler();
  assert.ok(Math.abs(reference(0).volume-4*Math.PI*ball**3/3)<1e-6);
  assert.ok(Math.abs(reference(1).volume-2*Math.PI**2*major*tube*tube)<1e-5);
  const volumes=new Map();
  for(const phase of [0,.25,.49,.49999,.5,.50001,.51,.75,1]){
    const result=inspect(read(phase),Math.fround(phase));
    result.relativeError=Math.abs(result.volume/reference(phase).volume-1);
    t.diagnostic(JSON.stringify(result));
    assert.equal(result.euler,phase<.5?2:0);
    volumes.set(phase,result.volume);
    assert.ok(result.relativeError<.025);
    assert.ok(result.worstFraction<.0001);
  }
  assert.ok(Math.abs(volumes.get(.50001)-volumes.get(.49999))<.0001);
});
test('04.04 independent display program preserves the tetrahedral carrier under a moving camera',t=>{
  const c=compile(join(ROOT,'acceptance','04','04.04-surface.wl'),{verify:validate,portable:true});
  assert.ok(c.proof.ok);
  const p=instantiate(c);p.init();const api=ports(p).api;
  for(const phase of [0,.35,.5,.65,1]){
    api.write({phase,azimuth:phase*.5});p.tick();p.view(0,640,360);
    const s=c.meta.layout.stats.addr>>2;
    const tiles=p.i32[s]-1,triangles=p.i32[s+1]-2;
    t.diagnostic(JSON.stringify({phase,tiles,triangles}));
    assert.ok(tiles>0&&tiles<256);
    assert.equal(triangles,tiles*4**3*12);
  }
});
test('std/isosurface cuts a skew tetrahedron of either handedness in all 16 sign cases',()=>{
  const c=build(`use iso from "std/isosurface"
    input values:vec4=vec4(0.0)
    input flip:bool=false
    state a:vec3=vec3(0.0)
    state b:vec3=vec3(0.0)
    state c:vec3=vec3(0.0)
    state d:vec3=vec3(0.0)
    state faces:i32=0
    on tick(_dt){
      let u=vec3(4.0,0.0,1.0)
      let v=vec3(0.0,1.0,3.0)
      let tet=iso.Tetra{a:vec3(1.0,-1.0,0.0),b:if flip{v}else{u},
                         c:if flip{u}else{v},d:vec3(-2.0,1.0,0.0)}
      let patch=iso.cut(tet,values)
      a=patch.a
      b=patch.b
      c=patch.c
      d=patch.d
      faces=patch.faces
    }`);
  const p=instantiate(c);p.init();const api=ports(p).api;
  for(const flip of [false,true]){
    const tet=[[1,-1,0],[4,0,1],[0,1,3],[-2,1,0]];
    if(flip)[tet[1],tet[2]]=[tet[2],tet[1]];
    for(let mask=0;mask<16;mask++){
      const values=tet.map((_,i)=>(mask&(1<<i)?-1:1)*(i+1));
      api.write({flip,values});p.tick();
      const [a,b,c,d]=['a','b','c','d'].map(n=>p.state('main.'+n));
      const hits=[];
      let out;
      for(let i=0;i<4;i++)for(let j=0;j<4;j++){
        if(values[i]>=0||values[j]<0)continue;
        out=sub(tet[j],tet[i]);
        hits.push(tet[i].map((v,k)=>v+out[k]*values[i]/(values[i]-values[j])));
      }
      assert.equal(p.state('main.faces'),Math.max(0,hits.length-2));
      if(hits.length<4)assert.deepEqual(d,a);
      if(!hits.length){assert.deepEqual(b,a);assert.deepEqual(c,a);continue;}
      for(const expected of hits){
        assert.ok([a,b,c,d].some(v=>Math.hypot(...sub(v,expected))<.0001));
      }
      assert.ok(dot(cross(sub(b,a),sub(c,a)),out)>0);
      if(hits.length===4)assert.ok(dot(cross(sub(c,a),sub(d,a)),out)>0);
    }
  }
});
