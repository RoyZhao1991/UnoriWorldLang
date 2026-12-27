# Offline material preparation

Use Node.js from the source tree. No package dependencies. The generated PNGs are ordinary assets. A published work only needs its compiled HTML.

```js
import {readFileSync} from 'node:fs';
import {bake,reduce} from './toolkits/materials/bake.mjs';

const maps=['albedo.png','normal.png','orm.png'].map(p=>readFileSync(p));
reduce('surface',maps,2,'gl');
bake('ridged',256,128,(u,v)=>{
  const a=Math.PI*2*(16*u+v), slope=0.22*Math.sin(a);
  return [0.16,0.08,0.035, Math.sin(slope),0,Math.cos(slope), 1,0.56,0];
},2);
```

Use `texture Face from "surface-base.png" normal_dx "surface-normal.png" orm "surface-orm.png"` and call `sample_pbr(Face,f,f.uv,1.0)`. Both functions write the same convention. Supply a fresh output prefix in an existing directory.

* `reduce` takes three registered PNG buffers in order. The base is opaque sRGB. The normal map uses the specified input convention, either 'gl' or 'dx'. ORM contains occlusion, perceptual roughness and metallic in linear channels. Both image dimensions must divide evenly by the reduction factor.
* `bake` samples UVs at subpixel centres. Its callback returns nine numbers, linear RGB, a unit tangent normal XYZ with positive Y towards increasing V, then ORM. The last argument is the subpixel grid size per axis.
* Filtering averages linear light and uses the length of the averaged normal to estimate unresolved slope variation. Its contribution to roughness is approximate. Coverage masks and translucent base images should use the standard compiler path directly.
