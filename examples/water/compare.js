// Example-only adapter for the inspectable web build. Keep the two simulations
// on the host's fixed tick. Only the input ports and hardware events are shared.
function installComparison(wl, canvas, playStep) {
  const p = wl.prog, { X, inputs, meta } = p;
  const [first, last] = meta.stateRange;
  const state = new Uint8Array(p.mem.buffer, first, last - first);
  const baseline = state.slice(), live = new Uint8Array(state.length);
  const ports = meta.ports.filter(port => port.mode === 'input').map(port => {
    const { addr, words } = meta.state[port.key];
    return [addr - first, addr - first + words * 4];
  });
  const ref = meta.state['main.reference'].addr >> 2;
  const cut = meta.state['main.cut'].addr >> 2;
  function withBaseline(fn, save = false) {
    live.set(state);
    for (const [i, end] of ports) baseline.set(live.subarray(i, end), i);
    state.set(baseline);
    p.i32[ref] = 1;
    try { return fn(); }
    finally {
      if (save) baseline.set(state);
      state.set(live);
    }
  }
  wl.baseline = () => withBaseline(() => wl.io.read());
  const events = [];
  const record = name => (...args) => {
    events.push([name, args]);
    X[name](...args);
  };
  let renderer, alpha = 0;
  function attach() {
    if (renderer === wl.renderer) return;
    renderer = wl.renderer;
    const draw = renderer.frame.bind(renderer);
    renderer.frame = (time, target, morph) => {
      const w = canvas.width, h = canvas.height;
      const seam = Math.round(w * p.f32[cut]);
      if (seam <= 0) return draw(time, target, morph);
      const view = target ?? canvas.getContext('webgpu').getCurrentTexture().createView();
      const left = withBaseline(() => {
        X.view(alpha, w, h);
        return draw(time, view, morph);
      });
      if (seam >= w) return left;
      X.view(alpha, w, h);
      return draw(time, view, morph, [seam, 0, w - seam, h]);
    };
  }
  p.inputs = { ...inputs, advance(dt) { playStep(); inputs.advance(dt); } };
  p.X = {
    ...X, key: record('key'), pointer: record('pointer'),
    tick() {
      withBaseline(() => {
        for (const [name, args] of events) X[name](...args);
        X.tick();
      }, true);
      events.length = 0;
      X.tick();
    },
    view(a, w, h) {
      attach();
      alpha = a;
      X.view(a, w, h);
    }
  };
  attach();
}
