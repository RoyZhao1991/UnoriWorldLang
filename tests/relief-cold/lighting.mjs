import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT} from '../util.mjs';
import {masked,outputContract,compose} from './coverage.mjs';
import {hash} from '../mesh-relief/build.mjs';

const external=readFileSync(join(ROOT,'tests/mesh-relief/lighting.wgsl'),'utf8');
export function shared(w,check){
  const {pages,info}=compose(w,check,'opaque');
  // Diagnostic control. Retain the complete WorldLang vertex module, native
  // raster setup, input uniforms, varying layout and postprocessing. Call the
  // peers' standalone lighting function from a new fragment entry point.
  const code=masked(true)+'\n'+external+`
    @fragment fn emit(o:VOut)->Porous{
      let rgb=lighting(o.world,o.attr,o.local,U[0],F[4]);
      let z=clamp(1./max(.000016,o.pos.w),0.,62000.);
      return Porous(rgb,vec4f(floor(z),fract(z),0.,0.),coverage_mask(o.tint.w));
    }`;
  const script=`<script>(${outputContract})(${JSON.stringify(code)});</script>`;
  pages.world=pages.world.replace('<head>','<head>'+script);
  return {pages,info:{...info,mode:'shared',world:hash(pages.world)}};
}
