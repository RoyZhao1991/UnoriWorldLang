// At a large operating point, one word cannot represent the perturbation.
// Half of the lanes discharge to zero, the rest to the driven high word.
use rc from "rc.wl"
network discharge(site:rc.Site,ground:rc.Return,dt:f32,q:f32){
  body site
  environment ground
  advance dt
  inject site=q
  solve site
}

storage charge:[vec4;68]
compute evolve(i,t,_dt) tick -> charge{
  let base=if i%4<2 {16777216.0} else {-16777216.0}
  let prior=if t==0 {vec2(base,0.0)} else {charge[i].xy}
  let tail=if i%8<4 {0.5} else {-0.5}
  let inputCurrent=if t==0 {tail} else {if i%2==0 {base} else {0.0}}
  let g=if t==0 {0.0} else {1.0}
  let c=rc.capacitor(vec3(0.0),1.0,g,prior.x,prior.y)
  let r=discharge(c,rc.Return{potential:0.0,density:0.0},1.0,inputCurrent)
  return vec4(r.site,r.site_carry,r.residual,f32(r.status))
}

on view(_a){camera{eye:vec3(0.0,0.0,2.0),look:vec3(0.0)}}
