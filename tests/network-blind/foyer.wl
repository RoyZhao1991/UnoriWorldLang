network ventilation(supply:f32,fan:f32,exhaust:f32){
  fixed inlet=supply
  fixed outside=0.0
  node hall,foyer
  resistance feed(inlet,hall)=0.4
  resistance recirc(hall,outside)=0.8
  resistance vent(foyer,outside)=0.5
  link transfer(hall,foyer)=2.0 offset 3.0
  flow blower(outside,foyer)=fan
  inject hall=-exhaust
  solve hall,foyer,feed,transfer
}

output speed:f32=0.0
output hallPa:f32=0.0
output foyerPa:f32=0.0
output feedLps:f32=0.0
output transferLps:f32=0.0
output status:i32=0
output residual:f32=0.0

on tick(_dt){
  speed=speed+9.0
  let r=ventilation(36.0,speed,12.0)
  hallPa=r.hall
  foyerPa=r.foyer
  feedLps=r.feed
  transferLps=r.transfer
  status=r.status
  residual=r.residual
}

on view(alpha){ camera {eye:vec3(0.0,0.0,2.0),look:vec3(0.0)} }
