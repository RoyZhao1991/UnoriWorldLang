# WorldLang 开发包 · 0.12.0-alpha.2

解压后在本目录打开终端。使用 Node.js 22 或更新版本。编写、检查和导出普通作品无需安装 npm 依赖。浏览器播放三维作品需要硬件 WebGPU，建议先用近期桌面版 Chrome 或 Edge。请保留目录结构，编辑时另存自己的作品。

## 从一个能运行的例子开始

```sh
node wl.mjs check examples/equation-orbit/main.wl
node wl.mjs web examples/equation-orbit/main.wl --verify --release -o orbit.html
```

在浏览器打开 `orbit.html`。左右键调视角，T 调弹性，L 调灯光，R 反向，空格暂停。要进入本地开发预览，运行 `node wl.mjs run examples/equation-orbit/main.wl` 并打开终端给出的本地地址。用 Ctrl+C 结束预览。

## 其他示例

随包的 79 个 `examples/**/main.wl` 入口中，78 个可直接执行 `node wl.mjs check`。《Mira》可打开 [预编译页面](examples/motion/index.html)体验。要从源码重建它，请先按 [GNM 工具说明](toolkits/gnm/README.md)生成 `examples/motion/performer.wlrig`。该可选角色模型需单独准备。

示例目录中的已有 HTML 可能来自此前版本。验证本版效果时，请从 .wl 重新导出并使用新的文件名，或使用本次构建的六个离线演示。

## 修改和诊断

```sh
node wl.mjs --help
node wl.mjs docs "camera" --compact
node wl.mjs inspect examples/nightport/main.wl --render-plan --viewport 1920x1080 --focus Asphalt
node wl.mjs web examples/nightport/main.wl --verify -o nightport.html
```

在开发页地址后加 `?diagnostics=1`，再在浏览器控制台执行 `JSON.stringify(window.wl.diagnostics(), null, 2)`。反馈问题时请带上版本、复现步骤、最小可公开的 .wl、浏览器与 GPU 信息。检查输出中的项目名称及路径后再分享。计时请关闭诊断。

## 开发资料

- [AI 开发指南](docs/AI-GUIDE.md) 和 [语言手册](docs/LANGUAGE.md)
- [渲染计划](docs/RENDER-PLAN.zh-CN.md) 和 [运行时诊断](docs/RENDER-DIAGNOSTICS.zh-CN.md)
- [字库](docs/VECTOR-FONT.zh-CN.md)、[多点触控](docs/TOUCH-INPUT.zh-CN.md)和[连续碰撞](docs/SWEEP.zh-CN.md)
- [版本说明](RELEASE.md)及[完整源码、测试和实验资料](https://github.com/RoyZhao1991/UnoriWorldLang/tree/test/v0.12.0-alpha.2)

开发包保留源码和示例所需的素材与许可。部分手册引用仓库中的测试、历史证据及独立工具，这些内容请在相应源码分支查看。可选的资产导入和压缩工具有自己的依赖。运行 `npm test` 验证随包的十个示例。所有文件的校验值见 `manifest.json`。
