import {packageCoverage} from './package-coverage.mjs';
// No server, external scripts or data URLs. Only trusted runtime code is in
// the script. Program data (including user strings) stays in a binary payload.
import { readFileSync } from 'node:fs';
import {fileURLToPath} from 'node:url';
import {check} from './check.mjs';
import {Diags} from './diag.mjs';
import {lower} from './lower.mjs';
import {optimize} from './opt.mjs';
import {encode} from './wasm.mjs';
import {orderKernel} from './ink-order.mjs';
import {inkEnvelopeKernel} from './ink-wasm.mjs';
import {faceIndices} from './imprint.mjs';
import {liveWorld} from './inverse-web.mjs';
import {cloudRecord,projectionBody} from '../runtime/cloud-kernels.js';
import {uniformRayNodeCount,opaqueCinema} from '../runtime/cinema.js';
import { gzipSync } from 'node:zlib';
import { compactRuntime, releaseHost, releaseShader } from './release.mjs';

const runtime = name => readFileSync(new URL('../runtime/' + name, import.meta.url), 'utf8');
const modules = ['vector.js','quality.js','ports.js','render.js'];
const entry = '<script type="module" src="host.js"></script>';

// Fold two static JS imports in standalone builds. Retain the shared
// prefix once. Native ES modules and the bundle use the same shader data.
export function bundleCloud(source){
  const literal=wgsl=>{
    if(wgsl.includes('`')||wgsl.includes('${')||wgsl.includes('\\'))throw Error('unsafe inline WGSL literal');
    return '`'+wgsl+'`';
  };
  const records={
    cloudRecord:'const cloudRecord = '+literal(cloudRecord)+';',
    cloudProjection:'const cloudProjection = cloudRecord + '+literal(projectionBody)+';'
  };
  const imports=Object.keys(records);
  const code=source.replace(/^import \{(\w+)\} from '\.\/cloud-kernels\.js';$/gm,(_,name)=>{
    if(name!==imports.shift())throw Error('unexpected cloud import '+name);
    return records[name];
  });
  if(imports.length)throw Error('missing cloud import '+imports);
  return code;
}

export function runtimeSection(code,tag,keep){
  const mark='\\/\\*'+tag+':';
  const end='\\*\\/';
  return keep?code.replace(new RegExp(mark+'(?:start|end)'+end,'g'),''):
    code.replace(new RegExp(mark+'start'+end+'[\\s\\S]*?'+mark+'end'+end,'g'),'');
}

// The DOM supplies measured sizes. Compile the same std/labels function
// that a WL program calls directly. Export the native value ABI, so no
// tick, world memory, second clock, buffers or port protocol are needed.
export function calloutKernel(verify){
  const file=fileURLToPath(new URL('./callout.wl',import.meta.url));
  const entry='use labels from "std/labels"\noutput code:i32=0\non tick(t){code=labels.layout(labels.Values{},labels.Values{},0,0.0,0.0,0.0).status}';
  const program=check(file,p=>p===file?entry:readFileSync(p,'utf8'),new Diags(),{},[]);
  function fresh(){
    const ir=lower(program);
    const layout=ir.funcs.find(f=>f.name==='labels.layout');
    if(layout?.params!==36||layout.results.length!==18)throw Error('Invalid std/labels layout signature');
    ir.exports={layout};
    return ir;
  }
  const ir=fresh();
  optimize(ir);
  if(verify&&!verify(fresh(),ir).ok)throw Error('Failed to verify std/labels layout');
  return encode(ir,{names:false,memBytes:4});
}

export function webPage({ wasm, meta, streaming, notices, report, inversePrograms, release = false }, store, { minify, specializeRays = true, projectRays = true, watertightRays = true, deformRefit = true, reuseRayPages = true, explicitCoverage = false, uniformRayNodes = true, fixedSolarFrame = true, foldBounds = true, deferSky = true, sampleSky = true } = {}) {
  const pages=streaming?.();
  const manifest=[], blocks=[];
  if(pages) {
    wasm=pages.wasm;
    for (const {id,split,page} of pages.parts) {
      const bytes=gzipSync(page,{level:9});
      const key='detail-'+id;
      const url=store?.(bytes);
      manifest.push([id,split,bytes.length,url]);
      if(!url)blocks.push(`<script type="application/octet-stream" id="${key}">${bytes.toString('base64')}</script>`);
    }
  }
  // Keep large, high-entropy maps out of the startup module. Compress
  // redundant pixels and start their decode while the parser reads later
  // blocks. Hold raw blocks in the document until their first visible use.
  const maps=pages?.rasters?.map(([id,rgba])=>{
    const packed=gzipSync(rgba,{level:9});
    const zip=packed.length<rgba.length;
    const bytes=zip?packed:Buffer.from(rgba.buffer,rgba.byteOffset,rgba.byteLength);
    return `<script type="application/octet-stream" id="map-${id}">${bytes.toString('base64')}</script>`+
      (zip?`<script>embeddedImages[${id}]=unzip(inline(document.getElementById("map-${id}")));embeddedImages[${id}].catch(()=>{});</script>`:'');
  });
  const vectorOnly = !meta.universe && !meta.batches.length && !meta.sky && !meta.layout.fog_regions;
  let src = runtime('host.js').replace(/^import .* from '\.\/([^']+)';$/gm, (_, name) => {
    if (!modules.includes(name)) throw new Error('Unknown runtime import ' + name);
    return '';
  });
  const readsLayout=meta.imprints||meta.layoutFits;
  src=runtimeSection(runtimeSection(src,'imprints',readsLayout),'layoutslots',meta.layoutFits);
  const ready=code=>runtimeSection(runtimeSection(code,'boundkeys',meta.presentation?.boundKeys?.length),
    'inkready',readsLayout?.length&&meta.presentation?.fonts?.length);
  src=ready(src);
  src=runtimeSection(src,'liveframe',!!meta.compute?.live);
  const scripts = modules.filter(n => (n!=='ports.js'||meta.ports||meta.presentation) && (!vectorOnly||n!=='render.js')).map(runtime);
  if (!vectorOnly) {
    scripts[scripts.length-1]=scripts.at(-1).replace("import {openDevice} from './device.js';",'');
    scripts[scripts.length-1]=scripts.at(-1).replace("import {createCinema,opaqueCinema} from './cinema.js';",()=>meta.cinema?runtime('cinema.js'):'');
    scripts[scripts.length-1]=scripts.at(-1).replace("import {cloudTree,cloudBuilder} from './ray-cloud.js';\n",()=>meta.cinema?.rayCloud?runtime('ray-cloud.js'):'');
    scripts[scripts.length-1]=scripts.at(-1).replace("import {topologyCache} from './ray-geometry.js';",'');
    scripts[scripts.length-1]=scripts.at(-1).replace("import {rayDeformer} from './ray-deform.js';",()=>meta.rayDeform?runtime('ray-deform.js'):'');
    scripts[scripts.length-1]=scripts.at(-1).replace("import {instanceRays} from './ray-geometry.js';",()=>meta.layout.ray_colors?runtime('ray-geometry.js'):'');
    const line = "import { patchCache } from './patches.js';";
    if (!scripts.at(-1).includes(line)) throw new Error('Missing patch runtime import');
    scripts[scripts.length-1] = scripts.at(-1).replace(line, () => runtime('patches.js').replace("import {decodeOct} from './ray-geometry.js';",''));
    scripts[scripts.length-1]=scripts.at(-1).replace("import {poseBank} from './rig.js';",()=>meta.rigs?runtime('rig.js'):'');
    const imp="import {textureBank} from './textures.js';";
    if(!scripts.at(-1).includes(imp))throw Error('Missing texture module');
    scripts[scripts.length-1]=scripts.at(-1).replace(imp,()=>meta.textures ? runtime('textures.js')
      .replace("import {createInk} from './ink.js';",()=>meta.textures.some(x=>x.kind==='paint')?runtime('ink.js'):'') : '')
      .replace(/^import .* from '\.\/vector\.js';$/gm,'');
  }
  const shaders = vectorOnly || meta.output==='direct' ? [] : ['post.wgsl'].map(runtime);
  if(shaders.length && !meta.dof)
    shaders[0]=shaders[0].replace(/\/\*dof\*\/[\s\S]*?\/\*end-dof\*\//g,'');
  if (shaders.length && !meta.materials.some(m=>m.reflect)) {
    shaders[0] = shaders[0].replace(/\/\*local-reflection\*\/[\s\S]*?\/\*end-reflection\*\//, '');
  }
  if (shaders.length && !meta.layout.proxy_rays)
    shaders[0]=shaders[0].replace(/\/\*volume\*\/[\s\S]*?\/\*end-volume\*\//g,'');
  if(shaders.length && !meta.layout.fog_regions) {
    shaders[0]=shaders[0].replace(/\/\*local-fog\*\/[\s\S]*?\/\*end-local-fog\*\//g,'');
    scripts[scripts.length-1]=scripts.at(-1).replace(/\/\*local-fog-js\*\/[\s\S]*?\/\*end-local-fog-js\*\//,'');
  }
  if(meta.universe){
    scripts.push(runtime('lineage.js'),runtime('spatial.js'),meta.compute?.live?liveWorld(inversePrograms):runtime('world.js'));
    if(meta.compute)scripts.push(runtime('compute.js'));
    if(meta.cloud)scripts.push(bundleCloud(runtime('cloud.js')));
  }
  if(meta.presentation){
    const s=meta.presentation;
    const moving=meta.imprints?.some(b=>b.morph);
    const fielded=meta.imprints?.some(b=>b.field);
    const profiled=fielded||meta.imprints?.some(b=>b.profile);
    const faces=code=>runtimeSection(code,'fontface',s.font||s.fonts||Object.values(s.objects).some(o=>o.kind==='action'&&o.weight));
    const inspect=!!s.fonts?.length;
    const display=name=>{
      let text=runtimeSection(runtimeSection(runtimeSection(runtime(name),'decimalimport',false),'decimalruns',s.fixedDecimals),'callouts',s.hasCallouts);
      return runtimeSection(runtimeSection(text,'glyphimport',false),'glyphmaps',inspect);
    };
    if(s.hasCallouts){
      const wasm=Buffer.from(calloutKernel()).toString('base64');
      scripts.push('const labelProgram="'+wasm+'";',runtime('callouts.js'));
    }
    if(s.fixedDecimals)scripts.push(runtime('decimal-display.js'));
    scripts.push(runtime('values.js'),runtimeSection(runtime('story.js'),'inkmotion',moving||profiled),runtimeSection(runtimeSection(runtimeSection(ready(faces(display('storyView.js'))),'outputhints',s.outputHints),'imprints',readsLayout),'chartheight',s.cappedCharts));
    if(meta.layoutFits||meta.imprints?.some(b=>b.placement))scripts.push(runtime('fit-ink.js'));
    const warm=meta.imprints?.some(b=>b.field&&b.morph);
    const ink=code=>runtimeSection(runtimeSection(runtimeSection(code,'inkwarm',warm),'inkfield',fielded),'inkprofile',profiled);
    if(warm)scripts.push(runtime('ink-warm.js'));
    const variants=warm&&faceIndices(meta);
    if(variants){
      scripts.push('const inkFaceIndices='+JSON.stringify(variants)+';');
      scripts.push('const inkProgram="'+Buffer.from(inkEnvelopeKernel()).toString('base64')+'";');
    }
    if(profiled)scripts.push(ink(runtime('ink-profile.js')));
    if(fielded)scripts.push(runtime('ink-field.js'));
    if(moving){
      // Ship the histogram path when large, changing imprints justify its code size.
      const large=meta.imprints.some(b=>b.morph&&b.count>=8192);
      // Reuse a private assignment workspace among eligible bindings.
      // All other counts, and every Worker, keep the portable path.
      let limit=0;
      if(large&&warm)for(const b of meta.imprints)
        if(b.morph&&b.field&&b.count>=8192&&b.count<=65536)limit=Math.max(limit,b.count);
      if(limit){
        const {bytes}=orderKernel(limit);
        scripts.push('const inkOrderLimit='+limit+',inkOrderProgram="'+Buffer.from(bytes).toString('base64')+'";',
          runtime('ink-assignment.js'));
      }
      const match=runtimeSection(runtime('ink-match.js'),'inkorder',limit);
      scripts.push(ink(runtimeSection(match,'inkradix',large)),ink(runtime('ink-motion.js')));
    }
    if(meta.imprints)scripts.push(ink(runtime('imprint.js')));
    if(readsLayout){
      const view=runtimeSection(runtimeSection(display('imprint-view.js'),'inkbindings',meta.imprints),'layoutslots',meta.layoutFits);
      scripts.push(runtimeSection(ink(view),'inkmotion',moving));
    }
    if(s.ledger)scripts.push(runtime('ledger.js'));
    if(s.media)scripts.push(runtime('media.js'));
    if(s.extension)scripts.push(runtime('extension.js'));
    if(s.chartTypes)scripts.push(faces(runtime('charts.js')));
    if(Object.values(s.objects).some(o=>o.kind==='text')||!release){
      if(inspect){
        // Only numeric ranges and fixed status identifiers. No author strings.
        const data=JSON.stringify(packageCoverage(s.fonts));
        scripts.push('function embeddedGlyphMaps(){return '+data+';}',runtime('glyphs.js'));
      }
      scripts.push(faces(display('typography.js')));
    }
  }else src=src.replace(/\/\*story:start\*\/[\s\S]*?\/\*story:end\*\//g,'');
  const compressed = wasm.length > 65536;
  // Begin inflation before the parser reaches optional mesh pages and host.
  const head=src.indexOf('function inline('),end=src.indexOf('function unplane(');
  if(head<0 || end<=head)throw Error('Missing inline decoder');
  const decode=src.slice(head,end);
  src=src.slice(0,head)+src.slice(end);
  const early=`${decode}
let programBytes=(async()=>{const b=inline(document.getElementById("program"));return ${compressed?'unzip(b)':'b'}})();
programBytes.catch(()=>{});`;
  let code = scripts.concat(release ? releaseHost(src) : src).join('\n');
  // Both encodings enable every sample. Keep the explicit backend for
  // coverage verification while measuring the extra cost on tile GPUs.
  code=runtimeSection(code,'portlayout',meta.ports);
  code=runtimeSection(code,'viewinputs',meta.compute?.viewInputs);
  code=runtimeSection(code,'inkupload',meta.fields?.some(f=>f.imprint));
  code=runtimeSection(code,'uniformnodes',uniformRayNodes&&uniformRayNodeCount(meta));
  code=runtimeSection(code,'solarround',meta.raySolarRound);
  // Repeated visits come from either root searches or angular integration.
  // Drop the second condition when the first already proves reuse.
  code=runtimeSection(code,'sunrepeat',meta.raySolarCharts&&!(meta.cinema?.raySunPaths>1));
  code=runtimeSection(code,'sunchart',fixedSolarFrame&&meta.raySolarCharts);
  code=runtimeSection(code,'sundisk',meta.raySolarDisk);
  const fullscreen=deferSky&&meta.emptyDepth&&meta.cinema&&!meta.cloud;
  const opaque=opaqueCinema(meta);
  code=runtimeSection(code,'latentsky',fullscreen||opaque);
  // A fixed-budget fullscreen program with no observer cannot consume the
  // GPU timer. Keep occasional host samples and full explicit captures.
  code=runtimeSection(code,'skyclock',fullscreen&&sampleSky&&meta.universe?.adaptive===false&&!meta.observe);
  // The standalone renderer checks its own metadata. Packaged worlds
  // already proved this same condition, so omit the repeated predicate.
  code=runtimeSection(code,'moduleopaque',false);
  code=runtimeSection(code,'opaquehdr',opaque);
  code=runtimeSection(code,'profile',opaque||(meta.emptyDepth&&meta.cinema));
  code=runtimeSection(code,'samplemask',explicitCoverage&&meta.output!=='direct');
  // Omit solid placement keys and optical normals
  // from programs that use the original sheet model.
  code=meta.cinema?.rayMediumDepth?code.replace(/\/\*volume:(?:start|end)\*\//g,''):
    code.replace(/\/\*volume:start\*\/[\s\S]*?\/\*volume:end\*\//g,'');
  const forkarea=meta.rayForkArea;
  code=runtimeSection(code,'foldbounds',foldBounds&&meta.rayLeafGroups&&forkarea);
  const area=meta.cinema?.rayMediumDepth||forkarea;
  const slabs=projectRays&&meta.cinema?.rayRoughSamples&&meta.cinema.rayMediumDepth&&meta.cinema.reflectionLayers&&!meta.rayDeform;
  const vertexcells=meta.rayDeform?.cells,cellmotion=meta.motion?.cells,cellviews=meta.rayCells||cellmotion;
  const rough=meta.cinema?.rayRoughSamples,gridmotion=meta.rayDeform?.fields||vertexcells;
  // Multi-segment and layered programs already project shared endpoints.
  const seam=watertightRays&&meta.layout.ray_colors&&!meta.cinema?.reflectionLayers&&!(meta.cinema?.reflectionBounces>1);
  const moving=deformRefit&&meta.layout.ray_colors&&meta.rayDeform&&(meta.cinema.rayTriangles??8192)>=128;
  const pageplans=reuseRayPages&&meta.rayResidency&&!meta.rigs&&!meta.rayDeform;
  for(const [tag,keep] of Object.entries({area,forkarea,sharedrecords:meta.compute?.jobs?.some(j=>j.records||j.inverse),jobclocks:meta.clockFree,stampbytes:meta.compute,leafgroups:meta.rayLeafGroups,moving,pageplans,patchrays:meta.rayPatches,residerays:meta.rayResidency,deeprays:meta.rayDeep,hitcache:meta.cinema?.rayHitCache,rough,reuse:rough,origin:meta.cinema?.rayOriginSolids,seam,
    projection:slabs,cloudgaps:meta.cinema?.rayCloudGaps,cloudrays:meta.cinema?.rayCloud,cellviews,cellmotion,vertexcells,raylabels:meta.rayImages?.labels,lightwords:meta.rayLightWords,raydust:meta.rayParticle,raycells:meta.rayCells,rayfields:meta.rayFields||meta.rayDeform?.fields,gridmotion,fieldstats:meta.fields&&meta.universe})){
    code=runtimeSection(code,tag,keep);
  }
  // Specialize the embedded renderer only when compile proved every
  // reachable non-medium ray material returns a literal unlit Surface.
  code=specializeRays&&report?.rayUnlit===true?code.replace(/\/\*lit:start\*\/[\s\S]*?\/\*lit:end\*\//g,''):
    code.replace(/\/\*lit:(?:start|end)\*\//g,'');
  if (release) {
    if (shaders.length) shaders[0] = releaseShader(shaders[0]);
    code = minify ? minify(code) : compactRuntime(code);
  }
  const html = meta.presentation?runtime('index.html').replace('</style>',()=>runtime('story.css')+(meta.presentation.hasCallouts?runtime('callouts.css'):'')+'</style>'):runtime('index.html');
  if (!html.includes(entry) || /<\/script/i.test(code)) throw new Error('Invalid web runtime template');
  const bin = (compressed ? gzipSync(wasm,{level:9}) : Buffer.from(wasm)).toString('base64');
  const data = JSON.stringify([compressed, ...shaders]).replaceAll('<', '\\u003c');
  // Overlap device negotiation with parsing, decompression and Wasm compile.
  // Keep a handled promise so failures reach the normal error UI.
  const warm=vectorOnly?'':`<script>${runtime('device.js').replace('export ','')}
let prewarm=openDevice(${meta.requiredLimits?JSON.stringify(meta.requiredLimits):''});prewarm.catch(()=>{});</script>`;
  const legal=notices?'<template id="world-notices"><pre>'+notices.replaceAll('&','&amp;').replaceAll('<','&lt;')+'</pre></template>':'';
  const assets=maps?.length?'<script>const embeddedImages=[];</script>'+maps.join(''):'';
  return html.replace(entry, () => `${legal}${warm}<script type="application/octet-stream" id="program">${bin}</script>${vectorOnly?'':'<script>'+early+'</script>'}${assets}${blocks.join('')}
<script type="module">
const embedded = ${data}, detail = ${JSON.stringify(manifest).replaceAll('<', '\\u003c')};
${vectorOnly?early:''}${code}
</script>`);
}
