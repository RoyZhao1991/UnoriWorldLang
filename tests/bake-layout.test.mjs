import test from 'node:test';
import assert from 'node:assert/strict';
import {expandRegions,placementBounds,orderPlacements} from '../src/bake-layout.mjs';

test('baked region copies preserve word patterns, source order and ray association through BVH reorder',()=>{
  const n=7;
  const words=Int32Array.from({length:n*16},(_,k)=>k*0x14532);
  const colors=Int32Array.from({length:n*4},(_,k)=>k*0x191f23);
  const batches=[3,4,5,1,0,4,3];
  batches.forEach((batch,i)=>words[16*i+3]=batch);
  words[4]=-2147483648;words[7]=0x7f800003;colors[0]=0x7ffabcd1;
  const original=words.slice(),ray=colors.slice();
  const noRegions=expandRegions(words,colors,new Map([[7,[8,9]]]));
  assert.equal(noRegions.words,words);
  assert.equal(noRegions.colors,colors);
  const expanded=expandRegions(words,colors,new Map([[3,[8,10]],[4,[6]]]));
  const items=batches.map((b,i)=>[i,b]).concat([[0,8],[0,10],[1,6],[5,6],[6,8],[6,10]]);
  const order=items.map((_,j)=>j*7%items.length);
  const spheres=items.map((_,j)=>[j,-j,0,j/2]);
  const boxes=items.map((_,j)=>[j/4,j,j*2]);
  const result=orderPlacements(expanded,order,spheres,boxes);
  assert.equal(result.inst.length,items.length*16);
  for(const [i,o] of order.entries()){
    const [j,b]=items[o],row=original.slice(16*j,16*j+16);
    row[3]=b;
    assert.deepEqual(result.inst.slice(i*16,i*16+16),row);
    assert.deepEqual(result.rays.slice(i*4,i*4+4),ray.slice(j*4,j*4+4));
    assert.deepEqual([...result.bounds.slice(i*4,i*4+4)],spheres[o]);
    assert.deepEqual([...result.half.slice(i*3,i*3+3)],boxes[o]);
  }
  assert.deepEqual(words,original);
  assert.deepEqual(colors,ray);
  const plain=expandRegions(words,undefined,new Map([[3,[8]]]));
  assert.equal(plain.words.length,16*(n+2));
  assert.equal(plain.colors,undefined);
});

const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
function rotate(q,v){
  const t=cross(q,v).map(x=>2*x),u=cross(q,t);
  return v.map((x,i)=>x+q[3]*t[i]+u[i]);
}
test('placement bounds agree exactly with independent per-object calculations across mixed mesh and material runs',()=>{
  const n=2048,buf=new Int32Array(n*16+9),words=buf.subarray(3,3+n*16);
  const f=new Float32Array(buf.buffer,words.byteOffset,words.length);
  const meshes=[{half:[1.1,2.4,.75],r:{pad:.13}},{half:[1.6,.4,.55],r:{pad:.37}}];
  const sphere=Float32Array.of(1,2,-3,3.25,-1,.125,.2,2);
  const batches=[{mesh:0,mat:0},{mesh:0,mat:1},{mesh:1,mat:1},{mesh:1,mat:2}];
  const materials=[{},{medium:true,displace:true},{displace:true}];
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  const expected={spheres:[],extents:[],fixedCasters:false};
  for(let j=0;j<n;j++){
    const b=j%9===8?3:j%9===7?2:j%2,t=(j>>3)*.25,o=j*16;
    const s=(j>>4)%2?-1:1;
    f.set([j-10,Math.cos(j),-j*2,0,0,Math.sin(t),0,Math.cos(t),s,j%4===3?.75:1,-.2,0,1,0,0,1],o);
    words[o+3]=b;
    const {mesh,mat}=batches[b],{half,r}=meshes[mesh];
    const q=f.slice(o+4,o+8),scale=f.slice(o+8,o+11),factor=Math.max(...scale.map(Math.abs));
    const p=rotate(q,[0,1,2].map(k=>sphere[4*mesh+k]*scale[k]));
    const rad=sphere[mesh*4+3]*factor,mid=p.map((x,k)=>x+f[o+k]);
    const h=[0,0,0];
    for(let k=0;k<3;k++){
      const a=[0,0,0];a[k]=half[k]*scale[k];
      rotate(q,a).forEach((v,i)=>h[i]+=Math.abs(v));
    }
    expected.spheres.push([...mid,rad]);
    expected.extents.push(h.map(x=>Math.min(x,rad)+1e-5*(1+rad)));
    if(materials[mat].medium)for(let k=0;k<3;k++){
      const reach=h[k]+r.pad*factor+1e-5*(1+rad+Math.abs(mid[k]));
      lo[k]=Math.min(lo[k],mid[k]-reach);hi[k]=Math.max(hi[k],mid[k]+reach);
    }
  }
  expected.region=[...lo,...hi];
  const args=[words,meshes,sphere,batches,materials];
  const actual=placementBounds(...args,true);
  assert.deepEqual(actual,expected);
  assert.equal(actual.extents[0],actual.extents[1]);
  assert.equal(placementBounds(...args,false).region,undefined);
  assert.deepEqual(placementBounds(new Int32Array(),[],[],[],[],true),
    {spheres:[],extents:[],fixedCasters:true,region:undefined});
});
