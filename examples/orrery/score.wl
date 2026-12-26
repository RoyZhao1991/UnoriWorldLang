// The film's timeline. Tracks are functions of time; `cut` starts a new shot at the same instant.
pub timeline film: 50s {
  cue ignition at 19s
  cue sunrise at 37s

  track eye: vec3 spline {
    0s => vec3(-74.0, 13.0, 66.0)
    10s => vec3(-41.0, 6.5, 42.0)
    cut 10s => vec3(-27.0, 1.5, 9.0)
    18s => vec3(-17.0, 2.1, 20.5)
    cut 18s => vec3(10.5, 3.4, 10.5)
    23s => vec3(8.4, 5.2, 11.6)
    27.5s => vec3(4.5, 7.4, 12.8)
    cut 27.5s => vec3(27.0, 17.0, -9.0)
    32s => vec3(21.0, 18.5, 16.0)
    37s => vec3(-3.0, 15.0, 27.0)
    cut 37s => vec3(1.8, 1.9, 24.0)
    43s => vec3(0.8, 4.2, 38.0)
    50s => vec3(0.0, 10.0, 60.0)
  }
  track look: vec3 spline {
    0s => vec3(0.0, 6.0, 0.0)
    10s => vec3(0.0, 6.4, 0.0)
    cut 10s => vec3(-14.0, 4.6, 14.0)
    18s => vec3(0.0, 6.2, 2.0)
    cut 18s => vec3(0.0, 6.8, 0.0)
    27.5s => vec3(0.0, 7.4, 0.0)
    cut 27.5s => vec3(0.0, 5.4, 0.0)
    37s => vec3(0.0, 6.0, 0.0)
    cut 37s => vec3(0.0, 7.6, 0.0)
    50s => vec3(0.0, 8.2, 0.0)
  }
  track fov: f32 smooth { 0s => 34deg
    10s => 38deg
    cut 10s => 52deg
    18s => 46deg
    cut 18s => 48deg
    27.5s => 52deg
    cut 27.5s => 46deg
    37s => 42deg
    cut 37s => 50deg
    50s => 42deg }

  // moonlight until the sky turns, then the sun; the switch happens while the light is black
  track light_dir: vec3 linear { 0s => vec3(-0.55, 0.62, 0.42)
    35s => vec3(-0.45, 0.66, 0.5)
    cut 35.5s => vec3(0.05, 0.05, -1.0)
    50s => vec3(0.1, 0.21, -1.0) }
  track sun_at: vec3 linear { 0s => vec3(0.05, -0.2, -1.0)
    35.5s => vec3(0.05, 0.02, -1.0)
    50s => vec3(0.1, 0.21, -1.0) }
  track light: vec3 smooth { 0s => vec3(0.2, 0.28, 0.5)
    32s => vec3(0.2, 0.28, 0.5)
    35.4s => vec3(0.0)
    37s => vec3(1.9, 0.86, 0.34)
    50s => vec3(4.6, 2.75, 1.5) }

  track wake: f32 linear { 0s => 0.0
    10.5s => 0.0
    18.5s => 1.1 }
  track heat: f32 smooth { 0s => 0.0
    18.6s => 0.0
    20.5s => 1.3
    22s => 0.8
    37s => 1.0
    50s => 0.55 }
  track spin: f32 spline { 0s => 0.0
    18.8s => 0.0
    23s => 0.5
    28s => 2.2
    37s => 6.4
    50s => 12.0 }
  track dawn: f32 smooth { 0s => 0.0
    30s => 0.0
    40s => 0.85
    50s => 1.0 }
  track shafts: f32 smooth { 0s => 0.6
    33s => 0.6
    40s => 0.52
    50s => 0.34 }
  track rise: f32 smooth { 0s => 0.0
    28s => 0.0
    50s => 1.0 }
  track title: f32 smooth { 0s => 0.0
    1.8s => 0.0
    3.2s => 1.0
    6.4s => 1.0
    7.8s => 0.0 }
  track fade: f32 smooth { 0s => 1.0
    1.6s => 0.0
    48.4s => 0.0
    50s => 1.0 }
}
