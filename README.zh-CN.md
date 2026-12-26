# UnoriWorldLang

[English](README.md) · [语言参考](docs/LANGUAGE.md) · [实测报告](REPORT.md) · [Apache-2.0](LICENSE)

UnoriWorldLang 是沧循（Unori）的开源编程语言组件，用于编写可交互的三维场景和动画。可以单独运行，无需安装沧循客户端或登录账号。

在 `.wl` 文件里定义场景、运动、镜头和交互。编译器会生成包含模拟逻辑、着色器、网格与空间索引的 WebAssembly 文件。浏览器通过配套的 WebGPU 运行时绘制画面。

| 动画短片 · First Light at the Orrery | 可玩示例 · Skerry |
| --- | --- |
| [![天文仪与晨光](evidence/film-3.jpg)](examples/orrery/main.wl) | [![小岛上的滚动游戏](evidence/game-1.jpg)](examples/skerry/main.wl) |

## 用浏览器打开

[下载《双星之舞》，用浏览器离线打开](https://github.com/RoyZhao1991/UnoriWorldLang/raw/refs/heads/main/examples/binary/index.html)

制作端使用 Node.js 22 或更高版本，无需安装依赖。只需要把生成的 HTML 文件发给接收者。用现代浏览器直接打开，首次播放也可以离线。

```sh
git clone https://github.com/RoyZhao1991/UnoriWorldLang.git
cd UnoriWorldLang
node wl.mjs web examples/binary/main.wl --verify -o Binary.html
node wl.mjs web examples/orrery/main.wl --verify -o Orrery.html
node wl.mjs web examples/skerry/main.wl --verify -o Skerry.html
```

[双星之舞](examples/binary/main.wl) 使用 WebAssembly 和矢量图形，关闭 GPU 加速也能运行。拖动滑块改变质量比、间距和轨道倾角，拖动星图调整视角。左右方向键切换章节，上下方向键调整参数，空格暂停，R 重置。

![双星之舞](evidence/binary.png)

三维短片和游戏需要浏览器支持 WebGPU。三维层按实际负载调整内部渲染分辨率，矢量层独立绘制文字、线条和曲线。[查看浏览器实测及限制](docs/WEB.md)。

## 本地开发预览

准备 Node.js 22 或更新版本，以及支持 WebGPU 的浏览器。项目使用 Node 内置模块，无需安装依赖。

```sh
npm run film
```

打开终端打印的本地地址。短片播放时，按空格暂停或继续，用方向键快进或回退，按 R 重播。按 Ctrl+C 关闭本地服务器。

运行 `npm run game` 启动游戏。用 WASD 或方向键移动，空格跳跃，拖动鼠标转动镜头，滚轮缩放，点击发出脉冲，按 R 重新开始。

试着调整 [游戏源码](examples/skerry/main.wl) 里的 `GRAVITY`，再刷新浏览器。跳跃轨迹会跟着改变。

## 编译与验证

```sh
node wl.mjs check examples/skerry/main.wl
node wl.mjs build examples/skerry/main.wl -o skerry.wasm
node wl.mjs exec examples/skerry/main.wl --ticks 480
node wl.mjs verify examples/skerry/main.wl
```

`npm test` 运行自动化测试。浏览器测试需要 Chrome 和可用的硬件 WebGPU 适配器。若程序找不到 Chrome，可将环境变量 `CHROME` 指向浏览器可执行文件。

当前版本为实验性 MVP。校验器检查特定程序的中间表示变换。详见[验证范围](docs/IR.md)和[实测限制](REPORT.md)。运行时请使用可信源码。性能数据来自特定设备，帧耗时会受场景、分辨率和机器负载影响。

`npm run verify` 校验三个示例。运行 `npm run bench` 可复测性能并与 `baseline/` 对照，结果会覆盖 `evidence/` 中的测量文件。

## 项目

由 [Roy Zhao](https://github.com/RoyZhao1991) 发布，采用 [Apache License 2.0](LICENSE)。
