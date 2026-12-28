import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {compile,implicitSolarStore} from '../src/compile.mjs';
import {generalSolarPath,solarLowering} from '../src/ray-focus.mjs';
import {validate} from '../verify/index.mjs';
import {ROOT,overlay} from './util.mjs';

export const file=join(ROOT,'acceptance/07/mirror-focus.wl');
export const source=readFileSync(file,'utf8');
// Reconstruct the exact pre-transition shader for archived comparisons.
// Only tests can request this lowering. The WL author has no extra knob.
export const originalDisk=Object.freeze({analytic:true,scalar:true,groups:true,guided:false,legacyDisk:true});
export function focus(text=source,{general=false,release=false,entry=file,legacyStore=false,lowering}={}){
  const strategy=legacyStore?
    {...(lowering??{analytic:true,scalar:true,groups:true}),guided:false}:lowering;
  return compile(entry,{portable:true,verify:validate,readFile:overlay({[entry]:text}),
    [implicitSolarStore]:legacyStore,[generalSolarPath]:general,[solarLowering]:strategy,release});
}

// Historical disk comparisons compiled a literal zero-angle control
// with the same angular ring as their finite disk. Preserve that control
// in both chart revisions, including the isolated projected-disk trial.
export function diskFocus(text,options){
  const strategy=options.lowering??{analytic:true,scalar:true,groups:true};
  return focus(text,{...options,lowering:{...strategy,guided:false}});
}

export function matchedVolume(text=source){
  return text.replace('rayTriangles:18,reflectionLayers:2,rayMediumDepth:1',
      'rayTriangles:34,reflectionLayers:4,rayMediumDepth:2,rayOverlap:true,rayScatterSteps:3')
    .replace('sky(_d)',`material Core medium two_sided {
  surface(f){return Medium{normal:f.normal,ior:1.5,rough:0.0,boundary:true,
    absorption:vec3(0.03,0.07,0.15),scattering:vec3(0.01),phase:min(f.pixelSpan,0.5)}}
}
material Dust blend {
  surface(f){return Surface{normal:f.normal,particle:true,albedo:vec3(0.3),opacity:0.45}}
}
material Water medium deep {
  surface(f){return Medium{normal:f.normal,scattering:vec3(0.07),absorption:vec3(0.3)}}
}
sky(_d)`)
    .replace('    draw Cell with Lens',`    draw Cell with Core at transform(vec3(3.6,0.0,7.0),NO_ROTATION,vec3(-1.8,1.8,0.4))
    draw s.Panel with Dust at transform(vec3(-1.9,0.0,6.0),yaw(180deg),vec3(0.35,1.2,1.0))
    draw s.Panel with Water at transform(vec3(-2.3,0.0,8.0),yaw(180deg),vec3(0.4,1.2,1.0))
    draw Cell with Lens`);
}
