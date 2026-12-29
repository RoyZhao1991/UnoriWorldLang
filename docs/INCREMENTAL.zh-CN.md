# 从一处声明改动交互、读数与提示

本轮从 `1fc8020` 继续。研发精力按增量开发 40%、智能演示 25%、通用数学编译器 20%、同画质性能 15% 安排。智能演示是首要应用，构思和艺术指导留给上层。画质和性能约束贯穿四线，允许编译器从同一份语义按数据依赖和硬件能力选择等价执行路径。

## 先看两次真实改动

[《弦环》原始需求](../tests/orbit-edit/BRIEF.md)要求添加三次与五次切换、可调刚度、独立复位、导数插值、中文读数和按键说明。保持原场景和演示样式。第二次把增减键改为 W/S，范围改为 0.25 至 0.875，默认值 0.625，步长 0.025，复位和操作提示随之变化。

| 任务 | WorldLang 新增行 Token | Three.js 新增行 Token | WorldLang 全文 | Three.js 全文 |
|---|---:|---:|---:|---:|
| 首次扩展，历史首稿 | 596 | 421 | 2327 | 3542 |
| 首次扩展，历史修订 | 521 | 421 | 2251 | 3542 |
| 首次扩展，状态声明版 | 501 | 421 | 2231 | 3542 |
| 后续改动，原显式写法 | 106 | 90 | 2250 | 3547 |
| 后续改动，状态声明版 | 39 | 90 | 2231 | 3547 |

- 首次扩展的新增源码仍多 19.0%，全文少 37.0%。不能用后一次的结果掩盖这个缺口。先前仅在内存合并面板和改样式得到的 436 未计入。
- 后续改动，WorldLang 在一个文件的一处改一行，Three.js 在两个文件的四处改五行。新增源码少 56.7%，全文少 37.1%。WorldLang 内部从手写到声明少 63.2% 新增行 Token。删除行、净增量和完整文件单列，不能用净增量代替开发工作量。
- 采用 o200k_base，按文件对 `git diff --minimal -U0` 新增整行含换行计数，修改位置按零上下文差异块计。保留两边原文、注释、字号和分区。Three.js 沿用既有实现，每次调刚度舍入为单精度。去掉舍入可减到 84，但 71,524 步有 65,608 步状态不同、8 次读数不同。
- 这是同一作品上的脚本复测。新写法和后续改动均未做独立盲测。AI 阅读上下文、生成、工具调用、修复与实际总 Token 均未测。没有可比较的首稿成功率和修复轮次统计。两次工作不足以证明总体目标。阶段目标仍为较 Three.js 全文和新增源码分别省 50%，实际 AI Token 省 40%，修改位置中位数不超过 2，首次通过率至少 90%。后续盲测应分开覆盖增加选项与读数、变更物理关系、跨屏适配和未见作品。

[源码与计数](../evidence/domains/cost.json) · [两种 WL 写法](../evidence/domains/reedit.json) · [Three.js 同改对照](../evidence/domains/reedit-three.json)

## 一份可执行的声明

[《弦环》](../examples/orbit-domains/world/main.wl)只需要在第二次改动中替换下面第一行。运动方程、光学、输入时序与排版由原程序控制。

```wl
@range(0.125,1.0,0.125) @keys("ArrowUp","ArrowDown") @reset("Digit0") state k:f32=0.5
@choices("三次","五次") @keys("KeyM") @reset("Digit0") state fifth:bool=false
```

```wl
@range(0.25,0.875,0.025) @keys("KeyW","KeyS") @reset("Digit0") state k:f32=0.625
```

- [声明检查](../src/domains.mjs)允许可写的标量 `state` 和 `output`。初值必须可常量求值。`@range` 的最小、最大和正步长必须同型，按增加、减少顺序分配两个键。整数在加减前做边界判断，浮点沿用 f32 运算。
- `@choices` 为 bool 提供按假、真排列的两个标签，或为 i32 提供 2 至 256 个从零起算的标签。i32 可以只有前进键，也可以有前进、后退两个键。首尾循环。bool 可独立使用一个切换键。共享复位键仅恢复参加该组的声明，其他状态保持。
- `{fifth.label}`、`{k.keys}`、`{k.reset}` 在 WL 文本中读取当前标签和按键。现有向量文字命令直接消费字符串编号，连续编号可由一次范围检查和偏移计算得到。演示正文可以通过公开输出写 `{outputs.band.label}` 和 `{outputs.gain.keys}`。舞台优先处理显式绑定的按键，未绑定的翻页键继续工作。编辑框、滑杆和按钮保留自己的输入行为。
- 编译器生成普通按键处理器，走现有的类型、写入权限、事件和优化验证。初值或声明异常、缺少提示来源、键位冲突分别报告 E0480、E0481、E0482。与手写按下事件冲突时定位双方。作者可以保留手写赋值，范围限制适用于声明的初值和自动步进。不会为其他赋值暗插截断。显式写入越界索引时标签为 `?`。当前没有一般性的全程序值域证明。
- 同一份编译器代码支持机械运动和[频段均衡实验](../examples/signal-gain/main.wl)。后者将状态直接作为输出，正文、分频图表和增益读数共享结果，滑杆控制全频增益。模拟控制量，无音频处理。1280×720 和 390×844 离线发布页通过方向键、焦点、复位、翻页、同步和边界测试。键位与按键提示从声明生成，图表字段、标签、布局和章节由作者指定。多页面控件的任意自动绑定和跨领域盲测仍待补齐。

## 修改前检查影响范围

```sh
node wl.mjs inspect examples/orbit-domains/world/main.wl --domains
node wl.mjs inspect examples/orbit-domains/world/main.wl --impact k
node wl.mjs inspect examples/signal-gain/main.wl --impact band
node wl.mjs inspect examples/heat-contact/main.wl --equations --focus seam
printf '%s\n' '{}' '{"text":"state x:i32=true"}' '{"text":null}' | node wl.mjs check examples/orbit-domains/world/main.wl --session
```

[影响查询](../src/impact.mjs)给出声明、直接读写、按键提示、调用与事件路径和可定位的演示标签引用。重名时用模块限定。它不判断运行分支是否发生，无法追踪任意宿主逻辑。要经过其他状态追踪间接数据流，可加 `--through` 和可选的 `--to 名称`，例如 `node wl.mjs inspect examples/form-order/main.wl --impact gap --through --to main.figure`。

检查会话从标准输入逐行接收 JSON，回复诊断以及本轮重新分词与复用的模块。`{}` 检查当前版本，`text` 提供内存全文，`file` 可指定相对于入口文件目录的模块。设 `text` 为 null 可解除覆盖。不会写源文件。默认缓存至多 128 个模块、200 万个字符。《弦环》改一处重分词 1 个模块，另 6 个复用。默认沿用逐次重验。可在会话内发送精确的局部替换，另可开启[函数检查复用实验](OPT24-CHECK.zh-CN.md)。

[方程追溯](EQUATION-TRACE.zh-CN.md)复用已有网络求解与公式打印。可按物体、物体对、探针和发布读数查找生成的关系和守恒式，包含无显式探针的配对。热、电、光等四个作品的指定查询输出从 1822 减到 495 Token。27 组完整方程文本逐字节保持不变。本轮新增的是静态追溯，未增加基础定律，也未补齐运行时关系重建与作者覆盖的动态追踪。

## 保真与性能边界

首次扩展逐步核验 20,672 步，另在浏览器测 27 帧，状态声明版与历史修订版画面、文字和排版框一致。后续修改两份 WL 对照 71,524 步，含 47,034 个运行插值步、312 次复位和 429,144 条绘制命令。与 Three.js 比较时，整步的 13 个状态、绘制输入和读数一致。另测 73 帧原生 1280×720，含边界、反向、暂停和复位。跨实现逐帧比较三维 HDR 和 SDR 像素哈希，文字分别核对内容和边界。两边 HUD 的布局和分隔符沿用各自原件。整步测量不代表跨引擎插值全等。

[三方性能复核](PEERS-NEXT.zh-CN.md)在冻结的 `1fc8020` 上使用等价光学工作量和各自渲染器，与上述源码改动任务分开。1080p 和 4K 吞吐对 Three.js 分别为 0.9789 和 0.9441 倍，对 Babylon.js 分别为 1.0093 和 0.9941 倍。4K 对 Three.js 提交后平均每帧多等 0.3951 毫秒，扣除 CPU 节约后净慢 0.3482 毫秒。4K 全屏预乘的内部候选虽降低中位数，P99 升到 8.390 毫秒，保留原实现。逐场景不落后和综合 1.5 倍目标均未达成，原生最佳材质对标仍待验。

[换字路径](INK-WARM.zh-CN.md)保留预载沧循体和提前计算三维字形配对，重跑中断、反向切换、缩放和 HDR 检查。07.03 仍需验证多光路、有限光源与复杂组合，暂不开展单个画面调参。10.05 的跨实体设备实测在发布前完成。验证记录保留源码、计量和哈希，不保存临时录像。

## 复核

使用 Node.js 22，计数需要 js-tiktoken，Three.js 页面重建需要 r180。外部依赖安装在仓库外，`NODE_PATH` 指向分词器所在的 node_modules，`WL_PEER_MODULES` 指向含 three 的 node_modules。首次回放下列命令的前三项无需上述扩展库。浏览器测试需要硬件 WebGPU。

```sh
node --test tests/domains.test.mjs tests/check-session.test.mjs tests/impact.test.mjs tests/equation-trace.test.mjs
node tests/domains/audit.mjs
node --test --test-concurrency=1 tests/domains.browser.test.mjs tests/ink-warm.browser.test.mjs
node tests/domains/audit.mjs --tokens --peer
WL_FOCUS_TOKENS=1 node --test tests/equation-trace.test.mjs
node tests/orbit-edit/gate.mjs --domains
node tests/orbit-edit/offline.mjs --domains
```

`node tests/domains/audit.mjs --capture` 在本机重新采集后续改动的浏览器样本，全部核对通过后覆盖 [73 帧记录](../evidence/domains/reedit-gate.json.gz)。首次扩展记录保存在 [27 帧记录](../evidence/domains/gate.json) 和 [离线交互](../evidence/domains/offline.json)。非线性、空间和演化验收与 [1fc8020 历史记录](../evidence/1fc8020) 逐项比较，仅编译器指纹改变。
