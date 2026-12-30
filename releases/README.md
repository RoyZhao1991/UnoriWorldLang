# WorldLang v0.12.0-alpha.2

这是面向实际创作和二次开发的阶段性预发布版。编译器、标准库、验证器、运行时与 `wl.mjs` 对应开发基线 `a7e98f4bfd03fe55bb4ff70d1fb162c2ff0784d1`。建议项目锁定版本并保留已发布的 HTML，升级时用同一组输入重放验证。

## 选一个下载

- [开发包](https://github.com/RoyZhao1991/UnoriWorldLang/releases/download/v0.12.0-alpha.2/WorldLang-0.12.0-alpha.2-SDK.zip)含编译器、标准库、运行时、示例、素材和语言文档。解压后阅读包内 README。普通开发需要 Node.js 22 或更新版本。
- [离线体验包](https://github.com/RoyZhao1991/UnoriWorldLang/releases/download/v0.12.0-alpha.2/WorldLang-0.12.0-alpha.2.zip)包含六个交互演示和本地测试器。完整解压后用支持硬件 WebGPU 的 Chrome 或 Edge 打开 `index.html`。
- [发布页](https://github.com/RoyZhao1991/UnoriWorldLang/releases/tag/v0.12.0-alpha.2)提供两个 ZIP 的 SHA-256 文件。随版回归测试和工具源码在[独立分支](https://github.com/RoyZhao1991/UnoriWorldLang/tree/test/v0.12.0-alpha.2)。[上一个测试版](https://github.com/RoyZhao1991/UnoriWorldLang/tree/test/v0.12.0-alpha.1)继续保留。

## 相对 alpha.1 的变化

1. WebKit 路径按物理着色器模块计数，默认最多复用 8 次。同一管线的两个阶段共用一个模块时只计一次。保留原有编译校验、资源绑定和边界检查。大场景可使用材质依赖、着色器拆分和管线复用减少重复准备。
2. 编译器可在证明依赖和精度条件成立时复用表达式、简化循环和索引计算、识别跨阶段的重复运算。普通 .wl 作品不需要额外开关。新增渲染计划查询，运行页支持 JSON 诊断。
3. 新增普通三维程序内嵌字体、多点触控、场景资源复用与恢复，以及 `std/sweep` 匀速平移轴对齐包围盒的连续相交查询。可从 `examples/two-hands`、`examples/sweep` 和 `examples/heat-contact` 开始。
4. 开发包可直接检查、运行和导出 .wl。离线工具中《弦环》改用三端独立控制器和独立着色实现。画质核验与计时分开。

## 开始创作

在开发包或仓库根目录执行下列命令。

```sh
node wl.mjs check examples/equation-orbit/main.wl
node wl.mjs web examples/equation-orbit/main.wl --verify --release -o orbit.html
node wl.mjs inspect examples/nightport/main.wl --render-plan --viewport 1920x1080 --focus Asphalt
```

## 已知限制

- 开发包的 79 个示例入口中有 78 个可直接检查。《Mira》附带可播放的预编译页面，从源码重建时需按 `toolkits/gnm/README.md` 单独生成角色骨骼文件。
- 跨实体设备一致性、多光路焦散、有限光源和稳定 4K 帧时仍待验。暂不承诺所有 Safari、移动端或内置浏览器都能运行，当前发行仍依赖 WebGPU。
- 近期跨阶段优化在四组镜头、几何、灯光与反射同时变化的作品里没有新增消元。不能用基础编译优化的收益代替这一结果。
- Apple M4、Chrome 159、WebGPU 上，独立候选只有《弦环》1080p 和 4K、《频谱浮雕》4K 通过动态三端对照。《弦环》两档吞吐均低于本轮 Three.js 候选。《频谱浮雕》1080p 重绘存在漂移。《夜港》《潮汐放映社》的独立实现仍有像素差异，未纳入排名。没有达成全面领先或综合 1.5 倍目标。
- 反馈时请注明本版本、浏览器、硬件与复现步骤。可附经过检查的最小 .wl 和 JSON 诊断。无需上传完整项目或录像。

## 从源码重新打包

完整检出对应版本后，在仓库根目录使用 Python 3 构建开发包。离线体验包还需 Node.js 22+、npm 和 Chrome。

```sh
python3 releases/sdk.py
cd toolkits/cross-device
npm ci
npm run build
npm run smoke
python3 pack.py
```

校验 ZIP 时在文件所在目录对对应的 `.sha256` 文件执行 `shasum -a 256 -c 文件名`。压缩库版本可能影响整包摘要，可再对照包内清单逐项复核。
