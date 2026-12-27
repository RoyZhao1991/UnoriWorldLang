// The same audit runs before handing a mesh to the solid kernel and before
// shipping it to WorldLang. Weld geometric seams, not UV/normal indices.
import init from 'manifold-3d';
import {vec3, quat} from 'gl-matrix';

const sub = (a,b) => vec3.subtract([],a,b);
const cross = (a,b) => vec3.cross([],a,b);
const unit = a => {
  if (!(vec3.length(a)>1e-9)) throw Error('degenerate profile, tangent or sweep path');
  return vec3.normalize([],a);
};
const finite = x => Number.isFinite(x) && Number.isFinite(Math.fround(x));
function point(p,n=3) {
  if (!Array.isArray(p)||p.length!==n||!p.every(finite)) throw Error('expected a finite '+n+'D point');
  return p;
}
function positive(x) {
  if (!(finite(x)&&x>0)) throw Error('expected positive dimension');
  return x;
}
function count(x, min=1) {
  if (!Number.isInteger(x)||x<min||x>4096) throw Error('count outside ['+min+',4096]');
  return x;
}
export function audit({pos,idx}) {
  if (!pos.length||pos.length%3||!pos.every(finite)||!idx.length||idx.length%3)
    throw Error('malformed triangle mesh');
  const ids=[], weld=new Map(), edges=new Map();
  const p=i=>pos.slice(i*3,i*3+3);
  for (let i=0;i<pos.length/3;i++) {
    const key=p(i).map(x=>Math.round(x*1e5)).join(',');
    if(!weld.has(key)) weld.set(key,weld.size);
    ids.push(weld.get(key));
  }
  let degenerate=0, boundary=0, winding=0, nonManifold=0;
  for(let i=0;i<idx.length;i+=3) {
    const tri=Array.from(idx.slice(i,i+3));
    if (tri.some(v=>!Number.isInteger(v)||v<0||v>=ids.length)) throw Error('missing triangle vertex');
    const [a,b,c]=tri.map(p), t=tri.map(x=>ids[x]);
    if (new Set(t).size<3||vec3.length(cross(sub(b,a),sub(c,a)))<1e-12) { degenerate++; continue; }
    for(let j=0;j<3;j++) {
      const x=t[j], y=t[(j+1)%3], key=Math.min(x,y)+':'+Math.max(x,y);
      const edge=edges.get(key)??{count:0,sum:0};
      edge.count++; edge.sum+=x<y?1:-1; edges.set(key,edge);
    }
  }
  for(const edge of edges.values()) {
    if(edge.count===1) boundary++;
    else if(edge.count>2) nonManifold++;
    else if(edge.sum) winding++;
  }
  return {vertices:ids.length, welded:weld.size, triangles:idx.length/3, degenerate,
    boundary, nonManifold, winding, closed:!(degenerate+boundary+nonManifold+winding)};
}

function ring(ps) {
  if(!Array.isArray(ps)||ps.length<3) throw Error('profile requires at least 3 points');
  ps.forEach(p=>point(p,2));
  const area=ps.reduce((s,[x,y],i)=>{const q=ps[(i+1)%ps.length];return s+x*q[1]-y*q[0]},0);
  if (Math.abs(area)<1e-10) throw Error('degenerate profile');
  return area<0 ? [...ps].reverse() : ps;
}

// Discrete parallel transport avoids unstable Frenet frames on straight segments.
function sweep(path,profile) {
  if (!Array.isArray(path)||path.length<2) throw Error('sweep needs two or more path points');
  const tangents=path.slice(1).map((p,i)=>unit(sub(point(p),point(path[i]))));
  let prev=tangents[0], x=unit(cross(Math.abs(prev[1])>.95?[0,0,1]:[0,1,0],prev));
  return path.map((p,i)=>{
    const z=i===0?prev:i===path.length-1?tangents[i-1]:unit(vec3.add([],tangents[i-1],tangents[i]));
    x=unit(vec3.transformQuat([],x,quat.rotationTo([],prev,z)));
    const y=unit(cross(z,x)); x=unit(cross(y,z)); prev=z;
    return profile.map(([u,v])=>p.map((a,j)=>a+u*x[j]+v*y[j]));
  });
}

function loft(m,rings) {
  if(!Array.isArray(rings)||rings.length<2) throw Error('loft requires at least 2 sections');
  const n=count(rings[0].length,3), idx=[], pos=[];
  for(const [i,points] of rings.entries()) {
    if(points.length!==n) throw Error('loft sections need equal point counts');
    points.forEach(p=>pos.push(...point(p)));
    if(i) for(let j=0;j<n;j++) {
      const a=(i-1)*n+j,b=(i-1)*n+(j+1)%n;
      idx.push(a,b,b+n,a,b+n,a+n);
    }
  }
  for (const i of [0,rings.length-1]) {
    const ps=rings[i], a=ps[0], x=unit(sub(ps[1],a));
    const normal=unit(ps.reduce((v,p,j)=>vec3.add([],v,cross(sub(p,a),sub(ps[(j+1)%n],a))),[0,0,0]));
    const y=cross(normal,x);
    const projected=ps.map(p=>{
      const d=sub(p,a);
      if(Math.abs(vec3.dot(d,normal))>1e-5) throw Error('loft cap must be planar');
      return [vec3.dot(d,x),vec3.dot(d,y)];
    });
    for(const tri of m.triangulate([projected])) idx.push(...(i?tri:tri.reverse()).map(j=>i*n+j));
  }
  const check=audit({pos,idx});
  if (!check.closed) throw Error('invalid loft topology '+JSON.stringify(check));
  return new m.Manifold(new m.Mesh({numProp:3,vertProperties:Float32Array.from(pos),triVerts:Uint32Array.from(idx)}));
}

let kernel;
export async function buildSolid(recipe) {
  kernel??=init().then(m=>{m.setup();return m});
  const m=await kernel, M=m.Manifold, native=[];
  const keep=obj=>{ native.push(obj); return obj };
  function build(o) {
    const steps=count(o.segments??48,3);
    let s;
    switch(o.type) {
      case 'box': s=M.cube(point(o.size).map(positive),true); break;
      case 'sphere': s=M.sphere(positive(o.radius),steps); break;
      case 'cylinder':
        s=M.cylinder(positive(o.height),positive(o.radius),o.top===0?0:positive(o.top??o.radius),steps,true);
        break;
      case 'extrude': case 'revolve': {
        const profiles=(o.loops??[o.profile]).map(ring);
        const section=keep(new m.CrossSection(profiles,'EvenOdd'));
        if(o.type==='extrude') {
          const twist=o.twist??0;
          if(!finite(twist)) throw Error('invalid twist');
          s=section.extrude(positive(o.height),count(o.divisions??0,0),twist,point(o.topScale??[1,1],2).map(positive),true);
        } else s=section.revolve(steps,positive(o.degrees??360));
        break;
      }
      case 'loft': s=loft(m,o.rings); break;
      case 'sweep': s=loft(m,sweep(o.path,ring(o.profile))); break;
      case 'array': {
        const child=build(o.child), step=point(o.step);
        const copies=Array.from({length:count(o.count)},(_,i)=>keep(child.translate(step.map(x=>x*i))));
        s=M.union(copies);break;
      }
      case 'union': case 'difference': case 'intersection': {
        if(!Array.isArray(o.children)||o.children.length<2) throw Error(o.type+' requires at least two children');
        const children=o.children.map(build);
        s=o.type==='union'?M.union(children):o.type==='difference'?M.difference(children):M.intersection(children);
        break;
      }
      default: throw Error('unknown solid type '+o.type);
    }
    keep(s);
    if(o.scale) s=keep(s.scale(point(o.scale).map(positive)));
    if(o.mirror) s=keep(s.mirror(unit(point(o.mirror))));
    if(o.rotate) s=keep(s.rotate(point(o.rotate)));
    if(o.translate) s=keep(s.translate(point(o.translate)));
    if (s.status()!=='NoError'||s.isEmpty()||!(s.volume()>1e-12)) throw Error(o.type+' empty or inverted solid: '+s.status());
    return s;
  }
  try {
    const s=build(recipe), mesh=s.getMesh(), pos=[], idx=Array.from(mesh.triVerts);
    for(let j=0;j<mesh.vertProperties.length;j+=mesh.numProp) pos.push(...mesh.vertProperties.slice(j,j+3));
    const topology=audit({pos,idx});
    if(!topology.closed) throw Error('invalid solid topology '+JSON.stringify(topology));
    return {pos,idx,solid:{volume:s.volume(),area:s.surfaceArea(),genus:s.genus()}};
  } finally { for(const obj of native.reverse()) obj.delete(); }
}
