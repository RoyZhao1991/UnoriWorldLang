// Core library: visible in every module. Math is written here so results are bit-identical on every machine;
// GPU code uses the matching WGSL built-ins instead of the m_ functions.
pub const PI: f32 = 3.14159265
pub const TAU: f32 = 6.28318531
pub const LEFT: f32 = 0.0
pub const CENTER: f32 = 0.5
pub const RIGHT: f32 = 1.0

pub fn m_sin(x: f32) -> f32 {
  let n = round(x * 0.318309886)
  let r = ((x - n * 3.140625) - n * 0.00096702575) - n * 6.2771141e-7
  let s = r * r
  let v = r + r * s * (-0.16666667 + s * (0.008333331 + s * (-0.00019840874 + s * (2.7525562e-6 - s * 2.3889859e-8))))
  return if (i32(n) & 1) == 0 { v } else { -v }
}
pub fn m_cos(x: f32) -> f32 { return m_sin(x + 1.57079633) }
pub fn m_tan(x: f32) -> f32 { return m_sin(x) / m_cos(x) }
pub fn m_exp2(x: f32) -> f32 {
  let c = clamp(x, -126.0, 127.99)
  let i = floor(c)
  let f = c - i
  let p = 1.0 + f * (0.693147182 + f * (0.240226492 + f * (0.0555043556 + f * (0.00961639080 + f * (0.00133865315 + f * (0.000146183011 + f * 0.0000207405828))))))
  return from_bits((i32(i) + 127) << 23) * p
}
pub fn m_exp(x: f32) -> f32 { return m_exp2(x * 1.44269504) }
pub fn m_log2(x: f32) -> f32 {
  if x <= 0.0 { return -1.0e30 }
  let b = bits(x)
  var e = f32(((b >> 23) & 255) - 127)
  var m = from_bits((b & 0x7fffff) | 0x3f800000)
  if m > 1.41421356 { m = m * 0.5; e = e + 1.0 }
  let t = (m - 1.0) / (m + 1.0)
  let s = t * t
  return e + t * (2.88539008 + s * (0.96179669 + s * (0.57707802 + s * (0.4121986 + s * 0.3205989))))
}
pub fn m_log(x: f32) -> f32 { return m_log2(x) * 0.69314718 }
pub fn m_pow(a: f32, b: f32) -> f32 {
  if b == 0.0 { return 1.0 }
  if a <= 0.0 { return 0.0 }
  return m_exp2(b * m_log2(a))
}
pub fn m_atan(x: f32) -> f32 {
  let a = abs(x)
  var base = 0.0
  var t = a
  if a > 2.41421356 { base = 1.57079633; t = -1.0 / a } else if a > 0.41421356 { base = 0.78539816; t = (a - 1.0) / (a + 1.0) }
  let z = t * t
  let v = base + (((0.0805374449 * z - 0.138776856) * z + 0.199777106) * z - 0.333329491) * z * t + t
  return if x < 0.0 { -v } else { v }
}
pub fn m_atan2(y: f32, x: f32) -> f32 {
  if x == 0.0 { return if y > 0.0 { 1.57079633 } else { if y < 0.0 { -1.57079633 } else { 0.0 } } }
  let a = m_atan(y / x)
  if x > 0.0 { return a }
  return if y >= 0.0 { a + PI } else { a - PI }
}
pub fn m_asin(x: f32) -> f32 { return m_atan2(x, sqrt(max(0.0, 1.0 - x * x))) }
pub fn m_acos(x: f32) -> f32 { return 1.57079633 - m_asin(x) }

// ---- rotations and transforms
pub const NO_ROTATION: quat = quat(0.0, 0.0, 0.0, 1.0)
pub struct Transform {
  pos: vec3 = vec3(0.0)
  rot: quat = quat(0.0, 0.0, 0.0, 1.0)
  scale: vec3 = vec3(1.0)
}
pub fn quat_mul(a: quat, b: quat) -> quat {
  return quat(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz))
}
pub fn quat_rotate(q: quat, v: vec3) -> vec3 {
  let t = 2.0 * cross(q.xyz, v)
  return v + q.w * t + cross(q.xyz, t)
}
pub fn conjugate(q: quat) -> quat { return quat(-q.xyz, q.w) }
pub fn axis_angle(axis: vec3, angle: f32) -> quat { return quat(normalize(axis) * sin(angle * 0.5), cos(angle * 0.5)) }
pub fn yaw(angle: f32) -> quat { return quat(0.0, sin(angle * 0.5), 0.0, cos(angle * 0.5)) }
pub fn quat_normalize(q: quat) -> quat { let v = vec4(q.x, q.y, q.z, q.w) * (1.0 / sqrt(max(1.0e-12, q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w))); return quat(v.x, v.y, v.z, v.w) }
pub fn slerp(a: quat, b: quat, t: f32) -> quat {
  let d = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w
  let s = if d < 0.0 { -1.0 } else { 1.0 }
  let c = min(abs(d), 1.0)
  var p = 1.0 - t
  var q = t
  if c < 0.9995 { let th = acos(c); let k = 1.0 / sin(th); p = sin(p * th) * k; q = sin(q * th) * k }
  return quat_normalize(quat(a.xyz * p + b.xyz * (q * s), a.w * p + b.w * q * s))
}
// shortest rotation taking unit vector a to unit vector b
pub fn rotation_between(a: vec3, b: vec3) -> quat {
  let d = dot(a, b)
  if d < -0.9999 { return axis_angle(if abs(a.x) < 0.8 { cross(a, vec3(1.0, 0.0, 0.0)) } else { cross(a, vec3(0.0, 1.0, 0.0)) }, PI) }
  return quat_normalize(quat(cross(a, b), 1.0 + d))
}
pub fn translate(p: vec3) -> Transform { return Transform { pos: p } }
pub fn transform(p: vec3, r: quat, s: vec3) -> Transform { return Transform { pos: p, rot: r, scale: s } }
pub fn transform_point(t: Transform, p: vec3) -> vec3 { return t.pos + t.rot * (p * t.scale) }
// parents with non-uniform scale and rotated children would need shear, which Transform does not represent
pub fn transform_mul(a: Transform, b: Transform) -> Transform { return Transform { pos: transform_point(a, b.pos), rot: a.rot * b.rot, scale: a.scale * b.scale } }

// ---- scene statements: camera { ... }, sun { ... }, light { ... }, fog { ... }, grade { ... }
// Medium containing the camera. Depth is measured from the moving free surface.
pub struct Immersion { depth:f32=0.0, absorption:vec3=vec3(0.0), scattering:vec3=vec3(0.0) }
// Previous reported frame. Milliseconds and MiB. A negative value means
// unavailable, so a missing timestamp or heap reading never looks free.
pub struct FrameStats {
  frame_ms:f32=0.0, cpu_ms:f32=0.0, render_gpu_ms:f32=-1.0,
  compute_cpu_ms:f32=0.0, cloud_cpu_ms:f32=0.0, post_cpu_ms:f32=0.0,
  wasm_mib:f32=0.0, heap_mib:f32=-1.0, gpu_known_mib:f32=0.0,
  storage_mib:f32=0.0, cloud_mib:f32=0.0,
  scale:f32=1.0, density:f32=1.0, level:f32=0.0, wait_ms:f32=0.0, contact_overflow:f32=-1.0,
  tick_gpu_ms:f32=-1.0, frame_gpu_ms:f32=-1.0,
  geometry_active_mib:f32=0.0, geometry_capacity_mib:f32=0.0,
  geometry_host_mib:f32=0.0, detail_pending:f32=0.0,
  textures_mib:f32=0.0, patches_mib:f32=0.0
}
pub struct Camera { eye: vec3, look: vec3, up: vec3 = vec3(0.0, 1.0, 0.0), fov: f32 = 0.87266, near: f32 = 0.1, range: f32 = 600.0, immersion:Immersion=Immersion{} }
pub struct Sun { dir: vec3, color: vec3 = vec3(1.0), ambient: f32 = 1.0, shadow_range: f32 = 90.0, source_angle: f32 = 0.0 }
pub struct Light { at: vec3, color: vec3, radius: f32 = 10.0, size: f32 = 0.0, axis: vec3 = vec3(0.0,-1.0,0.0), cone: f32 = 0.0 }
// Signed distance from the origin along the normalized, front-facing normal.
pub struct Reflection { height: f32, normal: vec3 = vec3(0.0,1.0,0.0) }
pub struct Fog { color: vec3, density: f32 = 0.0, falloff: f32 = 0.1, base: f32 = 0.0, shafts: f32 = 0.0, rain: f32 = 0.0 }
pub struct Grade { exposure: f32 = 1.0, bloom: f32 = 0.06, vignette: f32 = 0.25, saturation: f32 = 1.0, tint: vec3 = vec3(1.0), fade: f32 = 0.0, focus: f32 = 0.0, blur: f32 = 0.0 }

// ---- GPU stage values
pub struct Vertex { world: vec3, local: vec3, normal: vec3, tint: vec4, time: f32, uv: vec2 = vec2(0.0) }
// worldDx and worldDy span one screen pixel in world coordinates.
// pixelSpan is the larger of their lengths.
pub struct Fragment { world: vec3, local: vec3, normal: vec3, view: vec3, tint: vec4, uv: vec2, time: f32, dist: f32, attr: vec4 = vec4(0.0), pixelSpan: f32 = 0.0, worldDx: vec3 = vec3(0.0), worldDy: vec3 = vec3(0.0) }
// Single optical interface. Coefficients are per world unit, in linear RGB.
// A zero thickness traces to the opaque background, not to the rear of the mesh.
pub struct Medium {
  normal: vec3, ior: f32 = 1.333, rough: f32 = 0.08,
  absorption: vec3 = vec3(0.0), scattering: vec3 = vec3(0.0),
  thickness: f32 = 0.0, phase: f32 = 0.0, caustics: f32 = 0.0, foam: f32 = 0.0, focus_normal: vec3 = vec3(0.0),
  crest_path: f32 = 0.0, pixel_variance: f32 = -1.0,
  slope_variance: f32 = 0.0, coverage: f32 = 1.0, boundary: bool = false, abbe: f32 = 0.0
}
pub struct Surface {
  albedo: vec3, normal: vec3, rough: f32 = 0.8, metal: f32 = 0.0,
  glow: vec3 = vec3(0.0), ao: f32 = 1.0, mirror: f32 = 0.0, unlit: bool = false,
  clearcoat: f32 = 0.0, opacity: f32 = 1.0, ior: f32 = 1.5, coat_rough: f32 = 0.145,
  sheen: f32 = 0.0, scatter: vec3 = vec3(0.0), height: f32 = 0.0,
  coat_normal: vec3 = vec3(0.0), coat_height: f32 = 0.0,
  film_weight: f32 = 0.0, film_rough: f32 = 0.0, film_normal: vec3 = vec3(0.0), film_depth: vec3 = vec3(0.0),
  coat_depth: vec3 = vec3(0.0), scene_reflection: f32 = 0.0,
  anisotropy: f32 = 0.0, tangent: vec3 = vec3(0.0), grain: f32 = 0.0,
  spectrum:f32=0.0, diffusion:vec3=vec3(0.0), wall:f32=0.0, particle: bool = false, phase: f32 = 0.0
}
