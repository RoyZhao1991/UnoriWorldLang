// The offline host asks this small WorldLang program for the actual course.
// 12 positions per span. No second spline implementation in the HUD.
use c from "course.wl"
program "Course geometry"{tick_rate:60hz}
state outline:[vec2;c.N*12]=[vec2(0.0);c.N*12]
on start{
 for i in 0..c.N*12{outline[i]=c.at(f32(i)/12.0).point}
}
on view(a){camera{eye:vec3(1.0),look:vec3(0.0)}}
