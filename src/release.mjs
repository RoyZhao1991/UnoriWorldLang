// Only transform compiler-owned data. Public ports, displayed text and notices are ABI.
export function releaseMetadata(meta) {
  const { state, stateRange, materials, sites, ...out } = meta;
  if(meta.scenes)out.scenes={...meta.scenes,rows:meta.scenes.rows.map(({file,...row})=>row)};
  if(meta.presentation){
    const {contracts,...runtime}=meta.presentation;
    out.presentation=runtime;
  }
  const keys = new Map();
  out.state = [];
  function bind(key) {
    if (!Object.hasOwn(state, key)) throw Error('Missing runtime binding');
    if (!keys.has(key)) keys.set(key, out.state.push(state[key]) - 1);
    return keys.get(key);
  }
  // Index zero is valid, but an absent morph is checked by truthiness at runtime.
  const ref = key => String(bind(key));
  if (meta.ports) out.ports = meta.ports.map(p => ({ ...p, key: ref(p.key) }));
  if (meta.rigs) out.rigs = meta.rigs.map(r => ({
    ...r, pose: ref(r.pose), morph: r.morph && ref(r.morph),
    joints: r.joints.map(({ parent, pivot }) => ({parent, pivot})),
    targets: r.targets.map((_, i) => i)
  }));
  out.sites = sites.map(({msg}) => ({msg}));
  out.materials = materials.map(({name, surface, displace, varying, ...m}) => m);
  if (meta.sky) out.sky = true;
  return out;
}

// Only the two namespaces internal to the WGSL emitter. Leave all entry points,
// attributes and the renderer's /*display*/ substitution markers intact.
export function releaseShader(code) {
  const ids = new Map();
  return code.replace(/\/\/[^\n]*/g, '').replace(/^[ \t]+/gm, '').replace(/\n{2,}/g, '\n')
    .replace(/\b(?:f_\d+_|v_)[A-Za-z_0-9]+\b/g, name => {
      if (!ids.has(name)) ids.set(name, 'v_' + ids.size);
      return ids.get(name);
    });
}

export function releaseHost(source) {
  const js = source.replace(/^[ \t]*\/\*dev:start\*\/[\s\S]*?\/\*dev:end\*\//gm,'')
    .replace(/^[ \t]*\/\*dev\*\/[^\n]*/gm, '');
  if (js.includes('/*dev') || js.includes('get prog()')) throw Error('Incomplete debug block');
  return js;
}

// Only the project's runtime modules are passed here, never user data or HTML.
// Keep newlines (ASI), string literals and template contents intact.
export function compactRuntime(source) {
  let template = false;
  return source.split('\n').map(line => {
    const inside = template;
    if ((line.match(/`/g)?.length ?? 0) % 2) template = !template;
    if (inside || template) return line;
    const text = line.trim();
    return text.startsWith('//') ? '' : text;
  }).join('\n');
}
