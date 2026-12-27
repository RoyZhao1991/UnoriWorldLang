// A single source for the authoring catalog and constant-range diagnostics.
// Bounds on vector channels apply per component. HDR emission has no ceiling.
export const controls = {
  albedo: {help:'Linear RGB, hex colours decode from sRGB. Use glow for emission.'},
  normal: {help:'World-space unit normal. Start with f.normal.'},
  rough: {min:0,max:1,help:'Base lobe width. Smooth 0.12, satin 0.4, matte 0.8. Effective minimum 0.06.'},
  metal: {min:0,max:1,help:'Dielectric 0, bare conductor 1. Intermediate values mix coverage.'},
  glow: {help:'Linear emitted radiance. Independent of the sun.'},
  ao: {min:0,max:1,help:'Indirect visibility. 1 for open surfaces, lower for cavities.'},
  mirror: {min:0,max:1,help:'Planar reflection strength. Supply reflection {normal, height}. Metal 1 and mirror 1 give a silvered mirror. Literal mirror 1 and rough 0 select full resolution.'},
  unlit: {help:'Use glow without lighting. Use a display material for colour-managed content.'},
  clearcoat: {min:0,max:1,help:'Varnish coverage. Leave at 0 for uncoated surfaces.'},
  opacity: {min:0,max:1,help:'Use a blend material for partial coverage.'},
  ior: {min:1,help:'Refractive index of the base. Water 1.33, common polymers about 1.5.'},
  coat_rough: {min:0,max:1,help:'Width of the top reflection. Requires clearcoat. Effective minimum 0.06.'},
  sheen: {min:0,max:1,help:'Grazing fibre response, disabled on pure metal.'},
  particle: {help:'Single scattering for suspended particles. Set opacity from optical depth, albedo from scattering colour. Skips the solid surface lobes. Use blend.'},
  phase: {min:-0.95,max:0.95,help:'Particle scattering. 0 isotropic, positive forward, negative backward. Start at 0.35 for mist.'},
  scatter: {min:0,max:1,help:'Diffuse wrap by RGB channel, disabled on pure metal.'},
  coat_normal: {help:'World-space outer normal. Zero follows normal before base microrelief.'},
  film_weight: {min:0,max:1,help:'Coverage of an outer liquid film (IOR 4/3). Preserves any varnish underneath. Use finish.film.'},
  film_rough: {min:0,max:1,help:'Liquid reflection width, independent of the varnish and substrate.'},
  film_normal: {help:'World-space film normal. Zero follows the outer solid interface.'},
  film_depth: {unit:'optical depth',help:'One-way RGB optical depth of the liquid at normal incidence.'},
  coat_depth: {unit:'optical depth',help:'Nonnegative RGB extinction times film thickness. Use finish.glaze for measured one-way linear RGB transmission.'},
  scene_reflection: {min:0,max:1,help:'Use a current-frame screen reflection. Smooth surfaces only. Misses use reflection_box / reflection_sphere volumes before the environment.'},
  coat_height: {unit:'world length',help:'Independent microrelief for clearcoat. Zero gives a smooth film.'},
  anisotropy: {min:-1,max:1,help:'Stretch highlights along tangent (+) or across it (-). Supply tangent or grain.'},
  tangent: {help:'World-space fibre axis. An explicit nonzero tangent overrides grain.'},
  grain: {help:'Continuous scalar coordinate increasing along fibres, e.g. f.local.x. Its surface gradient gives the tangent.'},
  height: {unit:'world length',help:'Signed microrelief, e.g. 0.0002 for 0.2 mm at metre scale. No silhouette change.'}
};

export const mediumControls = {
  normal:controls.normal, ior:controls.ior, rough:controls.rough,
  absorption:{unit:'1/m',help:'Nonnegative RGB absorption. Larger red values remove red first. Use linear coefficients.'},
  scattering:{unit:'1/m',help:'Nonnegative RGB scattering. Increases haze and reduces direct visibility.'},
  thickness:{min:0,unit:'m',help:'Thickness measured along the geometric normal. Zero traces to visible opaque geometry. Use a positive value for a finite sheet.'},
  phase:{min:-0.95,max:0.95,help:'Scattering anisotropy. Zero is isotropic, positive favours light travelling toward the eye.'},
  crest_path:{min:0,unit:'m',help:'Sun path through a wave crest. Zero disables the additional transmitted sunlight.'},
  pixel_variance:{min:-1,help:'Local slope variance from subpixel samples. A negative value selects the screen derivative estimate.'},
  slope_variance:{min:0,help:'Unresolved slope variance per tangent axis. std/waves derives this from the pixel footprint. Keep rough for the material finish.'},
  focus_normal:{help:'Low-frequency world normal for a stable focusing footprint. Zero uses the shading normal.'},
  boundary:{help:'Set true on a two-sided free surface enclosing Camera.immersion. Waterline and extinction are shared by std/basin.'},
  coverage:{min:0,max:1,help:"Fraction of the surface present. Open samples keep their original colour and depth. Use for a tearing sheet, not to control turbidity."},
  foam:{min:0,max:1,help:'Aerated surface coverage. Replaces transmission with diffuse return under local lighting.'},
  caustics:{min:0,max:1,help:'Approximate focusing on visible submerged surfaces. Start at zero for flat glass.'}
};
