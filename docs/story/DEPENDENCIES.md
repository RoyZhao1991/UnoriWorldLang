# D11　第三方依赖、素材与分发声明

范围为 [任务书](BRIEF.md) 第 16、19 章，演示协议 1。核查引擎基于 `9dede0e`，另含本轮示例和测试工具。[根包](../../package.json) 版本字段仍为 0.11.0，具体构建以交付索引中的源码提交为准。清单依据本地源码、锁文件、已安装包的声明和作品内的实际声明编制。**接收者只需离线 HTML 和兼容浏览器。** 重建 V01 至 V06 使用 Node.js 22+ 和随源码交付的材料，无需安装下述转换器、模型或分词器。

## 交付时保留什么

|交付物|内容与核对方法|
|---|---|
|单文件作品|保留 HTML 里的 `template#world-notices`。发布时用 `web --release`，省略 `--stream`。单独输出的 Wasm 用 `world.notices` 自定义段。两者均由[编译器](../../src/compile.mjs)合并项目许可、骨架内声明和作者提供的 `--notice` 文件。|
|源码包|保留 [Apache-2.0](../../LICENSE)、[项目声明](../../NOTICE)、各素材下述声明及修改记录。[编译产物例外](../../LICENSE-EXCEPTION)仍是未生效的草案。[品牌说明](../../TRADEMARKS.md)单列。不要把依赖安装目录、虚拟环境、原始模型、测试临时语音或私钥打入 ZIP。|
|工具安装包|本次交付源码、锁文件和[本地工具声明](notices/TOOLS.txt)。若另行分发预装工具或原生二进制，按目标平台逐包补核许可、归属、修改说明、相应源码和可替换库等要求。清单没有覆盖所有平台二进制的再分发材料。|

本机用 Node.js 22.22.2、npm 10.9.7。根包没有声明 npm 依赖。[页面打包器](../../src/web.mjs)按功能内联项目的 JavaScript、Wasm、WGSL 和资源。二维页面使用浏览器的 DOM、SVG、Canvas 等接口，三维需要 WebGPU，声音由浏览器解码和播放。机器上的系统字体只按族名请求，缺少时回退，换行和度量可能变化。没有随作品复制系统字库、浏览器或模型服务。外接宿主可额外提供实时操作和新组件。

## 随作品进入的素材

|来源与版本|实际用途、保留项和替代选择|
|---|---|
|V01 至 V06|[发布会](../../examples/launch/build.mjs)由自绘笔画和程序化几何生成标题、标志及粒子。[年报](../../examples/annual/ledger.json)为虚构预算 `annual-plan` v1，现场演示复用该账本和机械模块。机械、振子、街区使用项目模型和公式。六作的现有入口未引用下面的 GNM、Tide SC 或外部贴图。替换真实数据、照片、商标、讲解音频时，逐项记录来源、版本、改动和分发条件。|
|[排版样例](../../examples/typebook/main.wl) 的 Noto Sans SC 2.004 子集|[Tide SC 400](../../examples/typebook/Tide.json) 和 [700](../../examples/typebook/TideBold.json) 为改名后的 WOFF2。源字体散列、覆盖表分别见清单。保留 [Adobe 版权及 SIL OFL 1.1 全文](../../examples/typebook/OFL.txt)，字体继续按 OFL 分发，不单售字体，不用保留名 Source 命名衍生字体。重建 HTML 时显式附上 OFL，命令见下。也可使用系统回退或另一套允许裁剪和嵌入的字体，复测缺字和换行。|
|[材质来源](../../examples/shared/maps/SOURCES.md) 中的 Poly Haven CC0 贴图|三套源图为 Dario Barresi、Charlotte Baglioni 的 asphalt_01，Rob Tuytel 的 rough_wood 和 Amal Kumar 的 rusty_metal_04。1K 输入经降采样、法线转换和粗糙度调整，生成 256、512、256 像素方图各三张。源码保留来源表，旧作品按需嵌入像素。可用 [bake](../../toolkits/materials/README.md) 程序化生成同通道贴图。|
|[骨骼示例](../../examples/motion/main.wl) 的 Google GNM Body 4.0|几何、关节和权重经转换，另作形体、表情、服装和配件。保留 [Google LLC 2026、转换说明及 Salvador Medina 2022 舌部网格 MIT 全文](../../toolkits/gnm/NOTICE) 和根目录 Apache-2.0。可换成本方制作的同格式骨架并重配关节索引、形变和动作。|
|其他素材|[拨杆](../../toolkits/assets/fixture.mjs)从程序化 GLB 转换，含两份 OBJ、一份骨架和贴图。[顶饰](../../examples/orrery/finial.obj)标记为项目原创。[北京示例](../../examples/beijing/story.json)的资料页列出北京市政府和北京国资公司的披露日期及原文链接，点击查阅原文需联网。保留出处和示意说明，品牌背书或原文素材复用另行核对。|

[资产转换器](../../toolkits/assets/import.mjs)接收 glTF 的 `asset.copyright` 和作者给出的 `--notice FILE`。有文本时检查输出的 `NOTICE.txt`、清单和生成的骨架。发布时把该文件交给 `wl web` 或 `wl build`，尤其注意没有骨架的图像和模型。该参数可重复使用。普通图片、字体和音频的使用条件无法由文件名推断。若拿不到适用声明，改用来源可核验的自制资源。

## 创作、转换与评测工具

[锁文件](../../toolkits/assets/package-lock.json)包含 59 个 npm 包条目，含 28 个可选项。本机 macOS arm64 安装 36 项。逐包版本、许可、安装情况、两种 sharp 预编译包的组件表及主要工具声明见 [TOOLS.txt](notices/TOOLS.txt)。无需把该工具清单嵌入每份作品。

|阶段与组件|用途及本地许可记录|省略或替代方法|
|---|---|---|
|导入 · `@gltf-transform/core` 4.5.1、`gl-matrix` 3.4.4|MIT。读取 glTF/GLB 访问器、节点与绑定，执行矩阵、四元数和法线变换。|直接使用已转换的 [原生资源](../../examples/imported/manifest.json)，或导出 OBJ 和 WorldLang 变换。单独 OBJ 不保留骨骼动画。|
|建模 · `manifold-3d` 3.3.2|Apache-2.0。仅作者端使用 Wasm 布尔运算和截面工具。|预烘焙封闭网格，或用原生参数化造型，重查拓扑、尺度和法线。|
|图像 · `sharp` 0.35.6|Apache-2.0。图像解码、SVG 栅格化和 PNG 输出。本机 `@img/sharp-libvips-darwin-arm64` 1.3.5 标记 LGPL-3.0-or-later，实际 libvips 8.18.8。可选的 `@img/sharp-wasm32` 0.35.6 标有 Apache-2.0、LGPL-3.0-or-later、MIT。|预先转为项目支持的 PNG，使用 [Node 内建路径](../../toolkits/materials/bake.mjs)。其他平台按各自包核对。|
|字体 · [FontTools 4.69.1、Brotli 1.2.1](../../toolkits/fonts/requirements.txt)|两包主许可为 MIT。Python 脚本实例化字重、改名、裁剪及压缩。FontTools 的测试字体另有 `LICENSE.external`。本地环境还有 zopfli 0.4.3（Apache-2.0），项目未将其列为必装项。|直接取现成子集。重做见[排版说明](../TYPOGRAPHY.md)，替换为 subset-font 时重测覆盖与字重。|
|人体转换 · [NumPy 2.x](../../toolkits/gnm/requirements.txt)|仅 Python 3.12+ 的 GNM 适配器使用。要求 `>=2.0,<3`，未锁补丁版。本次未安装，启用前按实际 wheel 核对 BSD-3-Clause 和附带数值库的声明。|直接使用已转换骨架，或选用自有模型。|
|可选压缩 · Terser|[CLI](../../wl.mjs) 仅在 `web --release --minify` 动态导入，要求 5.31+，[发布文档](../RELEASE.md)举例 5.39.0。本次未安装，启用前按实际包核对 BSD-2-Clause 和传递依赖。|省略 `--minify`，使用内置压缩。|
|AI 对照 · `js-tiktoken` 1.0.21、`base64-js` 1.5.1|[评分器](../../tests/story/ai/score.mjs)使用 `o200k_base` 分别计量材料、查询和代码。独立评测目录的包元数据和锁文件均标 MIT。前者本地发行包未附完整许可文本，不随源码转发其代码或词表。后者的 MIT 全文见附件。|换用同编码的计数器时，先在同一批输入上逐项对齐。该结果只覆盖评分文件，不能视为完整模型用量。|
|辅助检查 · PyYAML 6.0.5|MIT。评测环境另装的 YAML 检查工具。评分器、编译器和作品均未导入。|可另用兼容的 YAML 校验器检查 Skill 配置。|

[账本复算](../../toolkits/ledger/reference.mjs)、材质烘焙和[宿主组件](../../toolkits/host/component.mjs)使用项目源码和 Node 内建模块。[字体排版](../TYPOGRAPHY.md)和[图表](../CHARTS.md)评估过 Pretext、HarfBuzz、Yoga、Taffy、D3 与 d3-sankey。作品复用浏览器排版和项目 SVG 实现。HarfBuzz 另见作者端 libvips 组件表。

[浏览器回归](../../src/chrome.mjs)、`--gpu-check`、轮廓提取和宿主回放需本地 Chrome 或 Chromium，可用 `CHROME` 指定程序。[旧版对照记录](../../evidence/story/legacy.json)为 HeadlessChrome 159。历史版本抽取还需 Git 历史及 tar。跨浏览器字体探测另需 macOS 14+、Xcode 命令行工具提供的 Clang 和系统 Cocoa、WebKit，媒体测试临时调用 `say` 的 Tingting 语音，其他平台的媒体回退用测试波形。系统组件和临时录音不在作品内。

## 在干净目录复查

以下命令均从源码根目录执行。已有资源可离线构建。首次安装可选软件或获取模型需要网络或预备的本地副本。

```sh
node wl.mjs web examples/annual/main.wl --release --verify -o annual.html
node wl.mjs web examples/typebook/main.wl --release --verify \
  --notice examples/typebook/OFL.txt -o typebook.html
node --test tests/license.test.mjs tests/rig.test.mjs
```

如要重做转换或对照计数，按需选择下列命令。[资产说明](../ASSETS.md)列有导入实例。评分前把 `trial_dir` 设为已准备好 `toolchain` 和答卷的实验目录。第二个路径用于解析独立安装的包。

```sh
npm ci --prefix toolkits/assets --ignore-scripts
node --test toolkits/assets/checks.mjs

qa_dir="$(mktemp -d)"
npm install --prefix "$qa_dir" --ignore-scripts --save-exact js-tiktoken@1.0.21 base64-js@1.5.1
node tests/story/ai/score.mjs "${trial_dir:?请指定实验目录}" "$qa_dir/package.json"
```

### 旧 motion 示例的两种重建方式

**需离线重建旧示例时，源码 ZIP 可按原路径补入转换后的 `examples/motion/performer.wlrig`，并保留前述声明。** 该文件按 [.gitignore](../../.gitignore) 排除，普通 `git archive` 不含它。播放现成的 [motion/index.html](../../examples/motion/index.html) 以及重建 V01 至 V06 都无需这个额外文件。已备好骨架和 `controls.wl` 时直接执行 `node examples/motion/build.mjs`。

本次核对的骨架为 12,196,646 字节，SHA-256 为 `490e78f17d13bc9d024bee4ed8eae6ab3f9af84af0f068a168b22bc4fac992f2`。其中 `notices` 第一项与 [GNM 声明](../../toolkits/gnm/NOTICE)一致，第二项记录原始模型 URL 和 SHA-256。此散列只标识当前骨架副本。

**从纯 Git 源码重做骨架**时，遵循 [GNM 工具说明](../../toolkits/gnm/README.md)。下列命令会重写示例目录的 `controls.wl`、骨架和页面。已有匹配原件时，预置到 `.venv/gnm_body.npz` 并跳过 `--fetch`。适配器在本地校验 [固定版本及散列](../../toolkits/gnm/body.py)，不会把原始 NPZ 打进作品。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r toolkits/gnm/requirements.txt
.venv/bin/python toolkits/gnm/body.py --model .venv/gnm_body.npz --fetch
.venv/bin/python examples/motion/make.py .venv/gnm_body.npz
node examples/motion/build.mjs
node --test tests/license.test.mjs tests/rig.test.mjs
```

本次声明检查通过 5 项 Node 测试。另以内存编译检查六作、北京示例、导入样例、排版样例和骨骼样例，十份 HTML 均包含项目声明及许可，后两份分别核对了 OFL 和 GNM 文本。未重新下载模型或验证由 NPZ 重新生成的字节一致性。
