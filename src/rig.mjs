// Imported deformers share the ordinary mesh draw path. All inputs are data.
// Joint deltas are expressed in model-aligned rest axes, in parent order.
export function readRig(text, mesh, program, pack) {
  const d=JSON.parse(text), {joints,twists=[],targets=[],positions,normals,uv,indices,weights,pad}=d;
  function check(ok,why){ if(!ok)throw Error(why); }
  const index=(v,n)=>Number.isInteger(v)&&v>=0&&v<n;
  const vector=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(x=>Number.isFinite(x)&&Number.isFinite(Math.fround(x)));
  check(d.format==='wlrig-1'&&joints?.length>0&&joints.length+twists.length<=4096,'invalid wlrig-1 header');
  const names=new Set();
  function named(s){
    check(typeof s==='string'&&s.length&&!names.has(s),'missing or duplicate joint/target name');
    names.add(s);
  }
  joints.forEach(({name,parent,pivot},i)=>{
    named(name);
    check((parent===-1||index(parent,i))&&vector(pivot,3),'joint needs a finite pivot and a preceding parent or -1');
  });
  for(const {follow,driver,axis,gain} of twists)
    check(index(follow,joints.length)&&index(driver,joints.length)&&vector(axis,3)&&Math.abs(Math.hypot(...axis)-1)<1e-4&&Number.isFinite(gain),'invalid twist axis or joint');
  function bind(name,ty,n) {
    const s=program.states.find(a=>a.mod===mesh.mod&&a.name===name);
    check(s?.ty.k==='array'&&s.ty.n===n&&s.ty.el.name===ty,'expected state '+(name??'?')+': ['+ty+'; '+n+']');
    return s.mod.name+'.'+s.name;
  }
  for(const notice of d.notices??[]){
    check(typeof notice==='string'&&notice.length>0,'invalid asset notice');
    pack.notices.add(notice);
  }
  const pose=bind(mesh.decl.pose,'vec3',joints.length);
  const morph=targets.length?bind(mesh.decl.morph,'f32',targets.length):null;
  check(targets.length||!mesh.decl.morph,'no morph targets to bind');
  const count=positions.length/3, rows=joints.length+twists.length;
  check(Number.isInteger(count)&&count>0&&vector(positions,count*3)&&vector(normals,count*3)&&vector(uv,count*2)&&weights?.length===count,'inconsistent vertex channels');
  check(indices.length>0&&indices.length%3===0&&indices.every(i=>index(i,count)),'invalid triangle indices');
  check(Number.isFinite(pad)&&pad>0,'declare positive displacement bound in model units');
  const sparse=new Array(count);
  targets.forEach(({name,deltas},id)=>{
    named(name);
    for(const row of deltas) {
      check(vector(row,7)&&index(row[0],count),'invalid sparse position/normal delta');
      (sparse[row[0]]??=[]).push([pack.floats+12*rows+id,...row.slice(1)]);
    }
  });
  const offset=pack.words.length, u=pack.words;
  // Two words per vertex, followed by variable-length influence and delta lists.
  const bit=new Float32Array(1), bits=new Uint32Array(bit.buffer);
  const asWord=x=>{bit[0]=x;return bits[0]};
  u.length+=2*count;
  for(let i=0;i<count;i++){
    const skin=weights[i], changes=sparse[i]??[];
    check(skin.length>0&&skin.length<=rows&&changes.length<=65535,'invalid influence count');
    let sum=0;
    for(const pair of skin){
      check(vector(pair,2)&&index(pair[0],rows)&&pair[1]>0,'bad joint or weight');
      sum+=pair[1];
    }
    check(Math.abs(sum-1)<0.002,'skin weights must sum to one');
    u[offset+i*2]=u.length; u[offset+i*2+1]=skin.length+(changes.length<<16);
    for(const [j,w] of skin)u.push(pack.floats+12*j,asWord(w/sum));
    for(const [id,...values] of changes)u.push(id,...values.map(asWord));
  }
  pack.rigs.push({mesh:mesh.id,joints,twists,pose,morph,targets:targets.map(t=>t.name),base:pack.floats});
  pack.floats+=rows*12+targets.length;
  return {pos:positions,nrm:normals,uv,idx:Uint32Array.from(indices),rig:offset,pad,loss:0};
}
