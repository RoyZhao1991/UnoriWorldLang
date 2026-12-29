// Asset pipeline: OBJ import, normals, quadric edge-collapse LODs, bounding volumes and the static-instance BVH.
export const LODS = 5;

export function parseObj(text) {
  const v = [], vt = [], vn = [], corners = new Map(), assigned = new Set();
  const out = { pos: [], nrm: [], uv: [], idx: [] };
  for (const [n, line] of text.split('\n').entries()) {
    const [k, ...a] = line.split('#', 1)[0].trim().split(/\s+/);
    const fail = why => { throw new Error('line ' + (n + 1) + ': ' + why); };
    if (k === 'v' || k === 'vt' || k === 'vn') {
      const width = k === 'vt' ? 2 : 3, p = a.slice(0, width).map(Number);
      if (k === 'vt' && p.length === 1) p.push(0);
      if (p.length < width || p.some(x => !Number.isFinite(Math.fround(x)))) fail(k === 'v' ? 'bad vertex' : 'bad ' + k);
      if (k === 'vt') vt.push(p);
      else if (k === 'vn') vn.push(p);
      else { v.push(out.pos.length / 3); out.pos.push(...p); out.nrm.push(0,0,0); out.uv.push(0,0); }
    }
    if (k === 'f') {
      // Keep position-only indices stable. OBJ can independently split UVs
      // and normals at the same position, so reuse a corner only as a tuple.
      const resolve = (list, token, kind) => {
        const i = Number(token), j = i < 0 ? list.length + i : i - 1;
        if (!Number.isInteger(i) || j < 0 || j >= list.length) fail('face uses missing ' + kind + ' ' + token);
        return j;
      };
      const ids = a.map(s => {
        const f = s.split('/');
        if (f.length > 3) fail('bad corner ' + s);
        const p = v[resolve(v, f[0], 'vertex')];
        const t = f[1] ? resolve(vt, f[1], 'uv') : -1, r = f[2] ? resolve(vn, f[2], 'normal') : -1;
        const key = [p,t,r].join('/');
        if (corners.has(key)) return corners.get(key);
        let id = p;
        if (assigned.has(p)) { id = out.pos.length / 3; out.pos.push(...out.pos.slice(p*3,p*3+3)); }
        assigned.add(p);
        corners.set(key, id);
        const tex = vt[t] ?? [0,0], normal = vn[r] ?? [0,0,0];
        for (let i=0;i<2;i++) out.uv[id*2+i]=tex[i];
        for (let i=0;i<3;i++) out.nrm[id*3+i]=normal[i];
        return id;
      });
      if (ids.length < 3) fail('face needs at least 3 vertices');
      for (let i = 2; i < ids.length; i++) out.idx.push(ids[0], ids[i - 1], ids[i]);
    }
  }
  if (!out.idx.length) throw new Error('no faces found');
  return out;
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Welds by position, drops degenerate triangles, then splits corners where the crease angle is exceeded.
export function finish({ pos, nrm, uv, idx }, crease) {
  const P = i => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], key = p => p.map(x => Math.round(x * 1e5)).join();
  // If every referenced corner has a supplied normal, its normalized
  // value and chart are fixed by the source index. No face-neighbour
  // accumulation is needed. Keep the ordinary path for incomplete input.
  const nv = pos.length / 3;
  let supplied = Number.isInteger(nv) && nrm?.length === pos.length && uv?.length === nv * 2 &&
    idx.length % 3 === 0 && idx.length >= nv;
  const weld = new Map(), wid = [];
  for (let i = 0; i < nv; i++) {
    const k = key(P(i)); if (!weld.has(k)) weld.set(k, weld.size); wid.push(weld.get(k));
    if (supplied) {
      const x = nrm[3*i], y = nrm[3*i+1], z = nrm[3*i+2];
      if ((!x && !y && !z) || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) supplied = false;
    }
  }
  if (supplied) for (let i = 0; i < idx.length; i++) {
    const v = idx[i];
    if (!Number.isInteger(v) || v < 0 || v >= nv) { supplied = false; break; }
  }
  const cosC = Math.cos(crease), out = { pos: [], nrm: [], uv: [], idx: [], weld: [] }, made = new Map(), point=[];
  const normal = v => [nrm[v * 3], nrm[v * 3 + 1], nrm[v * 3 + 2]];
  function corner(v, w, value) {
    const n = norm(value), t = [uv[v * 2], uv[v * 2 + 1]];
    const k = w + ':' + n.map(a => Math.round(a * 512)).join() + ':' + t.map(a => Math.round(a * 4096)).join();
    let id = made.get(k);
    if (id === undefined) {
      id = out.weld.length; made.set(k, id); point[w] = v;
      out.nrm.push(...n); out.uv.push(...t); out.weld.push(w);
    }
    out.idx.push(id);
    return id;
  }
  // Zero means unseen. A source index is distinct from a weld index:
  // positions on opposite sides of a crease or UV seam can coincide.
  const seen = supplied ? new Uint32Array(nv) : null;
  function emit(v, w) {
    if (seen[v]) out.idx.push(seen[v] - 1);
    else seen[v] = corner(v, w, normal(v)) + 1;
  }
  const tris = [];
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2], x = wid[a], y = wid[b], z = wid[c];
    if (x === y || y === z || x === z) continue;
    const n = cross(sub(P(b), P(a)), sub(P(c), P(a)));
    if (Math.hypot(...n) < 1e-12) continue;
    if (supplied) { emit(a, x); emit(b, y); emit(c, z); }
    else tris.push({ t: [a,b,c], w: [x,y,z], n, u: norm(n) });
  }
  if (!supplied) {
    const around = new Map(); tris.forEach((x, i) => x.w.forEach(v => (around.get(v) ?? around.set(v, []).get(v)).push(i)));
    for (const x of tris) for (let c = 0; c < 3; c++) {
      const v = x.t[c]; let n = normal(v);
      if (!n[0] && !n[1] && !n[2]) { n = [0, 0, 0]; for (const j of around.get(x.w[c])) if (dot(tris[j].u, x.u) >= cosC) for (let a = 0; a < 3; a++) n[a] += tris[j].n[a]; }
      corner(v, x.w[c], n);
    }
  }
  // One source position per weld. Split normals and chart coordinates
  // must meet at exactly the same point after a parent transition.
  for(const w of out.weld)out.pos.push(...P(point[w]));
  return out;
}

// A cut may pass through a smooth surface or a UV seam. Derive normals
// before subdivision and lock every welded position shared by two leaves.
// Each leaf can then choose its own index level without stitching draws.
export function regions(mesh, limit=3584) {
  const {pos, nrm, uv, weld, idx}=mesh, nt=idx.length/3;
  if (nt<=limit) return [mesh];
  const center=new Float64Array(nt*3), leaves=[];
  for (let t=0;t<idx.length;t+=3) for(let k=0;k<3;k++)
    center[t+k]=pos[3*idx[t]+k]+pos[3*idx[t+1]+k]+pos[3*idx[t+2]+k];
  function split(ts) {
    if (ts.length<=limit) { leaves.push(ts); return; }
    const lo=[Infinity,Infinity,Infinity], hi=lo.map(x=>-x);
    for (const t of ts) for(let k=0;k<3;k++) {
      const x=center[3*t+k];
      lo[k]=Math.min(lo[k],x); hi[k]=Math.max(hi[k],x);
    }
    const span=hi.map((x,k)=>x-lo[k]), axis=span.indexOf(Math.max(...span));
    ts.sort((a,b)=>center[3*a+axis]-center[3*b+axis] || a-b);
    const mid=ts.length>>1;
    split(ts.slice(0,mid)); split(ts.slice(mid));
  }
  split(Array.from({length:nt},(_,i)=>i));
  const owner=new Map();
  return leaves.map(ts=>{
    const out={pos:[],nrm:[],uv:[],weld:[],idx:[],pins:new Set()};
    const local=new Map(), ids=new Map();
    for(const t of ts) for(let j=3*t;j<3*t+3;j++) {
      const v=idx[j], w=weld[v];
      if(!local.has(v)) {
        local.set(v,local.size);
        if(!ids.has(w)) {
          const id=ids.size, other=owner.get(w);
          ids.set(w,id);
          if (other) { other.set.add(other.id); out.pins.add(id); }
          else owner.set(w,{set:out.pins,id});
        }
        out.weld.push(ids.get(w));
        out.pos.push(pos[v*3],pos[v*3+1],pos[v*3+2]);
        out.nrm.push(nrm[v*3],nrm[v*3+1],nrm[v*3+2]);
        out.uv.push(uv[v*2],uv[v*2+1]);
      }
      out.idx.push(local.get(v));
    }
    return out;
  });
}

// Half-edge collapses ordered by quadric error. LODs reuse the original vertices, so only index lists are added.
export function buildLods(m, sealed, loss=0) {
  let nv = 0; for (const w of m.weld) if (w >= nv) nv = w + 1;
  const nt = m.idx.length / 3, pos = new Float64Array(nv * 3), wedges = Array.from({ length: nv }, () => []), nrm = Float64Array.from(m.nrm);
  m.weld.forEach((w, i) => { wedges[w].push(i); for (let a = 0; a < 3; a++) pos[w * 3 + a] = m.pos[i * 3 + a]; });
  const tri = Int32Array.from(m.idx, i => m.weld[i]), wed = Int32Array.from(m.idx), alive = new Uint8Array(nt).fill(1), adj = Array.from({ length: nv }, () => []);
  for (let i = 0; i < nt * 3; i++) adj[tri[i]].push((i / 3) | 0);
  const N = new Float64Array(3), cross3 = (a, b, c) => { // face normal of three vertices into N, returns its length
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2], ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az, vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
    N[0] = uy * vz - uz * vy; N[1] = uz * vx - ux * vz; N[2] = ux * vy - uy * vx; return Math.sqrt(N[0] * N[0] + N[1] * N[1] + N[2] * N[2]);
  };
  const Q = new Float64Array(nv * 11); // 10 quadric terms + weight
  const addPlane = (v, a, b, c, d, w) => { const o = v * 11; Q[o] += a * a * w; Q[o + 1] += a * b * w; Q[o + 2] += a * c * w; Q[o + 3] += a * d * w; Q[o + 4] += b * b * w; Q[o + 5] += b * c * w; Q[o + 6] += b * d * w; Q[o + 7] += c * c * w; Q[o + 8] += c * d * w; Q[o + 9] += d * d * w; Q[o + 10] += w; };
  const cost = (u, v) => { const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], a = u * 11, b = v * 11, e = (Q[a] + Q[b]) * x * x + 2 * (Q[a + 1] + Q[b + 1]) * x * y + 2 * (Q[a + 2] + Q[b + 2]) * x * z + 2 * (Q[a + 3] + Q[b + 3]) * x + (Q[a + 4] + Q[b + 4]) * y * y + 2 * (Q[a + 5] + Q[b + 5]) * y * z + 2 * (Q[a + 6] + Q[b + 6]) * y + (Q[a + 7] + Q[b + 7]) * z * z + 2 * (Q[a + 8] + Q[b + 8]) * z + Q[a + 9] + Q[b + 9]; return Math.max(0, e) / (Q[a + 10] + Q[b + 10] || 1); };
  const key = (a, b) => a < b ? a * nv + b : b * nv + a, edges = new Map(), border = new Uint8Array(nv);
  for (let t = 0; t < nt; t++) for (let c = 0; c < 3; c++) { const k = key(tri[t * 3 + c], tri[t * 3 + (c + 1) % 3]); edges.set(k, (edges.get(k) ?? 0) + 1); }
  for (let t = 0; t < nt; t++) {
    const l = cross3(tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]) || 1, a = N[0] / l, b = N[1] / l, c = N[2] / l, p = tri[t * 3], d = -(a * pos[p * 3] + b * pos[p * 3 + 1] + c * pos[p * 3 + 2]);
    for (let k = 0; k < 3; k++) {
      const u = tri[t * 3 + k], v = tri[t * 3 + (k + 1) % 3]; addPlane(u, a, b, c, d, l / 2);
      if (edges.get(key(u, v)) !== 2) { border[u] = border[v] = 1; const e = sub([pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]], [pos[u * 3], pos[u * 3 + 1], pos[u * 3 + 2]]), n = norm(cross(e, [a, b, c])), bd = -(n[0] * pos[u * 3] + n[1] * pos[u * 3 + 1] + n[2] * pos[u * 3 + 2]), w = dot(e, e) * 4; addPlane(u, ...n, bd, w); addPlane(v, ...n, bd, w); }
    }
  }
  // binary heap of candidate collapses u -> v in parallel arrays; stale entries are skipped by stamp
  let cap = 1024, size = 0, hE = new Float64Array(cap), hI = new Int32Array(cap * 4); const stamp = new Int32Array(nv), swap = (i, j) => { const e = hE[i]; hE[i] = hE[j]; hE[j] = e; for (let k = 0; k < 4; k++) { const x = hI[i * 4 + k]; hI[i * 4 + k] = hI[j * 4 + k]; hI[j * 4 + k] = x; } };
  // The plane fit alone can be nearly zero on a shallow glossy surface.
  // For a smooth arc of chord l, sagitta ~= l * |delta normal| / 8.
  // At a crease, a thin face carries very little quadric weight. Measure
  // motion out of each source tangent plane before removing that corner.
  function penalty(u,v) {
    if (wedges[u].length>1) {
      const dx=pos[3*u]-pos[3*v],dy=pos[3*u+1]-pos[3*v+1],dz=pos[3*u+2]-pos[3*v+2];
      let distance=0;
      for (const w of wedges[u]) {
        const offset=nrm[3*w]*dx+nrm[3*w+1]*dy+nrm[3*w+2]*dz;
        distance=Math.max(distance,Math.abs(offset));
      }
      return distance*distance;
    }
    if (wedges[v].length!==1) return 0;
    const a=3*wedges[u][0], b=3*wedges[v][0];
    let turn=0, len=0;
    for(let i=0;i<3;i++) {
      turn+=(nrm[a+i]-nrm[b+i])**2;
      len+=(pos[3*u+i]-pos[3*v+i])**2;
    }
    return len*turn/64;
  }
  // A position may have several texture coordinates with the very
  // same normal. Only the two ends of an incident edge know their chart.
  const seam=Uint8Array.from(wedges,ws=>ws.some(i=>
    m.uv[2*i]!==m.uv[2*ws[0]]||m.uv[2*i+1]!==m.uv[2*ws[0]+1]));
  function chart(u,v,faces){
    const match=new Map();
    for(const t of faces){
      let from,to;
      for(let i=3*t;i<3*t+3;i++){
        if(tri[i]===u)from=wed[i];
        if(tri[i]===v)to=wed[i];
      }
      if(match.has(from)&&match.get(from)!==to)return null;
      match.set(from,to);
    }
    if(match.size!==wedges[u].length)return null;
    if(seam[u]&&new Set(match.values()).size!==match.size)return null;
    return match;
  }
  const consider = (u, v) => {
    if (m.pins?.has(u) || (seam[u]&&!seam[v])) return;
    if (border[u] && (sealed || !border[v] || edges.get(key(u, v)) === 2)) return;
    if (size === cap) { cap *= 2; const e = new Float64Array(cap), n = new Int32Array(cap * 4); e.set(hE); n.set(hI); hE = e; hI = n; }
    let i = size++; hE[i] = Math.max(cost(u, v),penalty(u,v)); hI[i * 4] = u; hI[i * 4 + 1] = v; hI[i * 4 + 2] = stamp[u]; hI[i * 4 + 3] = stamp[v]; while (i) { const p = (i - 1) >> 1; if (hE[p] <= hE[i]) break; swap(p, i); i = p; }
  };
  const drop = () => { swap(0, --size); for (let i = 0; ;) { let c = 2 * i + 1; if (c >= size) break; if (c + 1 < size && hE[c + 1] < hE[c]) c++; if (hE[i] <= hE[c]) break; swap(i, c); i = c; } };
  for (const k of edges.keys()) { const a = Math.floor(k / nv), b = k % nv; consider(a, b); consider(b, a); }
  const mark = new Int32Array(nv); let round = 0; // neighbour sets without allocation
  const parent = new Uint32Array(m.weld.length);
  const lods = [{ idx: Uint32Array.from(m.idx), err: 0 }]; let live = nt, worst = 0;
  // Foliage is many small separate pieces that no collapse can merge. Once collapsing stalls, drop the smallest pieces; the error is the
  // width of the largest one dropped, scaled by how much of the mesh is gone, so a piece only disappears when it covers about a pixel.
  const dropPieces = target => {
    const root = Int32Array.from({ length: nv }, (_, i) => i), find = i => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, pieces = new Map(); let gone = 0;
    for (let t = 0; t < nt; t++) if (alive[t]) { root[find(tri[t * 3])] = find(tri[t * 3 + 1]); root[find(tri[t * 3 + 1])] = find(tri[t * 3 + 2]); }
    for (let t = 0; t < nt; t++) if (alive[t]) { const r = find(tri[t * 3]), p = pieces.get(r) ?? { tris: [], area: 0 }; p.tris.push(t); p.area += cross3(tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]) / 2; pieces.set(r, p); }
    if (sealed || m.pins || pieces.size < 4) return false;
    for (const p of [...pieces.values()].sort((a,b)=>a.area-b.area).slice(0,-1)) {
      if(live<=target)break;
      // This component has no surviving triangles in the parent mesh.
      // Collapse its remaining corners to a single live vertex so the
      // switch of index lists removes only zero-area triangles.
      const hub=wed[p.tris[0]*3];
      for(const t of p.tris){
        alive[t]=0;
        for(let k=t*3;k<t*3+3;k++){
          const u=tri[k];
          if(!adj[u].length)continue;
          adj[u]=[];
          // The high bit contracts only positions, keeping each corner's
          // own UV and normal across isolated charts and hard edges.
          for(const w of wedges[u])if(w!==hub)parent[w]=0x80000000|(hub<<3)|lods.length;
        }
      }
      live-=p.tris.length;
      gone=p.area;
    }
    worst = Math.max(worst, gone * (nt / live / 2) ** 2); return true;
  };
  while (lods.length < LODS && live > 24) {
    // Keep a finer first parent for close views. Space later reductions
    // more widely so four steps still reach about 1.6% of the original.
    const target = Math.floor(live * (lods.length===1?0.5:0.32)), before = live;
    while (live > target && size) {
      const e = hE[0], u = hI[0], v = hI[1], fresh = hI[2] === stamp[u] && hI[3] === stamp[v]; drop(); if (!fresh || !adj[u].length || !adj[v].length) continue;
      const has = (t, x) => tri[t * 3] === x || tri[t * 3 + 1] === x || tri[t * 3 + 2] === x; let shared = 0, common = 0; round += 2;
      for (const t of adj[v]) for (let c = 0; c < 3; c++) mark[tri[t * 3 + c]] = round;
      for (const t of adj[u]) { if (has(t, v)) shared++; for (let c = 0; c < 3; c++) { const x = tri[t * 3 + c]; if (x !== u && x !== v && mark[x] === round) { mark[x] = round + 1; common++; } } }
      if (!shared || common !== shared) continue; // would pinch the surface
      let flips = false;
      for (const t of adj[u]) { if (has(t, v)) continue; const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2], l0 = cross3(a, b, c), x = N[0], y = N[1], z = N[2], l1 = cross3(a === u ? v : a, b === u ? v : b, c === u ? v : c); if (x * N[0] + y * N[1] + z * N[2] < 0.25 * l0 * l1 || !l1) { flips = true; break; } }
      if (flips) continue;
      const faces=adj[u].filter(t=>has(t,v));
      const pairs=seam[v]?chart(u,v,faces):null;
      if(seam[v]&&!pairs)continue;
      for (const t of faces) { alive[t] = 0; live--; for (let c = 0; c < 3; c++) { const l = adj[tri[t * 3 + c]]; l[l.indexOf(t)] = l[l.length - 1]; l.pop(); } }
      // Preserve a single target for every wedge, including corners on
      // triangles disappearing in this collapse. Match hard normals.
      for (const w of wedges[u]) {
        if(pairs){parent[w]=(pairs.get(w)<<3)|lods.length;continue;}
        let best = -Infinity, to = 0;
        for (const k of wedges[v]) {
          const d = nrm[3*w]*nrm[3*k]+nrm[3*w+1]*nrm[3*k+1]+nrm[3*w+2]*nrm[3*k+2];
          if (d>best) {best=d; to=k;}
        }
        parent[w]=(to<<3)|lods.length;
      }
      for (const t of adj[u]) {
        for (let j=t*3;j<t*3+3;j++) if (tri[j]===u) {
          tri[j]=v; wed[j]=parent[wed[j]]>>>3;
        }
        adj[v].push(t);
      }
      adj[u] = []; for (let i = 0; i < 11; i++) Q[v * 11 + i] += Q[u * 11 + i]; stamp[v]++; if (e > worst) worst = e; round += 2; mark[v] = round;
      for (const t of adj[v]) for (let c = 0; c < 3; c++) { const x = tri[t * 3 + c]; if (mark[x] !== round) { mark[x] = round; consider(v, x); consider(x, v); } }
    }
    if (live > before * 0.8 && !dropPieces(before >> 1)) break;
    const idx = new Uint32Array(live * 3); let o = 0; for (let t = 0; t < nt; t++) if (alive[t]) { idx[o++] = wed[t * 3]; idx[o++] = wed[t * 3 + 1]; idx[o++] = wed[t * 3 + 2]; }
    lods.push({ idx, err: Math.sqrt(worst) });
  }
  // Equal positive switch distances skip the intermediate index list.
  // Combine its edge map with the next one, keeping the same final mesh.
  for(let l=lods.length-1;l>=2;l--){
    const error=Math.fround(lods[l].err+loss);
    if(error>0 && error===Math.fround(lods[l-1].err+loss)){
      lods.splice(l-1,1);
      for(let w=0;w<parent.length;w++)if((parent[w]&7)>=l)parent[w]--;
    }
  }
  // Flatten chains within a level. An aborted last reduction has no parent.
  for (let w=0; w<parent.length; w++) {
    const l=parent[w]&7;
    if (!l) continue;
    if (l>=lods.length) { parent[w]=0; continue; }
    let edge=parent[w];
    for(;;){
      const next=parent[(edge&0x7fffffff)>>>3];
      if((next&7)!==l)break;
      edge=next;
    }
    parent[w]=edge;
  }
  lods[0].parent=parent;
  return lods;
}

export function meshBounds(pos,pad=0) {
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  for(let i=0;i<pos.length;i++){
    const k=i%3;
    lo[k]=Math.min(lo[k],pos[i]);
    hi[k]=Math.max(hi[k],pos[i]);
  }
  const c=lo.map((x,k)=>(x+hi[k])/2);
  let r=0;
  for(let i=0;i<pos.length;i+=3)
    r=Math.max(r,Math.hypot(pos[i]-c[0],pos[i+1]-c[1],pos[i+2]-c[2]));
  return {sphere:[...c,r+pad],half:lo.map((x,k)=>(hi[k]-x)/2+pad)};
}

// Median split with threaded skip links. Fixed meshes also have a tighter
// box for thin walls, swept rails, terrain and non-uniformly scaled objects.
export function buildBvh(spheres, leaf = 16, extents) {
  const order = spheres.map((_, i) => i), nodes = [];
  const go = (a, b) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], cl = [...lo], ch = [...hi];
    for(let i=a;i<b;i++){
      const id=order[i],s=spheres[id];
      for(let k=0;k<3;k++){
        const e=extents?.[id][k]??s[3];
        lo[k]=Math.min(lo[k],s[k]-e);hi[k]=Math.max(hi[k],s[k]+e);
        cl[k]=Math.min(cl[k],s[k]);ch[k]=Math.max(ch[k],s[k]);
      }
    }
    const n = { lo, hi, first: a, count: b - a, skip: 0 }; nodes.push(n);
    if (b - a > leaf) { const ext = ch.map((x, i) => x - cl[i]), ax = ext.indexOf(Math.max(...ext)), part = order.slice(a, b).sort((x, y) => spheres[x][ax] - spheres[y][ax] || x - y); for (let i = a; i < b; i++) order[i] = part[i - a]; const m = (a + b) >> 1; go(a, m); go(m, b); }
    n.skip = nodes.length;
  };
  if (order.length) go(0, order.length); return { order, nodes };
}

// Object-space lengths per unit of UV. Track each axis independently so
// non-uniform instance scales can be applied without touching triangles.
export function surfaceSpan({pos,uv,idx}){
  const span=[0,0,0,0,0,0];
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2];
    const u=uv[b*2]-uv[a*2],v=uv[b*2+1]-uv[a*2+1];
    const s=uv[c*2]-uv[a*2],t=uv[c*2+1]-uv[a*2+1];
    const det=u*t-s*v;
    if(Math.abs(det)<1e-10)continue;
    for(let j=0;j<3;j++){
      const p=pos[b*3+j]-pos[a*3+j],q=pos[c*3+j]-pos[a*3+j];
      span[j]=Math.max(span[j],Math.abs((p*t-q*v)/det));
      span[3+j]=Math.max(span[3+j],Math.abs((q*u-p*s)/det));
    }
  }
  return span;
}
