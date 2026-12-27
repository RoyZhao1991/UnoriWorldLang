---
name: worldlang-story
description: 使用 UnoriWorldLang 创作、局部修改、验证和打包交互演示，或通过 wl.io 介入正在播放的作品。适用于原生 .wl 源码和离线 HTML 交付，传统 PPTX 排版另走相应流程。
---

在含 wl.mjs 的源码根目录使用 Node 22+。先找到作品入口和素材，分清用户提供的数据、可核查事实与假设。按讲解目的选择章节，给需要在变化后追踪的对象固定英文 id。页面的主题、公式和行为写进作品，不修改引擎来识别样例。

## 创作

- 查真实声明用 `node wl.mjs catalog 演示 --json` 或以用途、模块、符号检索。通用接口见 [演示参考](../../../docs/story/API.md)。普通演示可完全使用原生 presentation 声明。需要逐步模拟或三维镜头时叠加 [语言参考](../../../docs/LANGUAGE.md) 的 input、on tick、on view。绘制阶段只读模拟状态。
- 最小主文件可以是 `presentation {brand:"品牌", chapters:[{id:"opening",title:"观察结果",body:"说明",duration:8s}]}`。章节数组以逗号分隔。用对象节点组织图、文、指标和操作。需要用户主动改变参数时，给 controls 声明类型、单位、默认值和界限。
- 金额、计数和精确比率从 [账本](../../../docs/LEDGER.md) 导入。保持十进制字符串，在图形投影边界才转换。图表系列与指标引用相同字段。独立全量复算一次，测试缺失和零分母。公开来源注明日期，标出虚构示例。内嵌的字体和图片需要分发权。
- 用 `node wl.mjs refs main.wl --id profit` 查影响面。修改内联标题用 `node wl.mjs edit main.wl --id opening --field title --value '"替换标题"' -o revised.wl`。外置 JSON 修改对应字段。保留无关行为、源文件和输入顺序。

## 检验与交付

1. `node wl.mjs check main.wl --json`，先修首个错误位置。`node wl.mjs inspect main.wl` 查端口和对象。用前置、后置、事件序列声明行为契约，执行 `node wl.mjs contract main.wl`。未声明契约时该命令不报告通过。
2. `node wl.mjs web main.wl --verify --release --gpu-check -o demo.html`。附带第三方资产时加 `--notice 文件`。无 Chrome 环境时记录未测项。优化验证不能证明客户需求或美术质量。
3. 离线打开交付件，在桌面与窄屏操作。检查金额、文字换行、触控、按钮焦点、暂停后进度和返回书签。更换输入并复验相邻功能。使用浏览器报告的 `wl.io.diagnose()` 辅助定位，人工复看关键帧。
4. 现场操作参考 [宿主协议](../../../docs/story/HOST.md)。先查询可用能力与授权。区分实时修改、重新推演及平行对照。响应过期时重新读取状态，避免盲目重发。模型只参与理解与规划。
5. 交付源码、所需数据与可离线打开的单文件，说明操作、设备要求、已验范围和未验证的限制。
