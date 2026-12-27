# Material sources

The following textures are derived from [Poly Haven assets distributed under CC0](https://polyhaven.com/license).

* `asphalt` · [asphalt_01](https://polyhaven.com/a/asphalt_01) · Dario Barresi, Charlotte Baglioni · 256²
* `grain` · [rough_wood](https://polyhaven.com/a/rough_wood) · Rob Tuytel · 512²
* `oxide` · [rusty_metal_04](https://polyhaven.com/a/rusty_metal_04) · Amal Kumar · 256²

Input maps are the aligned 1K PNG Diffuse, nor_gl and arm images. WorldLang’s toolkits/materials/bake.mjs reduces these in linear light, converts the normals to the normal_dx convention, and incorporates normal variance into roughness. The compiler embeds the resulting maps in the offline work.
