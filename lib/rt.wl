// Frame runtime, compiled into every program: camera, sun cascades, instance buffers, visibility, detail selection, HUD stream.
// The host only copies these buffers to the GPU. Constants in CAPS are set by the compiler for each program.
const N_STATIC: i32 = 0      // instances placed by `world`, sorted so every BVH node covers one contiguous range
const N_NODES: i32 = 1
const N_MESH: i32 = 1
const N_BATCH: i32 = 1
const BUDGET_TRIS: i32 = 2000000
const LOD_PX: f32 = 1.0
const BAKE_V: i32 = 1
const BAKE_T: i32 = 1
const BAKE_P: i32 = 1
const LODS: i32 = 5
const VIEWS: i32 = 4         // camera + optional shadow cascades and mirror
const MAX_DYN: i32 = 4096
const MAX_LIGHTS: i32 = 32
const N_CONES: i32 = 0

pub struct Inst { pos: vec3, batch: i32, rot: quat, scale: vec3, pad: f32, tint: vec4 }
struct Node { lo: vec3, skip: i32, hi: vec3, first: i32, count: i32 }
struct Row { x: f32, y: f32, z: f32, w: f32 }
struct LightRec { pos: vec3, radius: f32, color: vec3, pad: f32 }

@rt @baked state insts: [Inst; N_STATIC + MAX_DYN] = [0; 1]
@rt @baked state bounds: [vec4; N_STATIC + MAX_DYN] = [0; 1]   // world-space bounding spheres
@rt @baked state half_box: [vec3; N_STATIC+1] = [0; 1]          // static world half-extents
@rt @baked state nodes: [Node; N_NODES] = [0; 1]
@rt @baked state mesh_sphere: [vec4; N_MESH] = [0; 1]
@rt @baked state mesh_lods: [i32; N_MESH] = [0; 1]
@rt @baked state lod_err: [f32; N_MESH * LODS] = [0; 1]          // geometric error divided by mesh radius
@rt @baked state lod_tris: [i32; N_MESH * LODS] = [0; 1]
@rt @baked state shadow_batch: [i32; N_BATCH] = [0; 1]
@rt @baked state batch_mesh: [i32; N_BATCH] = [0; 1]

@rt state frame: [vec4; 28] = [vec4(0.0); 28]
@rt state lights: [LightRec; MAX_LIGHTS] = [LightRec { pos: vec3(0.0), radius: 0.0, color: vec3(0.0), pad: 0.0 }; MAX_LIGHTS]
@rt state cones: [vec4; N_CONES+1] = [vec4(0.0); N_CONES+1]
@rt state cam: Camera = Camera { eye: vec3(0.0, 2.0, 8.0), look: vec3(0.0) }
@rt state sun: Sun = Sun { dir: vec3(0.0, 1.0, 0.0) }
@rt state screen: vec2 = vec2(1280.0, 720.0)
@rt state n_dyn: i32 = 0
@rt state n_lights: i32 = 0
// One count and six packed vectors per active medium.
const N_FOG:i32=0
@rt state fog_regions:[vec4;1+N_FOG*6]=[vec4(0.0);1+N_FOG*6]
@eff(draw) pub fn emit_volume(center:vec4,extent:vec4,color:vec4,offset:vec4,shape:vec4,lighting:vec4) {
  let n=i32(fog_regions[0].x)
  require(n<N_FOG,"local fog exceeded the program draw budget")
  let k=1+n*6
  fog_regions[k]=center
  fog_regions[k+1]=extent
  fog_regions[k+2]=color
  fog_regions[k+3]=offset
  fog_regions[k+4]=shape
  fog_regions[k+5]=lighting
  fog_regions[0]=vec4(f32(n+1),0.0,0.0,0.0)
}
// Current-view radiance proxies. One header then center/radius, extent
// and outgoing linear radiance per volume. Zero radiance blocks the sky.
@rt state proxy_rays: [vec4; 49] = [vec4(0.0);49]
@eff(draw) fn push_ray_volume(p:vec3,h:vec3,r:f32,c:vec3) {
  let i=i32(proxy_rays[0].x)
  require(i<16,"at most 16 reflection volumes in a view")
  proxy_rays[0]=vec4(f32(i+1),0.0,0.0,0.0)
  proxy_rays[i*3+1]=vec4(p,r)
  proxy_rays[i*3+2]=vec4(h,0.0)
  proxy_rays[i*3+3]=vec4(max(c,vec3(0.0)),0.0)
}
@eff(draw) pub fn reflection_box(center:vec3,halfExtent:vec3,radiance:vec3) {
  require(halfExtent.x>0.0 && halfExtent.y>0.0 && halfExtent.z>0.0,"reflection_box needs positive half extents")
  push_ray_volume(center,halfExtent,0.0,radiance)
}
@eff(draw) pub fn reflection_sphere(center:vec3,radius:f32,radiance:vec3) {
  require(radius>0.0,"reflection_sphere needs positive radius")
  push_ray_volume(center,vec3(radius),radius,radiance)
}
@rt state opts: [f32; 4] = [LOD_PX, 1.0, 1.0, 0.0]              // lod threshold px, culling on, detail selection on
@rt state planes: [vec4; 6] = [vec4(0.0); 6]
@rt state hit_inst: [i32; N_STATIC + MAX_DYN] = [0; N_STATIC + MAX_DYN]
@rt state hit_mix: [f32; N_STATIC + MAX_DYN] = [0.0; N_STATIC + MAX_DYN]
@rt state hit_bucket: [i32; N_STATIC + MAX_DYN] = [0; N_STATIC + MAX_DYN]
@rt state n_hit: i32 = 0
@rt state visible: [i32; (N_STATIC + MAX_DYN) * VIEWS] = [0; (N_STATIC + MAX_DYN) * VIEWS]
@rt state morph: [f32; (N_STATIC + MAX_DYN) * VIEWS] = [0.0; (N_STATIC + MAX_DYN) * VIEWS]
@rt state n_visible: i32 = 0
@rt state first: [i32; N_BATCH * LODS * VIEWS] = [0; N_BATCH * LODS * VIEWS]
@rt state count: [i32; N_BATCH * LODS * VIEWS] = [0; N_BATCH * LODS * VIEWS]
@rt state stats: [i32; 20] = [0; 20]                             // per view: instances, triangles, draws, nodes tested
@rt state cmd: [f32; 8192] = [0.0; 8192]
@rt state cmd_n: i32 = 0

// ---- scene statements
@eff(draw) pub fn set_reflection(r: Reflection) {
  require(dot(r.normal,r.normal)>1.0e-12,"reflection needs a nonzero normal")
  frame[24]=vec4(normalize(r.normal),r.height)
}
@eff(draw) pub fn set_camera(c: Camera) { cam = c }
@eff(draw) pub fn set_sun(s: Sun) { sun = s }
@eff(draw) pub fn set_light(l: Light) {
  if n_lights < MAX_LIGHTS {
    lights[n_lights] = LightRec { pos: l.at, radius: l.radius, color: l.color, pad: l.size }
    if N_CONES>0 {
      var direction=vec4(0.0,0.0,0.0,-1.0)
      if l.cone>0.0 {
        require(l.cone<=PI*0.5 && dot(l.axis,l.axis)>0.00000001,"spotlight needs a nonzero axis and a half-angle up to 90 degrees")
        direction=vec4(normalize(l.axis),cos(l.cone))
      }
      cones[n_lights]=direction
    }
    n_lights += 1
  }
}
@eff(draw) pub fn set_fog(f: Fog) { frame[10] = vec4(f.color, f.density); frame[11] = vec4(f.falloff, f.base, f.shafts, f.rain) }
@eff(draw) pub fn set_grade(g: Grade) { frame[12] = vec4(g.exposure, g.bloom, g.vignette, g.saturation); frame[13] = vec4(g.tint, g.fade); frame[25] = vec4(0.0,max(g.focus,0.0),clamp(g.blur,0.0,12.0),0.0) }
@eff(draw) pub fn hud_size() -> vec2 { return vec2(720.0 * screen.x / screen.y, 720.0) }

// xy is measured in the same units as the vector overlay. z is signed
// view depth. Points inside the near plane and beyond range are invalid.
@eff(draw) pub fn hud_project(p: vec3) -> vec3 {
  let fwd = normalize(cam.look - cam.eye)
  let right = normalize(cross(fwd, cam.up))
  let rel = p - cam.eye
  let depth = dot(rel, fwd)
  if depth < cam.near || depth > cam.range { return vec3(0.0,0.0,-1.0) }
  let xy = vec2(dot(rel,right),-dot(rel,cross(right,fwd)))
  return vec3(hud_size()*0.5 + xy*(360.0/(depth*tan(cam.fov*0.5))),depth)
}

fn sphere_of(mesh: i32, x: Transform) -> vec4 {
  let s = mesh_sphere[mesh]
  return vec4(transform_point(x, s.xyz), s.w * max(abs(x.scale.x), max(abs(x.scale.y), abs(x.scale.z))))
}
// In a regular display batch, centered meshes with no rotation can skip
// both cross products. Test the scaled center by bits so negative zero
// and non-finite results take the ordinary quaternion path.
fn compact_sphere(mesh:i32,x:Transform)->vec4 {
  let s=mesh_sphere[mesh]
  let center=s.xyz*x.scale
  let radius=s.w*max(abs(x.scale.x),max(abs(x.scale.y),abs(x.scale.z)))
  if x.rot.x==0.0 && x.rot.y==0.0 && x.rot.z==0.0 && x.rot.w==1.0 &&
     (bits(center.x)|bits(center.y)|bits(center.z))==0 {
    return vec4(x.pos+vec3(0.0),radius)
  }
  return vec4(x.pos+x.rot*center,radius)
}
@eff(draw) pub fn draw_inst(batch: i32, x: Transform, tint: vec4) {
  let i = N_STATIC + n_dyn
  let b = sphere_of(batch_mesh[batch], x)
  // Visibility reads only these two fields of a dynamic placement.
  if valid_list && (batch != insts[i].batch || !same_bits4(bounds[i],b)) { valid_list=false }
  insts[i] = Inst { pos: x.pos, batch: batch, rot: x.rot, scale: x.scale, pad: 0.0, tint: tint }
  bounds[i] = b
  n_dyn += 1
}

// Single-LOD constant-colour batches use at most four varying transform
// components. The compiler fills a separate dense column for each one.
const STREAM_COLUMNS:i32=0
@rt @baked state columns:[f32;STREAM_COLUMNS*MAX_DYN+1]=[0;1]
@eff(draw) fn stream_lane(lane:i32,value:f32) {
  columns[lane*MAX_DYN+n_dyn-1]=value
}

// ---- compile-time builders, used by `world` and `mesh`
@rt state placed: [Inst; BAKE_P] = [Inst { pos: vec3(0.0), batch: 0, rot: quat(0.0, 0.0, 0.0, 0.0), scale: vec3(0.0), pad: 0.0, tint: vec4(0.0) }; BAKE_P]
@rt state n_placed: i32 = 0
// Enabled only for wl inspect --parts. Bake-time records never enter the scene.
struct Mount { id:i32, first:i32, last:i32, end:i32, frame:Transform }
const TRACE_SIZE:i32=1
@rt @baked @trace state assembly: [Mount; TRACE_SIZE] = [0; 1]
@rt @trace state assembly_n: i32 = 0
@eff(place) pub fn begin_part(id:i32,x:Transform)->i32 {
  let i=assembly_n
  assembly[i]=Mount{id:id,first:n_placed,last:n_placed,end:i,frame:x}
  assembly_n+=1
  return i
}
@eff(place) pub fn end_part(i:i32){
  assembly[i].last=n_placed
  assembly[i].end=assembly_n
}
@rt state mv: [vec3; BAKE_V] = [vec3(0.0); BAKE_V]
@rt state mn: [vec3; BAKE_V] = [vec3(0.0); BAKE_V]
@rt state mu: [vec2; BAKE_V] = [vec2(0.0); BAKE_V]
@rt state mt: [i32; BAKE_T] = [0; BAKE_T]
@rt state n_vert: i32 = 0
@rt state n_idx: i32 = 0
@rt state mesh_opt: [f32; 4] = [0.6981317, 0.0, 0.0, 0.0]         // crease angle, sealed borders, bounds padding
@eff(place) pub fn place_inst(batch: i32, x: Transform, tint: vec4) { placed[n_placed] = Inst { pos: x.pos, batch: batch, rot: x.rot, scale: x.scale, pad: 0.0, tint: tint }; n_placed += 1 }
@eff(geom) pub fn mesh_begin() { n_vert = 0; n_idx = 0; mesh_opt[0] = 0.6981317; mesh_opt[1] = 0.0; mesh_opt[2] = 0.0; mesh_opt[3] = 0.0 }
@discard @eff(geom) pub fn vert(p: vec3) -> i32 { return vert_full(p, vec3(0.0), vec2(0.0)) }
@discard @eff(geom) pub fn vert_full(p: vec3, n: vec3, uv: vec2) -> i32 { mv[n_vert] = p; mn[n_vert] = n; mu[n_vert] = uv; n_vert += 1; return n_vert - 1 }
@eff(geom) pub fn tri(a: i32, b: i32, c: i32) { mt[n_idx] = a; mt[n_idx + 1] = b; mt[n_idx + 2] = c; n_idx += 3 }
@eff(geom) pub fn quad(a: i32, b: i32, c: i32, d: i32) { tri(a, b, c); tri(a, c, d) }
@eff(geom) pub fn crease(angle: f32) { mesh_opt[0] = angle }      // edges sharper than this get hard normals
@eff(geom) pub fn seal() { mesh_opt[1] = 1.0 }                    // keep open borders exact in every LOD so tiles meet without cracks
// for meshes a material displaces, in mesh units: how far it moves the surface, and how much of that is lost when coarser LODs drop vertices
@eff(geom) pub fn displaced(bound: f32, lod_error: f32) { mesh_opt[2] = bound; mesh_opt[3] = lod_error }

// ---- HUD and print stream
fn put(v: f32) { cmd[cmd_n] = v; cmd_n += 1 }
@eff(ink) pub fn rect(pos: vec2, size: vec2, color: vec4, radius: f32 = 0.0) { put(1.0); put(pos.x); put(pos.y); put(size.x); put(size.y); put(color.x); put(color.y); put(color.z); put(color.w); put(radius) }
@eff(ink) pub fn line(a: vec2, b: vec2, width: f32, color: vec4) {
  put(8.0); put(a.x); put(a.y); put(b.x); put(b.y); put(width)
  put(color.x); put(color.y); put(color.z); put(color.w)
}
@eff(ink) pub fn curve(a: vec2, b: vec2, c: vec2, d: vec2, width: f32, color: vec4) {
  put(9.0); put(a.x); put(a.y); put(b.x); put(b.y); put(c.x); put(c.y); put(d.x); put(d.y); put(width)
  put(color.x); put(color.y); put(color.z); put(color.w)
}
@eff(ink) pub fn radial(center: vec2, radius: f32, inner: vec4, outer: vec4) {
  put(10.0); put(center.x); put(center.y); put(radius)
  put(inner.x); put(inner.y); put(inner.z); put(inner.w)
  put(outer.x); put(outer.y); put(outer.z); put(outer.w)
}
@eff(ink) pub fn circle(center: vec2, radius: f32, color: vec4) {
  rect(center - vec2(radius), vec2(2.0 * radius), color, radius)
}
@eff(ink) pub fn cmd_text(pos: vec2, size: f32, color: vec4, align: f32) { put(2.0); put(pos.x); put(pos.y); put(size); put(color.x); put(color.y); put(color.z); put(color.w); put(align) }
@eff(print) pub fn cmd_lit(id: i32) { put(3.0); put(f32(id)) }
@eff(print) pub fn cmd_i32(v: i32) { put(4.0); put(from_bits(v)) }
@eff(print) pub fn cmd_f32(v: f32, digits: i32) { put(5.0); put(v); put(f32(digits)) }
@eff(print) pub fn cmd_end() { put(6.0) }
@eff(print) pub fn cmd_print() { put(7.0) }

// ---- visibility
fn plane(k: i32, a: vec3, w: f32) { let l = 1.0 / max(length(a), 1.0e-9); planes[k] = vec4(a * l, w * l) }

// `blur` is the world size the shadow filter smears over, two map texels (0 for the camera view): finer casters would not show
fn add_hit(i: i32, lod_px: f32, k: f32, blur: f32, mirror: bool) {
  let b = bounds[i]
  // Test the support of each box or sphere against the mirror plane.
  if mirror {
    if shadow_batch[insts[i].batch]== -2{return}
    let n=frame[24].xyz
    let h=if i<N_STATIC {dot(half_box[i],abs(n))}else{b.w}
    if dot(n,b.xyz)+h<=frame[24].w {return}
  }
  let delta = b.xyz - cam.eye
  let radius = length(delta)
  let dist = max(radius - b.w, cam.near)
  var batch = insts[i].batch
  if blur > 0.0 {
    batch = shadow_batch[batch]
    if batch < 0 { return }
  }
  let mesh = batch_mesh[batch]
  var lod = 0
  var blend = 0.0
  let allowed = max(lod_px * dist / k, blur)   // world-space error this view cannot show
  if opts[1] > 0.0 && b.w < allowed * (if blur > 0.0 { 0.6 } else { 0.5 }) { return }
  if opts[2] > 0.0 {
    // Use the diameter of the filter in shadow_at for caster detail.
    // Visibility still uses the original cutoff so thin casters survive.
    var limit = max(allowed, max(blur * 1.3, 0.07)) / b.w
    if blur == 0.0 {
      // Perspective stretch at the centre is proportional to |p| / z².
      // Use the near side for depth and the centre for obliqueness.
      let z = max(dot(planes[4].xyz,delta), cam.near)
      let depth = max(z - b.w, cam.near) * z / max(radius,cam.near)
      limit = lod_px * depth * 0.70710678 / (k * b.w)
    }
    for l in 1..mesh_lods[mesh] { if lod_err[mesh * LODS + l] <= limit { lod = l } }
    // Morph the outgoing surface onto its parent before changing indices.
    // The same distance gives the same shape on the return journey.
    if lod + 1 < mesh_lods[mesh] {
      let entry = mesh * LODS + lod
      let stop = lod_err[entry + 1]
      let start = max(lod_err[entry], stop * 0.73)
      if stop > start { blend = smoothstep(start, stop, limit) }
    }
  }
  let h = n_hit
  hit_inst[h] = i
  hit_mix[h] = f32(lod) + blend
  hit_bucket[h] = batch * LODS + lod
  n_hit = h + 1
}
fn fixed_visible(i:i32)->bool {
  let b=bounds[i]
  let h=half_box[i]
  for p in 0..6 {
    let q=planes[p]
    if dot(q.xyz,b.xyz)+q.w < -min(b.w,dot(abs(q.xyz),h)) {return false}
  }
  return true
}
fn sphere_visible(b: vec4) -> bool {
  for p in 0..6 { let q = planes[p]; if dot(q.xyz, b.xyz) + q.w < -b.w { return false } }
  return true
}
// 0 outside, 1 crossing, 2 fully inside
fn classify(lo: vec3, hi: vec3) -> i32 {
  let c = (lo + hi) * 0.5
  let h = (hi - lo) * 0.5
  var inside = 2
  for p in 0..6 {
    let q = planes[p]
    let s = dot(q.xyz, c) + q.w
    let r = dot(abs(q.xyz), h)
    if s < -r { return 0 }
    if s < r { inside = 1 }
  }
  return inside
}
fn compact_visible(_view:i32,lod_px:f32,k:f32,_blur:f32) {
  // A single dynamic mesh without LODs is already in final draw order.
  // Compact directly, preserving the same planes and pixel-size cutoff.
  for j in 0..N_BATCH*LODS { count[j]=0; first[j]=0 }
  if n_dyn==0 {
    for j in 0..4 {stats[j]=0}
    return
  }
  let slot=insts[0].batch*LODS
  let start=n_visible
  var n=start
  if opts[1]>0.0 {
    // Keep the six planes in locals to avoid reading the table
    // after every write to the visible list.
    let eye=cam.eye
    let near=cam.near
    let p0=planes[0]
    let p1=planes[1]
    let p2=planes[2]
    let p3=planes[3]
    let p4=planes[4]
    let p5=planes[5]
    for i in 0..n_dyn {
      let b=bounds[i]
      if dot(p0.xyz,b.xyz)+p0.w < -b.w || dot(p1.xyz,b.xyz)+p1.w < -b.w { continue }
      let outside=dot(p2.xyz,b.xyz)+p2.w < -b.w || dot(p3.xyz,b.xyz)+p3.w < -b.w ||
                  dot(p4.xyz,b.xyz)+p4.w < -b.w || dot(p5.xyz,b.xyz)+p5.w < -b.w
      // Preserve the pixel cutoff and floating-point order of add_hit.
      let tiny=b.w < max(lod_px*max(length(b.xyz-eye)-b.w,near)/k,0.0)*0.5
      if !(outside || tiny) {
        visible[n]=i
        morph[n]=0.0
        n+=1
      }
    }
  } else {
    for i in 0..n_dyn {
      visible[n]=i
      morph[n]=0.0
      n+=1
    }
  }
  n_visible=n
  let size=n_visible-start
  for j in 0..N_BATCH*LODS {first[j]=if j<=slot {start} else {n_visible}}
  count[slot]=size
  stats[0]=size
  stats[1]=size*lod_tris[batch_mesh[insts[0].batch]*LODS]
  stats[2]=if size>0 {1} else {0}
  stats[3]=0
}
fn cull(view: i32, lod_px: f32, k: f32, blur: f32) {
  let base = view * N_BATCH * LODS
  var tested = 0
  n_hit = 0
  for b in 0..N_BATCH * LODS { count[base + b] = 0 }
  if opts[1] > 0.0 {
    var n = 0
    while n < N_NODES && N_STATIC > 0 {
      let c = classify(nodes[n].lo, nodes[n].hi)
      let leaf = nodes[n].skip == n + 1
      tested += 1
      if c == 0 { n = nodes[n].skip } else if c == 1 && !leaf { n += 1 } else {
        let f = nodes[n].first
        for j in 0..nodes[n].count { if c == 2 || fixed_visible(f+j) { add_hit(f + j, lod_px, k, blur, view == 4) } }
        n = nodes[n].skip
      }
    }
    for i in N_STATIC..N_STATIC + n_dyn { if sphere_visible(bounds[i]) { add_hit(i, lod_px, k, blur, view == 4) } }
  } else {
    for i in 0..N_STATIC + n_dyn { add_hit(i, lod_px, k, blur, false) }
  }
  for h in 0..n_hit { count[base + hit_bucket[h]] += 1 }
  var tris = 0
  var draws = 0
  let start = n_visible
  for b in 0..N_BATCH * LODS {
    let c = count[base + b]
    first[base + b] = n_visible
    n_visible += c
    if c > 0 { draws += 1; tris += c * lod_tris[batch_mesh[b / LODS] * LODS + b % LODS] }
    count[base + b] = 0
  }
  for h in 0..n_hit {
    let b = base + hit_bucket[h]
    visible[first[b] + count[b]] = hit_inst[h]
    morph[first[b] + count[b]] = hit_mix[h]
    count[b] += 1
  }
  stats[view * 4] = n_visible - start
  stats[view * 4 + 1] = tris
  stats[view * 4 + 2] = draws
  stats[view * 4 + 3] = tested
}

// Key the placement count and camera inputs directly. A draw with a
// different colour still updates its instance without changing visibility.
@rt state seen_draws:i32=0
@rt state seen: [vec4; 7] = [vec4(0.0); 7]
@rt state valid_list: bool = false
// The host can skip rescanning both output arrays after a cache hit.
// A revision also handles multiple view evaluations between submissions.
@rt state visibility_revision:i32=0
fn same_bits4(x:vec4,y:vec4)->bool {
  return bits(x.x)==bits(y.x) && bits(x.y)==bits(y.y) && bits(x.z)==bits(y.z) && bits(x.w)==bits(y.w)
}
fn matches(i:i32,x:vec4)->bool {
  let same=same_bits4(x,seen[i])
  seen[i]=x
  return same
}
fn reuse_visibility()->bool {
  let same_count=seen_draws==n_dyn
  seen_draws=n_dyn
  let a=matches(0,vec4(cam.eye,cam.near))
  let b=matches(1,vec4(cam.look,cam.fov))
  let c=matches(2,vec4(cam.up,cam.range))
  let d=matches(3,vec4(sun.dir,sun.shadow_range))
  let e=matches(4,vec4(screen,0.0,0.0))
  let g=matches(6,frame[24])
  let f=matches(5,vec4(opts[0],opts[1],opts[2],if dot(sun.color,sun.color)>0.0 {1.0} else {0.0}))
  let reuse=valid_list && same_count && a && b && c && d && e && f && g
  valid_list=true
  return reuse
}

// ---- frame
@eff(draw) pub fn view_begin(w: f32, h: f32) {
  if VIEWS == 5 { frame[24] = vec4(0.0) }
  if N_FOG>0{fog_regions[0]=vec4(0.0)}
  screen = vec2(w, h); n_dyn = 0; n_lights = 0; proxy_rays[0]=vec4(0.0)
  sun = Sun { dir: vec3(0.3, 0.9, 0.2), color: vec3(0.0) }
  set_fog(Fog { color: vec3(0.0) })
  set_grade(Grade {})
}
fn split(k: i32) -> f32 { return sun.shadow_range * (if k == 0 { 0.12 } else { if k == 1 { 0.36 } else { 1.0 } }) }

fn camera_planes(e: vec3, right: vec3, up: vec3, fwd: vec3) {
  plane(0, right + fwd, -dot(right + fwd, e))
  plane(1, fwd - right, -dot(fwd - right, e))
  plane(2, up + fwd, -dot(up + fwd, e))
  plane(3, fwd - up, -dot(fwd - up, e))
  plane(4, fwd, -dot(fwd, e))
  plane(5, -fwd, dot(fwd, e) + cam.range)
}

@eff(draw) pub fn view_end() {
  let fwd = normalize(cam.look - cam.eye)
  let right = normalize(cross(fwd, cam.up))
  let up = cross(right, fwd)
  let ty = tan(cam.fov * 0.5)
  let tx = ty * screen.x / screen.y
  let e = cam.eye
  frame[0] = vec4(right / tx, -dot(right, e) / tx)
  frame[1] = vec4(up / ty, -dot(up, e) / ty)
  frame[2] = vec4(0.0, 0.0, 0.0, cam.near)
  frame[3] = vec4(fwd, -dot(fwd, e))
  frame[4] = vec4(e, frame[4].w)
  frame[5] = vec4(right * tx, screen.x)
  frame[6] = vec4(up * ty, screen.y)
  frame[7] = vec4(fwd, cam.near)
  let s = normalize(sun.dir)
  frame[8] = vec4(s, sun.ambient)
  frame[25] = vec4(tan(0.5*clamp(sun.source_angle,0.0,PI*0.99)),frame[25].yz,0.0)
  let medium=cam.immersion
  let scatter=max(medium.scattering,vec3(0.0))
  let loss=max(medium.absorption,vec3(0.0))+scatter
  if medium.depth>0.0{frame[11].z=0.0}
  frame[26]=vec4(loss,max(0.0,medium.depth))
  frame[27]=vec4(scatter/max(loss,vec3(0.000001)),0.0)
  frame[9] = vec4(sun.color, f32(n_lights))
  if dot(e,frame[24].xyz)<=frame[24].w {frame[24]=vec4(0.0)}
  if reuse_visibility() { return }
  if VIEWS==1 { visibility_revision+=1 }
  // cascades: spheres around frustum slices, snapped to shadow texels so edges stay still
  let sr = normalize(cross(if abs(s.y) > 0.99 { vec3(1.0, 0.0, 0.0) } else { vec3(0.0, 1.0, 0.0) }, s))
  let su = cross(s, sr)
  let t2 = tx * tx + ty * ty
  var near = cam.near
  for k in 0..(if VIEWS==1 {0} else {3}) {
    let far = split(k)
    let c = min((near + far) * 0.5 * (1.0 + t2), far)
    let r = ceil(sqrt((far - c) * (far - c) + far * far * t2) * 8.0) / 8.0
    let p = e + fwd * c
    let texel = 2.0 * r / 2048.0
    let cx = floor(dot(sr, p) / texel) * texel
    let cy = floor(dot(su, p) / texel) * texel
    let depth = 220.0 + r
    frame[14 + k * 3] = vec4(sr / r, -cx / r)
    frame[15 + k * 3] = vec4(su / r, -cy / r)
    frame[16 + k * 3] = vec4(-s / depth, (dot(s, p) + 220.0) / depth)
    // x/y/z give exact world texel widths. w bounds the shaft march.
    frame[23] = if k==0 {vec4(texel,0.0,0.0,0.0)} else {if k==1 {vec4(frame[23].x,texel,0.0,0.0)} else {vec4(frame[23].xy,texel,far)}}
    near = far
  }
  let scale = screen.y / (2.0 * ty)
  var px = opts[0]
  for pass in 0..6 {   // coarsen until the whole frame fits the triangle budget; depends only on the camera and scene
    n_visible = 0
    camera_planes(e, right / tx, up / ty, fwd)
    cull(0, px, scale, 0.0)
    var tris = stats[1]
    for k in 0..(if VIEWS==1 {0} else {3}) {
      if opts[2] > 0.0 && tris > BUDGET_TRIS && pass < 5 { break }   // already too many: the next pass starts over
      let a = frame[14 + k * 3]
      let b = frame[15 + k * 3]
      let c = frame[16 + k * 3]
      plane(0, a.xyz, a.w + 1.0)
      plane(1, -a.xyz, 1.0 - a.w)
      plane(2, b.xyz, b.w + 1.0)
      plane(3, -b.xyz, 1.0 - b.w)
      plane(4, -c.xyz, 1.0 - c.w)
      planes[5] = vec4(0.0, 0.0, 0.0, 1.0)
      if dot(sun.color, sun.color) > 0.0 { cull(1 + k, px * 2.0, scale, 4.0 / (length(a.xyz) * 2048.0)) } else { for b2 in 0..N_BATCH * LODS { count[(1 + k) * N_BATCH * LODS + b2] = 0 }; for q in 0..4 { stats[(1 + k) * 4 + q] = 0 } }
      tris += stats[(1 + k) * 4 + 1]
    }
    if VIEWS == 5 {
      if dot(frame[24].xyz,e)>frame[24].w {
        // Reflect the camera and all six frustum planes in world space.
        // Geometry outside the direct view can be visible in the mirror.
        let n=frame[24].xyz
        let me=e-2.0*n*(dot(n,e)-frame[24].w)
        cam.eye=me
        camera_planes(me,reflect(right/tx,n),reflect(up/ty,n),reflect(fwd,n))
        cull(4, px, scale * 0.5, 0.0)
        cam.eye = e
        tris += stats[17]
      } else {
        frame[24] = vec4(0.0)
        for b in 0..N_BATCH * LODS { count[4 * N_BATCH * LODS + b] = 0 }
        for q in 0..4 { stats[16 + q] = 0 }
      }
    }
    opts[3] = px
    if opts[2] <= 0.0 || tris <= BUDGET_TRIS { return }
    px *= 1.6
  }
}
