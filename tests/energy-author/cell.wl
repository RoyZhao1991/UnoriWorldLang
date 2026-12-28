fn positive(k:f32)->bool{return k>0.0}
@parameters(positive)
@potential fn interfaceEnergy(delta:f32,k:f32)->f32{
  let pair=exp(delta)+exp(-delta)
  return k*(pair-2.0)
}

network stack(k:f32,q:f32,rho:f32,e:f32){
  fixed base=0.0
  node near
  node mid
  node far
  potential left(near,base)=interfaceEnergy(k) offset 0.125
  resistance path(mid,near)=rho
  potential right(mid,far)=interfaceEnergy(2.0*k) offset e
  inject far=q
  solve near,far,left,path,right
}

network bridge(k:f32,h:f32,v:f32,e:f32,g:f32,rho:f32){
  fixed cathode=0.0
  fixed anode=v
  node film
  node bath
  link feed(anode,film)=g
  resistance drain(bath,cathode)=rho
  link bypass(film,cathode)=0.5
  link tap(anode,bath)=0.25
  potential wet(film,bath)=interfaceEnergy(k) offset e
  potential back(bath,film)=interfaceEnergy(h) offset e
  link leak(film,bath)=0.375
  solve film,bath,feed,drain,wet,back,leak
}

output frameNo:f32=0.0
output sNear:f32=0.0
output sFar:f32=0.0
output sLeft:f32=0.0
output sPath:f32=0.0
output sRight:f32=0.0
output sStatus:i32=0
output sResidual:f32=0.0
output bFilm:f32=0.0
output bBath:f32=0.0
output bFeed:f32=0.0
output bDrain:f32=0.0
output bWet:f32=0.0
output bBack:f32=0.0
output bLeak:f32=0.0
output bStatus:i32=0
output bResidual:f32=0.0

on tick(_dt){
  let x=frameNo-3.0
  let k=0.625+frameNo*0.0625
  let e=x*0.125
  let rho=0.5+frameNo*0.125
  let s=stack(k,x*0.75,rho,e)
  let b=bridge(k,0.75-frameNo*0.0625,x*1.25,e,2.0+frameNo*0.25,rho)
  sNear=s.near
  sFar=s.far
  sLeft=s.left
  sPath=s.path
  sRight=s.right
  sStatus=s.status
  sResidual=s.residual
  bFilm=b.film
  bBath=b.bath
  bFeed=b.feed
  bDrain=b.drain
  bWet=b.wet
  bBack=b.back
  bLeak=b.leak
  bStatus=b.status
  bResidual=b.residual
  frameNo=frameNo+1.0
}
