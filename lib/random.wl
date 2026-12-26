// std/random: a seeded generator held in program state, so restarts and replays repeat exactly.
state seed: i32 = 20261210
pub fn reseed(s: i32) { seed = s | 1 }
pub fn next() -> f32 {
  seed = seed ^ (seed << 13)
  seed = seed ^ ((seed >> 17) & 0x7fff)
  seed = seed ^ (seed << 5)
  return f32(seed & 0xffffff) / 16777216.0
}
pub fn between(lo: f32, hi: f32) -> f32 { return lo + (hi - lo) * next() }
