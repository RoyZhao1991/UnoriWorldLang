import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('./mask.wl',import.meta.url),'utf8');
const change=value=>source.replace('opacity:aperture','opacity:'+value);
const via=src=>src.replace('material Shutter','fn reveal() -> f32 {return aperture}\nmaterial Shutter');
const face='place s.Panel with Shutter at transform(vec3(0.0),NO_ROTATION,vec3(1.75,1.28,1.0))';
const dyn=src=>src.replace(face,'').replace('  aperture=coverage','  '+face.replace('place ','draw ')+' tint vec4(1.0,1.0,1.0,coverage)\n  aperture=coverage');
const tinted=dyn(change('f.tint.w'));
const field=change('sample_field(grid,2,f.uv).x').replace('material Shutter','state grid:[vec4;4]=[vec4(1.0);4]\non tick(_dt) {for i in 0..4 {grid[i]=vec4(coverage)}}\nmaterial Shutter');
const pattern=change('sample2d(pores,f.uv).x').replace('material Shutter','texture pores[4,4] linear nearest\nmaterial Shutter');
const medium=source.replace('Shutter two_sided','Shutter medium two_sided').replace(/return Surface\{.*opacity:aperture\}/,'return Medium{normal:f.normal,coverage:aperture}');
const dynamic={source,via:via(change('reveal()')),vary:via(change('f.attr.x')).replace('Shutter two_sided {','Shutter two_sided {\n  varying(v){ return vec4(reveal()) }'),
  field,tinted,medium,
  assign:via(source.replace('return Surface{normal:f.normal,albedo:vec3(0.0),unlit:true,glow:vec3(0.20,0.05,0.03),opacity:aperture}',
    'var s=Surface{normal:f.normal,albedo:vec3(0.0)}\n    if reveal()<1.0 {s.opacity=reveal()}\n    return s'))};
const constant=change('0.5').replace('glow:vec3(0.20,0.05,0.03)','glow:vec3(aperture)');
export const programs={...dynamic,constant,opaque:change('1.0'),blend:source.replace('Shutter two_sided','Shutter blend two_sided'),
  clock:change('fract(f.time*7.0)'),pattern,
  storage:change('maskValues[0].x').replace('material Shutter','state channels:[vec4;4]=[vec4(1.0);4]\nstorage maskValues:[vec4;4] from channels\non tick(_dt) {for i in 0..4 {channels[i]=vec4(coverage)}}\nmaterial Shutter')};
export const dynamicNames=new Set(Object.keys(dynamic));
