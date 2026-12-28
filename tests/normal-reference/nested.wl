material Water medium two_sided {
  surface(f){
    return Medium{normal:ripple(f.world,f.normal,f.tint),ior:1.5,boundary:true,rough:0.0,caustics:0.7}
  }
}
