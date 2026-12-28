network ventilation(supply:f32,fan:f32,exhaust:f32){
  fixed inlet=supply
  fixed outside=0.0
  node hall,foyer,lock
  resistance feed(inlet,foyer)=0.4
  resistance bypass(inlet,hall)=2.0
  resistance recirc(hall,outside)=0.8
  resistance vent(foyer,outside)=0.5
  link entry(foyer,lock)=2.0 offset 3.0
  link exit(lock,hall)=1.5 offset 1.0
  flow blower(foyer,hall)=fan
  inject hall=-exhaust
  inject lock=-6.0
  solve lock,recirc,entry,exit
}

output speed:f32=0.0
output lockPa:f32=0.0
output returnLps:f32=0.0
output entryLps:f32=0.0
output exitLps:f32=0.0
output status:i32=0
output residual:f32=0.0

on tick(_dt){
  speed=speed+9.0
  let r=ventilation(36.0,speed,12.0)
  lockPa=r.lock
  returnLps=r.recirc
  entryLps=r.entry
  exitLps=r.exit
  status=r.status
  residual=r.residual
}

on view(alpha){ camera {eye:vec3(0.0,0.0,2.0),look:vec3(0.0)} }
