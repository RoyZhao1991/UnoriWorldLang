# P0 功能及专项追踪

对照[任务书](BRIEF.md)第 07 至 14 章。34 个小节拆成 306 条功能，另列 28 个专项。通过仅指各编号所列样本或明确要求的评估。第 11 章额外冲突组合、异平台实体设备与显示延迟的未验范围单列，计数不表示整体验收完成。

- 运行时版本为 `3991677`。[Node 319 项](../../evidence/story/final-node.tap)、[浏览器 93 项](../../evidence/story/final-browser.tap)、[资产 5 项](../../evidence/story/final-assets.tap) 通过。早期专项数值以对应审计的记录版本为准。六作见[构建](../../evidence/story/build.json)及[离线巡检](../../evidence/story/tour.json)。
- 测试简称指 `tests/名称.test.mjs`。tour、font-probe、unseen 位于 `tests/story`，checks 为 `toolkits/assets/checks.mjs`，replay 为 `toolkits/host/replay.mjs`。同目录的实现文件省略重复路径。
- 证据链接对应审计表同编号行。08 的功能按小节查[控制审计](CONTROL-AUDIT.md)、[接口](HOST.md)及[评测](EVALUATION.md)。08.05 核对宿主职责分离。生产接入另验。
- **未验**　跨操作系统的实体设备。01.01.10 仅测同机两种浏览器引擎、三种视口和两档 DPR。[交互复审](INTERACTION-AUDIT.md)另列拖动与 AI 争写的连续回放。08 的计时到绘制机会，实际屏幕响应另验。


## P0-01.01

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-01.01.01|字体、字号、字重、字距、行距。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|typography.browser continuity.browser|[交互 L62](INTERACTION-AUDIT.md#L62)|通过|改字体后重测回退与行框|
|P0-01.01.02|中英文及多语言混排。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|typography.browser|[交互 L63](INTERACTION-AUDIT.md#L63)|通过|改字体后重测回退与行框|
|P0-01.01.03|字体回退与缺字处理。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|continuity.browser|[交互 L64](INTERACTION-AUDIT.md#L64)|通过|改字体后重测回退与行框|
|P0-01.01.04|段落、对齐、缩进、换行。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|continuity.browser|[交互 L65](INTERACTION-AUDIT.md#L65)|通过|改字体后重测回退与行框|
|P0-01.01.05|富文本与局部样式。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|typography.browser|[交互 L66](INTERACTION-AUDIT.md#L66)|通过|改字体后重测回退与行框|
|P0-01.01.06|数字格式化及动态数值更新。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|continuity.browser|[交互 L67](INTERACTION-AUDIT.md#L67)|通过|改字体后重测回退与行框|
|P0-01.01.07|横排与竖排能力。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|typography.browser|[交互 L68](INTERACTION-AUDIT.md#L68)|通过|改字体后重测回退与行框|
|P0-01.01.08|高分辨率及不同缩放比例下的清晰显示。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|font-probe web.browser|[交互 L69](INTERACTION-AUDIT.md#L69)|通过|改字体后重测回退与行框|
|P0-01.01.09|字体子集裁剪与作品内嵌。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|typography.browser|[交互 L70](INTERACTION-AUDIT.md#L70)|通过|改字体后重测回退与行框|
|P0-01.01.10|跨设备字体显示一致性。|M3/M4|扩展|runtime/typography.js、toolkits/fonts|font-probe|[交互 L71](INTERACTION-AUDIT.md#L71)|通过|单机模拟 12 组，异平台真机另验|

## P0-01.02

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-01.02.01|横向、纵向、网格及嵌套布局。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|typography.browser continuity.browser annual-extra.browser|[交互 L72](INTERACTION-AUDIT.md#L72)|通过|换内容后复测窄屏|
|P0-01.02.02|自动计算元素尺寸。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|annual-extra.browser|[交互 L73](INTERACTION-AUDIT.md#L73)|通过|换内容后复测窄屏|
|P0-01.02.03|自适应间距与对齐。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|annual-extra.browser|[交互 L74](INTERACTION-AUDIT.md#L74)|通过|换内容后复测窄屏|
|P0-01.02.04|响应式布局。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|annual-extra.browser typography.browser|[交互 L75](INTERACTION-AUDIT.md#L75)|通过|换内容后复测窄屏|
|P0-01.02.05|图文混排。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|typography.browser continuity.browser annual-extra.browser|[交互 L76](INTERACTION-AUDIT.md#L76)|通过|换内容后复测窄屏|
|P0-01.02.06|文字沿路径及异形区域排列。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|typography.browser|[交互 L77](INTERACTION-AUDIT.md#L77)|通过|换内容后复测窄屏|
|P0-01.02.07|自动换行与中文标点避让。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|typography.browser|[交互 L78](INTERACTION-AUDIT.md#L78)|通过|换内容后复测窄屏|
|P0-01.02.08|自动避让图片、图表和模型。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|continuity.browser|[交互 L79](INTERACTION-AUDIT.md#L79)|通过|需提供投影边界|
|P0-01.02.09|动态内容局部重排。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|typography.browser continuity.browser annual-extra.browser|[交互 L80](INTERACTION-AUDIT.md#L80)|通过|换内容后复测窄屏|
|P0-01.02.10|布局变化过程中的平滑过渡。|M3/M4|扩展|runtime/storyView.js、story.css、typography.js|continuity.browser|[交互 L81](INTERACTION-AUDIT.md#L81)|通过|换内容后复测窄屏|

## P0-01.03

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-01.03.01|位移、旋转、缩放、透明度。|M3/M4|扩展|runtime/typography.js、examples/launch|story.browser|[交互 L82](INTERACTION-AUDIT.md#L82)|通过|换目标后核对端点|
|P0-01.03.02|逐字、逐词、逐行运动。|M3/M4|扩展|runtime/typography.js、examples/launch|typography.browser continuity.browser|[交互 L83](INTERACTION-AUDIT.md#L83)|通过|换目标后核对端点|
|P0-01.03.03|弹性、惯性、阻尼运动。|M3/M4|扩展|runtime/typography.js、examples/launch|continuity.browser|[交互 L84](INTERACTION-AUDIT.md#L84)|通过|换目标后核对端点|
|P0-01.03.04|沿任意曲线和空间路径运动。|M3/M4|扩展|runtime/typography.js、examples/launch|continuity.browser|[交互 L85](INTERACTION-AUDIT.md#L85)|通过|换目标后核对端点|
|P0-01.03.05|文字聚合、分散、重组。|M3/M4|扩展|runtime/typography.js、examples/launch|morph.browser space-audit|[交互 L86](INTERACTION-AUDIT.md#L86)|通过|换目标后核对端点|
|P0-01.03.06|文字与粒子相互转换。|M3/M4|扩展|runtime/typography.js、examples/launch|continuity.browser typography.browser morph.browser|[交互 L87](INTERACTION-AUDIT.md#L87)|通过|换目标后核对端点|
|P0-01.03.07|文字与几何模型相互转换。|M3/M4|扩展|runtime/typography.js、examples/launch|continuity.browser typography.browser morph.browser|[交互 L88](INTERACTION-AUDIT.md#L88)|通过|新字样先构建|
|P0-01.03.08|二维文字和三维文字连续转换。|M3/M4|扩展|runtime/typography.js、examples/launch|morph.browser|[交互 L89](INTERACTION-AUDIT.md#L89)|通过|换目标后核对端点|
|P0-01.03.09|动态数字变化。|M3/M4|扩展|runtime/typography.js、examples/launch|typography.browser|[交互 L90](INTERACTION-AUDIT.md#L90)|通过|换目标后核对端点|
|P0-01.03.10|文字与模型、摄像机、时间轴和数据关联。|M3/M4|扩展|runtime/typography.js、examples/launch|continuity.browser typography.browser morph.browser|[交互 L91](INTERACTION-AUDIT.md#L91)|通过|换目标后核对端点|

## P0-01.04

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-01.04.01|字形轮廓提取。|M3/M4|扩展|src/outline.mjs、src/morph.mjs|motion morph.browser|[交互 L92](INTERACTION-AUDIT.md#L92)|通过|新字样复查字腔和归位|
|P0-01.04.02|文字挤出、厚度和倒角。|M3/M4|扩展|examples/launch、examples/callout|glyph-solid|[交互 L93](INTERACTION-AUDIT.md#L93)|通过|新字样复查字腔和归位|
|P0-01.04.03|金属、玻璃、发光等材质。|M3/M4|扩展|lib/finishes.wl、examples/district|district.browser|[交互 L94](INTERACTION-AUDIT.md#L94)|通过|新字样复查字腔和归位|
|P0-01.04.04|重力、碰撞、受力和回弹。|M3/M4|扩展|examples/launch、lib/morph.wl|glyph-solid morph.browser space-audit|[交互 L95](INTERACTION-AUDIT.md#L95)|通过|新字样复查字腔和归位|
|P0-01.04.05|文字破碎、重组及恢复。|M3/M4|扩展|examples/launch、examples/callout|morph.browser|[交互 L96](INTERACTION-AUDIT.md#L96)|通过|新字样复查字腔和归位|
|P0-01.04.06|文字悬浮和鼠标扰动。|M3/M4|扩展|examples/launch、examples/callout|morph.browser|[交互 L97](INTERACTION-AUDIT.md#L97)|通过|新字样复查字腔和归位|
|P0-01.04.07|三维对象标注、跟随与自动避让。|M3/M4|扩展|examples/launch、examples/callout|district|[交互 L98](INTERACTION-AUDIT.md#L98)|通过|指定遮挡体|

## P0-01.05

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-01.05.01|文字越界。|M3/M4|扩展|runtime/typography.js|typography.browser|[交互 L99](INTERACTION-AUDIT.md#L99)|通过|新增版式重放诊断|
|P0-01.05.02|元素意外重叠。|M3/M4|扩展|runtime/typography.js|typography.browser|[交互 L100](INTERACTION-AUDIT.md#L100)|通过|新增版式重放诊断|
|P0-01.05.03|不合理的断行。|M3/M4|扩展|runtime/typography.js|typography.browser|[交互 L101](INTERACTION-AUDIT.md#L101)|通过|新增版式重放诊断|
|P0-01.05.04|字体过小。|M3/M4|扩展|runtime/typography.js|typography.browser|[交互 L102](INTERACTION-AUDIT.md#L102)|通过|新增版式重放诊断|
|P0-01.05.05|内容过密。|M3/M4|扩展|runtime/typography.js|typography.browser|[交互 L103](INTERACTION-AUDIT.md#L103)|通过|新增版式重放诊断|
|P0-01.05.06|对比度不足。|M3/M4|扩展|runtime/typography.js|typography.browser|[交互 L104](INTERACTION-AUDIT.md#L104)|通过|新增版式重放诊断|
|P0-01.05.07|信息层级不清晰。|M3/M4|扩展|runtime/typography.js|typography.browser|[交互 L105](INTERACTION-AUDIT.md#L105)|通过|新增版式重放诊断|
|P0-01.05.08|动画过程中出现的遮挡。|M3/M4|扩展|runtime/typography.js|typography.browser|[交互 L106](INTERACTION-AUDIT.md#L106)|通过|新增版式重放诊断|
|P0-01.05.09|动态数据变化造成的布局跳动。|M3/M4|扩展|runtime/typography.js|typography.browser|[交互 L107](INTERACTION-AUDIT.md#L107)|通过|新增版式重放诊断|

## P0-02.01

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-02.01.01|基础几何体。|M4|扩展|lib/form.wl、geometry.wl、toolkits/assets|kit assembly|[空间 L59](SPACE-AUDIT.md#L59)|通过|拓扑变化后重建并验边|
|P0-02.01.02|参数化几何体。|M4|扩展|lib/form.wl、geometry.wl、toolkits/assets|mechanism|[空间 L60](SPACE-AUDIT.md#L60)|通过|拓扑变化后重建并验边|
|P0-02.01.03|贝塞尔曲线、样条曲线。|M4|扩展|lib/form.wl、geometry.wl、toolkits/assets|assets spline|[空间 L61](SPACE-AUDIT.md#L61)|通过|拓扑变化后重建并验边|
|P0-02.01.04|旋转体、扫掠、放样、挤出。|M4|扩展|lib/form.wl、geometry.wl、toolkits/assets|checks|[空间 L62](SPACE-AUDIT.md#L62)|通过|拓扑变化后重建并验边|
|P0-02.01.05|倒角、圆角、开孔。|M4|扩展|lib/form.wl、geometry.wl、toolkits/assets|checks|[空间 L63](SPACE-AUDIT.md#L63)|通过|拓扑变化后重建并验边|
|P0-02.01.06|布尔运算。|M4|扩展|lib/form.wl、geometry.wl、toolkits/assets|checks|[空间 L64](SPACE-AUDIT.md#L64)|通过|拓扑变化后重建并验边|
|P0-02.01.07|曲面建模。|M4|扩展|src/patch.mjs|patch patch.browser|[空间 L65](SPACE-AUDIT.md#L65)|通过|拓扑变化后重建并验边|
|P0-02.01.08|阵列、镜像、重复结构。|M4|扩展|lib/form.wl、geometry.wl、toolkits/assets|checks|[空间 L66](SPACE-AUDIT.md#L66)|通过|拓扑变化后重建并验边|
|P0-02.01.09|几何形变和连续插值。|M4|扩展|lib/form.wl、geometry.wl、toolkits/assets|assets checks rig.browser|[空间 L67](SPACE-AUDIT.md#L67)|通过|拓扑变化后重建并验边|
|P0-02.01.10|轮廓生成与拓扑检查。|M4|扩展|src/outline.mjs、toolkits/assets|motion checks|[空间 L68](SPACE-AUDIT.md#L68)|通过|拓扑变化后重建并验边|

## P0-02.02

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-02.02.01|模型层级。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|assembly|[空间 L74](SPACE-AUDIT.md#L74)|通过|换件后核对父变换|
|P0-02.02.02|父子对象关系。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|assembly|[空间 L75](SPACE-AUDIT.md#L75)|通过|换件后核对父变换|
|P0-02.02.03|独立局部坐标系。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|patch mechanism|[空间 L76](SPACE-AUDIT.md#L76)|通过|换件后核对父变换|
|P0-02.02.04|锚点与连接点。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|assembly|[空间 L77](SPACE-AUDIT.md#L77)|通过|换件后核对父变换|
|P0-02.02.05|组件复用和实例化。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|assembly checks|[空间 L78](SPACE-AUDIT.md#L78)|通过|换件后核对父变换|
|P0-02.02.06|参数化组件。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|kit district|[空间 L79](SPACE-AUDIT.md#L79)|通过|换件后核对父变换|
|P0-02.02.07|自动装配和位置约束。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|assembly kit|[空间 L80](SPACE-AUDIT.md#L80)|通过|换件后核对父变换|
|P0-02.02.08|模型拆解与重组。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|mechanism space-audit|[空间 L81](SPACE-AUDIT.md#L81)|通过|换件后核对父变换|
|P0-02.02.09|零部件独立运动。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|mechanism|[空间 L82](SPACE-AUDIT.md#L82)|通过|换件后核对父变换|
|P0-02.02.10|模块替换。|M4|扩展|src/compile.mjs、lib/parts.wl、examples/mechanism|space-audit district.browser|[空间 L83](SPACE-AUDIT.md#L83)|通过|换件后核对父变换|

## P0-02.03

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-02.03.01|glTF、GLB。|M4|扩展|toolkits/assets、src/rig.mjs|checks|[空间 L89](SPACE-AUDIT.md#L89)|通过|新来源逐项核对降级|
|P0-02.03.02|SVG。|M4|扩展|toolkits/assets、src/rig.mjs|checks|[空间 L90](SPACE-AUDIT.md#L90)|通过|新来源逐项核对降级|
|P0-02.03.03|常用图片格式。|M4|扩展|toolkits/assets、src/rig.mjs|checks|[空间 L91](SPACE-AUDIT.md#L91)|通过|新来源逐项核对降级|
|P0-02.03.04|网格及材质资源。|M4|扩展|toolkits/assets、src/rig.mjs|assets checks targets.browser|[空间 L92](SPACE-AUDIT.md#L92)|通过|新来源逐项核对降级|
|P0-02.03.05|骨骼动画及形变数据。|M4|扩展|toolkits/assets、src/rig.mjs|checks assets rig|[空间 L93](SPACE-AUDIT.md#L93)|通过|压缩源等会拒绝|

## P0-02.04

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-02.04.01|模型尺度统一。|M4|扩展|src/mesh.mjs、runtime/render.js|mechanism district|[空间 L99](SPACE-AUDIT.md#L99)|通过|换场景复测显存与批次|
|P0-02.04.02|法线和切线质量。|M4|扩展|src/mesh.mjs、runtime/render.js|assets targets.browser|[空间 L100](SPACE-AUDIT.md#L100)|通过|换场景复测显存与批次|
|P0-02.04.03|减少不必要的网格密度。|M4|扩展|src/mesh.mjs、runtime/render.js|patch visibility|[空间 L101](SPACE-AUDIT.md#L101)|通过|换场景复测显存与批次|
|P0-02.04.04|自动细节层级。|M4|扩展|src/mesh.mjs、runtime/render.js|visibility patch.browser|[空间 L102](SPACE-AUDIT.md#L102)|通过|换场景复测显存与批次|
|P0-02.04.05|实例共享。|M4|扩展|src/mesh.mjs、runtime/render.js|residency lighting|[空间 L103](SPACE-AUDIT.md#L103)|通过|换场景复测显存与批次|
|P0-02.04.06|可见性裁剪。|M4|扩展|src/mesh.mjs、runtime/render.js|visibility|[空间 L104](SPACE-AUDIT.md#L104)|通过|换场景复测显存与批次|
|P0-02.04.07|大量重复对象的高效渲染。|M4|扩展|src/mesh.mjs、runtime/render.js|district.browser|[空间 L105](SPACE-AUDIT.md#L105)|通过|换场景复测显存与批次|
|P0-02.04.08|静态模型编译期优化。|M4|扩展|src/mesh.mjs、runtime/render.js|assembly residency|[空间 L106](SPACE-AUDIT.md#L106)|通过|换场景复测显存与批次|

## P0-03.01

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-03.01.01|金属。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L114](SPACE-AUDIT.md#L114)|通过|换灯光复验样本|
|P0-03.01.02|拉丝金属。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L115](SPACE-AUDIT.md#L115)|通过|换灯光复验样本|
|P0-03.01.03|玻璃。|M4|扩展|lib/finishes.wl、examples/district|medium.browser district.browser|[空间 L116](SPACE-AUDIT.md#L116)|通过|换灯光复验样本|
|P0-03.01.04|磨砂玻璃。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L117](SPACE-AUDIT.md#L117)|通过|换灯光复验样本|
|P0-03.01.05|陶瓷。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L118](SPACE-AUDIT.md#L118)|通过|换灯光复验样本|
|P0-03.01.06|塑料。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L119](SPACE-AUDIT.md#L119)|通过|换灯光复验样本|
|P0-03.01.07|橡胶。|M4|扩展|lib/finishes.wl、examples/district|district district.browser|[空间 L120](SPACE-AUDIT.md#L120)|通过|换灯光复验样本|
|P0-03.01.08|木材。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L121](SPACE-AUDIT.md#L121)|通过|换灯光复验样本|
|P0-03.01.09|石材。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L122](SPACE-AUDIT.md#L122)|通过|换灯光复验样本|
|P0-03.01.10|织物。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L123](SPACE-AUDIT.md#L123)|通过|换灯光复验样本|
|P0-03.01.11|皮革。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L124](SPACE-AUDIT.md#L124)|通过|换灯光复验样本|
|P0-03.01.12|纸张。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L125](SPACE-AUDIT.md#L125)|通过|换灯光复验样本|
|P0-03.01.13|液态表面。|M4|扩展|lib/finishes.wl、examples/district|medium district.browser|[空间 L126](SPACE-AUDIT.md#L126)|通过|换灯光复验样本|
|P0-03.01.14|半透明材质。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L127](SPACE-AUDIT.md#L127)|通过|换灯光复验样本|
|P0-03.01.15|自发光材质。|M4|扩展|lib/finishes.wl、examples/district|district.browser|[空间 L128](SPACE-AUDIT.md#L128)|通过|换灯光复验样本|

## P0-03.02

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-03.02.01|粗糙度。|M4|扩展|lib/finish.wl、runtime/render.wgsl|materials targets.browser|[空间 L134](SPACE-AUDIT.md#L134)|通过|新材质检查反射与透射|
|P0-03.02.02|金属度。|M4|扩展|lib/finish.wl、runtime/render.wgsl|assets.browser|[空间 L135](SPACE-AUDIT.md#L135)|通过|新材质检查反射与透射|
|P0-03.02.03|折射与反射。|M4|扩展|lib/finish.wl、runtime/render.wgsl|medium.browser materials.browser|[空间 L136](SPACE-AUDIT.md#L136)|通过|新材质检查反射与透射|
|P0-03.02.04|菲涅耳效应。|M4|扩展|lib/finish.wl、runtime/render.wgsl|residency materials medium.browser|[空间 L137](SPACE-AUDIT.md#L137)|通过|新材质检查反射与透射|
|P0-03.02.05|各向异性。|M4|扩展|lib/finish.wl、runtime/render.wgsl|materials|[空间 L138](SPACE-AUDIT.md#L138)|通过|新材质检查反射与透射|
|P0-03.02.06|透明度和厚度。|M4|扩展|lib/finish.wl、runtime/render.wgsl|transport.browser medium.browser|[空间 L139](SPACE-AUDIT.md#L139)|通过|新材质检查反射与透射|
|P0-03.02.07|清漆与多层材质。|M4|扩展|lib/finish.wl、runtime/render.wgsl|materials|[空间 L140](SPACE-AUDIT.md#L140)|通过|新材质检查反射与透射|
|P0-03.02.08|次表面散射的合理近似。|M4|扩展|lib/finish.wl、runtime/render.wgsl|materials materials.browser medium.browser|[空间 L141](SPACE-AUDIT.md#L141)|通过|薄层漫反射近似|
|P0-03.02.09|法线、凹凸和位移贴图。|M4|扩展|lib/finish.wl、runtime/render.wgsl|targets.browser materials.browser space-audit.browser|[空间 L142](SPACE-AUDIT.md#L142)|通过|新材质检查反射与透射|
|P0-03.02.10|程序化纹理。|M4|扩展|lib/finish.wl、runtime/render.wgsl|district.browser|[空间 L143](SPACE-AUDIT.md#L143)|通过|新材质检查反射与透射|
|P0-03.02.11|湿润、磨损、氧化、划痕和污渍。|M4|扩展|lib/finish.wl、runtime/render.wgsl|materials|[空间 L144](SPACE-AUDIT.md#L144)|通过|新材质检查反射与透射|
|P0-03.02.12|材质之间的连续过渡。|M4|扩展|lib/finish.wl、runtime/render.wgsl|district.browser|[空间 L145](SPACE-AUDIT.md#L145)|通过|新材质检查反射与透射|

## P0-03.03

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-03.03.01|环境光、方向光、点光源、聚光灯。|M4|扩展|src/light.mjs、runtime/render.wgsl、post.wgsl|spotlight.browser|[空间 L151](SPACE-AUDIT.md#L151)|通过|换设备复测浮点路径|
|P0-03.03.02|面积光及合理近似。|M4|扩展|src/light.mjs、runtime/render.wgsl、post.wgsl|lighting.browser spotlight.browser medium.browser|[空间 L152](SPACE-AUDIT.md#L152)|通过|小型灯近似|
|P0-03.03.03|动态阴影、软阴影、接触阴影。|M4|扩展|src/light.mjs、runtime/render.wgsl、post.wgsl|medium.browser materials materials.browser|[空间 L153](SPACE-AUDIT.md#L153)|通过|换设备复测浮点路径|
|P0-03.03.04|环境遮蔽。|M4|扩展|src/light.mjs、runtime/render.wgsl、post.wgsl|medium.browser|[空间 L154](SPACE-AUDIT.md#L154)|通过|换设备复测浮点路径|
|P0-03.03.05|环境反射。|M4|扩展|src/light.mjs、runtime/render.wgsl、post.wgsl|materials.browser targets.browser|[空间 L155](SPACE-AUDIT.md#L155)|通过|换设备复测浮点路径|
|P0-03.03.06|HDR 环境照明的可行性评估。|M4|评估|docs/DISTRICT.md|DISTRICT.md|[空间 L156](SPACE-AUDIT.md#L156)|通过|程序天空可行，无 EXR 解码|
|P0-03.03.07|体积光与空气透视。|M4|扩展|src/light.mjs、runtime/render.wgsl、post.wgsl|volume.browser medium.browser|[空间 L157](SPACE-AUDIT.md#L157)|通过|换设备复测浮点路径|
|P0-03.03.08|曝光、景深、泛光和色调映射。|M4|扩展|src/light.mjs、runtime/render.wgsl、post.wgsl|spotlight.browser|[空间 L158](SPACE-AUDIT.md#L158)|通过|换设备复测浮点路径|
|P0-03.03.09|动态灯光及灯光动画。|M4|扩展|src/light.mjs、runtime/render.wgsl、post.wgsl|district lighting.browser|[空间 L159](SPACE-AUDIT.md#L159)|通过|换设备复测浮点路径|

## P0-03.04

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-03.04.01|关联质量、密度、摩擦力、弹性与阻力，视觉和物性可独立控制。|M4|扩展|lib/finishes.wl|district|[空间 L165](SPACE-AUDIT.md#L165)|通过|摩擦为等效阻尼|

## P0-04.01

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-04.01.01|点、线、面、体积、模型表面发射。|M4|扩展|lib/particles.wl、effects.wl、morph.wl|space-audit morph|[空间 L171](SPACE-AUDIT.md#L171)|通过|换预算复查容量|
|P0-04.01.02|初速度、方向、生命周期。|M4|扩展|lib/particles.wl、effects.wl、morph.wl|space-audit morph flow|[空间 L172](SPACE-AUDIT.md#L172)|通过|换预算复查容量|
|P0-04.01.03|大小、颜色、透明度及随时间变化的属性。|M4|扩展|lib/particles.wl、effects.wl、morph.wl|space-audit.browser|[空间 L173](SPACE-AUDIT.md#L173)|通过|换预算复查容量|
|P0-04.01.04|重力、风力、阻力、吸引力和排斥力。|M4|扩展|lib/particles.wl、effects.wl、morph.wl|space-audit|[空间 L174](SPACE-AUDIT.md#L174)|通过|换预算复查容量|
|P0-04.01.05|涡流、噪声、扰动及路径跟随。|M4|扩展|lib/particles.wl、effects.wl、morph.wl|volume|[空间 L175](SPACE-AUDIT.md#L175)|通过|换预算复查容量|
|P0-04.01.06|粒子回收、对象池和数量预算。|M4|扩展|lib/particles.wl、effects.wl、morph.wl|flow space-audit|[空间 L176](SPACE-AUDIT.md#L176)|通过|换预算复查容量|
|P0-04.01.07|粒子碰撞与边界响应。|M4|扩展|lib/particles.wl、effects.wl、morph.wl|morph motion|[空间 L177](SPACE-AUDIT.md#L177)|通过|换预算复查容量|
|P0-04.01.08|CPU 和 GPU 执行路径的合理选择。|M4|扩展|lib/particles.wl、effects.wl、morph.wl|space-audit.browser|[空间 L178](SPACE-AUDIT.md#L178)|通过|换预算复查容量|

## P0-04.02

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-04.02.01|文字。|M4|扩展|src/morph.mjs、lib/morph.wl|morph.browser|[空间 L184](SPACE-AUDIT.md#L184)|通过|新目标复测对应关系|
|P0-04.02.02|图片。|M4|扩展|src/morph.mjs、lib/morph.wl|morph|[空间 L185](SPACE-AUDIT.md#L185)|通过|新目标复测对应关系|
|P0-04.02.03|SVG。|M4|扩展|src/morph.mjs、lib/morph.wl|morph.browser checks|[空间 L186](SPACE-AUDIT.md#L186)|通过|新目标复测对应关系|
|P0-04.02.04|几何体。|M4|扩展|src/morph.mjs、lib/morph.wl|morph|[空间 L187](SPACE-AUDIT.md#L187)|通过|新目标复测对应关系|
|P0-04.02.05|三维模型。|M4|扩展|src/morph.mjs、lib/morph.wl|morph.browser|[空间 L188](SPACE-AUDIT.md#L188)|通过|新目标复测对应关系|
|P0-04.02.06|曲线。|M4|扩展|src/morph.mjs、lib/morph.wl|morph|[空间 L189](SPACE-AUDIT.md#L189)|通过|新目标复测对应关系|
|P0-04.02.07|图表。|M4|扩展|src/morph.mjs、lib/morph.wl|space-audit|[空间 L190](SPACE-AUDIT.md#L190)|通过|新目标复测对应关系|
|P0-04.02.08|数据点。|M4|扩展|src/morph.mjs、lib/morph.wl|morph|[空间 L191](SPACE-AUDIT.md#L191)|通过|新目标复测对应关系|
|P0-04.02.09|任意可采样形态之间的聚合与转换。|M4|扩展|src/morph.mjs、lib/morph.wl|morph morph.browser space-audit|[空间 L192](SPACE-AUDIT.md#L192)|通过|新目标复测对应关系|
|P0-04.02.10|不同采样数量之间的匹配。|M4|扩展|src/morph.mjs、lib/morph.wl|morph|[空间 L193](SPACE-AUDIT.md#L193)|通过|新目标复测对应关系|
|P0-04.02.11|形态转换过程中的路径控制。|M4|扩展|src/morph.mjs、lib/morph.wl|morph|[空间 L194](SPACE-AUDIT.md#L194)|通过|新目标复测对应关系|
|P0-04.02.12|聚合时的弹性和惯性。|M4|扩展|src/morph.mjs、lib/morph.wl|morph.browser|[空间 L195](SPACE-AUDIT.md#L195)|通过|新目标复测对应关系|
|P0-04.02.13|形态解散后的自由运动。|M4|扩展|src/morph.mjs、lib/morph.wl|morph morph.browser space-audit|[空间 L196](SPACE-AUDIT.md#L196)|通过|新目标复测对应关系|
|P0-04.02.14|保留运动速度与方向的连续转换。|M4|扩展|src/morph.mjs、lib/morph.wl|morph|[空间 L197](SPACE-AUDIT.md#L197)|通过|新目标复测对应关系|
|P0-04.02.15|降低粒子交叉穿行和无意义远距离移动。|M4|扩展|src/morph.mjs、lib/morph.wl|morph morph.browser space-audit|[空间 L198](SPACE-AUDIT.md#L198)|通过|局部匹配无最优保证|

## P0-04.03

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-04.03.01|星尘、光点、光线。|M4|扩展|lib/effects.wl、examples/effects|space-audit.browser|[空间 L206](SPACE-AUDIT.md#L206)|通过|新效果复查回跳|
|P0-04.03.02|烟雾与火焰。|M4|扩展|lib/effects.wl、examples/effects|flow|[空间 L207](SPACE-AUDIT.md#L207)|通过|新效果复查回跳|
|P0-04.03.03|雨雪、沙尘及碎屑。|M4|扩展|lib/effects.wl、examples/effects|space-audit.browser|[空间 L208](SPACE-AUDIT.md#L208)|通过|新效果复查回跳|
|P0-04.03.04|能量流动。|M4|扩展|lib/effects.wl、examples/effects|space-audit.browser|[空间 L209](SPACE-AUDIT.md#L209)|通过|新效果复查回跳|
|P0-04.03.05|拖尾与轨迹。|M4|扩展|lib/effects.wl、examples/effects|space-audit.browser|[空间 L210](SPACE-AUDIT.md#L210)|通过|新效果复查回跳|
|P0-04.03.06|爆炸和扩散。|M4|扩展|lib/effects.wl、examples/effects|space-audit.browser|[空间 L211](SPACE-AUDIT.md#L211)|通过|新效果复查回跳|
|P0-04.03.07|数据流。|M4|扩展|lib/effects.wl、examples/effects|space-audit.browser|[空间 L212](SPACE-AUDIT.md#L212)|通过|新效果复查回跳|
|P0-04.03.08|光束与空间连接。|M4|扩展|lib/effects.wl、examples/effects|space-audit.browser|[空间 L213](SPACE-AUDIT.md#L213)|通过|新效果复查回跳|
|P0-04.03.09|溶解、重构和显现。|M4|扩展|lib/effects.wl、examples/effects|space-audit.browser|[空间 L214](SPACE-AUDIT.md#L214)|通过|新效果复查回跳|

## P0-05.01

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-05.01.01|鼠标、键盘、触摸。|M2/M4|扩展|runtime/host.js、examples/mechanism|mechanism.browser|[交互 L113](INTERACTION-AUDIT.md#L113)|通过|实机补测多指|
|P0-05.01.02|点击、双击、悬停。|M2/M4|扩展|runtime/host.js、examples/mechanism|mechanism.browser charts.browser|[交互 L114](INTERACTION-AUDIT.md#L114)|通过|实机补测多指|
|P0-05.01.03|拖动、释放、滚轮、缩放。|M2/M4|扩展|runtime/host.js、examples/mechanism|continuity.browser mechanism.browser|[交互 L115](INTERACTION-AUDIT.md#L115)|通过|实机补测多指|
|P0-05.01.04|二维与三维对象拾取。|M2/M4|扩展|runtime/host.js、examples/mechanism|charts.browser mechanism|[交互 L116](INTERACTION-AUDIT.md#L116)|通过|实机补测多指|
|P0-05.01.05|精确命中检测。|M2/M4|扩展|runtime/host.js、examples/mechanism|mechanism|[交互 L117](INTERACTION-AUDIT.md#L117)|通过|实机补测多指|
|P0-05.01.06|遮挡关系判断。|M2/M4|扩展|runtime/host.js、examples/mechanism|mechanism|[交互 L118](INTERACTION-AUDIT.md#L118)|通过|实机补测多指|
|P0-05.01.07|事件传播和优先级。|M2/M4|扩展|runtime/host.js、examples/mechanism|priority.browser|[交互 L119](INTERACTION-AUDIT.md#L119)|通过|实机补测多指|
|P0-05.01.08|输入捕获及取消。|M2/M4|扩展|runtime/host.js、examples/mechanism|mechanism.browser|[交互 L120](INTERACTION-AUDIT.md#L120)|通过|实机补测多指|
|P0-05.01.09|防止多个对象同时错误响应。|M2/M4|扩展|runtime/host.js、examples/mechanism|priority.browser|[交互 L121](INTERACTION-AUDIT.md#L121)|通过|实机补测多指|

## P0-05.02

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-05.02.01|自由拖动。|M2/M4|扩展|examples/mechanism、examples/launch|continuity.browser morph.browser|[交互 L122](INTERACTION-AUDIT.md#L122)|通过|换件后复验命中|
|P0-05.02.02|限定方向移动。|M2/M4|扩展|examples/mechanism、examples/launch|mechanism|[交互 L123](INTERACTION-AUDIT.md#L123)|通过|换件后复验命中|
|P0-05.02.03|旋转和缩放。|M2/M4|扩展|examples/mechanism、examples/launch|mechanism.browser space-audit|[交互 L124](INTERACTION-AUDIT.md#L124)|通过|换件后复验命中|
|P0-05.02.04|吸附、对齐和回弹。|M2/M4|扩展|examples/mechanism、examples/launch|assembly|[交互 L125](INTERACTION-AUDIT.md#L125)|通过|换件后复验命中|
|P0-05.02.05|展开、收起、拆解和恢复。|M2/M4|扩展|examples/mechanism、examples/launch|space-audit|[交互 L126](INTERACTION-AUDIT.md#L126)|通过|换件后复验命中|
|P0-05.02.06|高亮、聚焦和局部放大。|M2/M4|扩展|examples/mechanism、examples/launch|mechanism charts.browser|[交互 L127](INTERACTION-AUDIT.md#L127)|通过|换件后复验命中|
|P0-05.02.07|多对象联动。|M2/M4|扩展|examples/mechanism、examples/launch|mechanism district|[交互 L128](INTERACTION-AUDIT.md#L128)|通过|换件后复验命中|
|P0-05.02.08|对象状态切换。|M2/M4|扩展|examples/mechanism、examples/launch|mechanism.browser district|[交互 L129](INTERACTION-AUDIT.md#L129)|通过|换件后复验命中|

## P0-05.03

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-05.03.01|速度、加速度、惯性。|M2/M4|扩展|lib/motion.wl、mechanics.wl|motion continuity.browser|[交互 L130](INTERACTION-AUDIT.md#L130)|通过|改步长后重测收敛|
|P0-05.03.02|弹簧、阻尼及运动约束。|M2/M4|扩展|lib/motion.wl、mechanics.wl|mechanism continuity.browser|[交互 L131](INTERACTION-AUDIT.md#L131)|通过|改步长后重测收敛|
|P0-05.03.03|重力与碰撞。|M2/M4|扩展|lib/motion.wl、mechanics.wl|mechanism morph|[交互 L132](INTERACTION-AUDIT.md#L132)|通过|改步长后重测收敛|
|P0-05.03.04|刚体平移和旋转。|M2/M4|扩展|lib/motion.wl、mechanics.wl|motion mechanism|[交互 L133](INTERACTION-AUDIT.md#L133)|通过|改步长后重测收敛|
|P0-05.03.05|铰链、滑轨等常见机械运动。|M2/M4|扩展|lib/motion.wl、mechanics.wl|rig.browser mechanism|[交互 L134](INTERACTION-AUDIT.md#L134)|通过|改步长后重测收敛|
|P0-05.03.06|路径运动。|M2/M4|扩展|examples/district、lib/morph.wl|district morph|[交互 L135](INTERACTION-AUDIT.md#L135)|通过|改步长后重测收敛|
|P0-05.03.07|运动状态连续切换。|M2/M4|扩展|lib/motion.wl、mechanics.wl|oscillator continuity.browser|[交互 L136](INTERACTION-AUDIT.md#L136)|通过|改步长后重测收敛|
|P0-05.03.08|用户干预后的自然恢复。|M2/M4|扩展|lib/motion.wl、mechanics.wl|mechanism morph.browser|[交互 L137](INTERACTION-AUDIT.md#L137)|通过|改步长后重测收敛|

## P0-05.04

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-05.04.01|对象状态。|M2/M4|扩展|runtime/story.js、ports.js|story.browser|[交互 L138](INTERACTION-AUDIT.md#L138)|通过|新增状态复测快照|
|P0-05.04.02|场景状态。|M2/M4|扩展|runtime/story.js、ports.js|story|[交互 L139](INTERACTION-AUDIT.md#L139)|通过|新增状态复测快照|
|P0-05.04.03|交互状态。|M2/M4|扩展|runtime/story.js、ports.js|mechanism continuity.browser|[交互 L140](INTERACTION-AUDIT.md#L140)|通过|新增状态复测快照|
|P0-05.04.04|状态变化事件。|M2/M4|扩展|runtime/story.js、ports.js|story mechanism.browser|[交互 L141](INTERACTION-AUDIT.md#L141)|通过|新增状态复测快照|
|P0-05.04.05|状态快照。|M2/M4|扩展|runtime/story.js、ports.js|story control mechanism.browser|[交互 L142](INTERACTION-AUDIT.md#L142)|通过|新增状态复测快照|
|P0-05.04.06|恢复、重置和可复现回放。|M2/M4|扩展|runtime/story.js、ports.js|story mechanism|[交互 L143](INTERACTION-AUDIT.md#L143)|通过|新增状态复测快照|
|P0-05.04.07|自动动画、用户操作与 AI 操作之间的控制权交接。|M2/M4|扩展|runtime/story.js、ports.js|control story.browser|[交互 L144](INTERACTION-AUDIT.md#L144)|通过|补拖动中途 AI 同参争写|

## P0-06.01

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-06.01.01|柱状图、条形图。|M2/M3|新增|runtime/charts.js、examples/chartbook|annual-extra.browser charts charts.browser|[交互 L150](INTERACTION-AUDIT.md#L150)|通过|新数据核对键与比例尺|
|P0-06.01.02|折线图、面积图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L151](INTERACTION-AUDIT.md#L151)|通过|新数据核对键与比例尺|
|P0-06.01.03|饼图、环形图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L152](INTERACTION-AUDIT.md#L152)|通过|新数据核对键与比例尺|
|P0-06.01.04|散点图、气泡图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L153](INTERACTION-AUDIT.md#L153)|通过|新数据核对键与比例尺|
|P0-06.01.05|雷达图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L154](INTERACTION-AUDIT.md#L154)|通过|新数据核对键与比例尺|
|P0-06.01.06|热力图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L155](INTERACTION-AUDIT.md#L155)|通过|新数据核对键与比例尺|
|P0-06.01.07|瀑布图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L156](INTERACTION-AUDIT.md#L156)|通过|新数据核对键与比例尺|
|P0-06.01.08|漏斗图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L157](INTERACTION-AUDIT.md#L157)|通过|新数据核对键与比例尺|
|P0-06.01.09|桑基图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L158](INTERACTION-AUDIT.md#L158)|通过|新数据核对键与比例尺|
|P0-06.01.10|树形图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L159](INTERACTION-AUDIT.md#L159)|通过|新数据核对键与比例尺|
|P0-06.01.11|关系图。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L160](INTERACTION-AUDIT.md#L160)|通过|新数据核对键与比例尺|
|P0-06.01.12|流程图。|M2/M3|新增|runtime/charts.js、examples/chartbook|flow charts charts.browser|[交互 L161](INTERACTION-AUDIT.md#L161)|通过|新数据核对键与比例尺|
|P0-06.01.13|时间线。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L162](INTERACTION-AUDIT.md#L162)|通过|新数据核对键与比例尺|
|P0-06.01.14|地理空间可视化。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L163](INTERACTION-AUDIT.md#L163)|通过|日期线须预处理|
|P0-06.01.15|数据表格及指标卡片。|M2/M3|新增|runtime/charts.js、examples/chartbook|charts charts.browser|[交互 L164](INTERACTION-AUDIT.md#L164)|通过|新数据核对键与比例尺|

## P0-06.02

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-06.02.01|内嵌结构化数据。|M2/M3|新增|runtime/ledger.js、story.js|story.browser|[交互 L165](INTERACTION-AUDIT.md#L165)|通过|新数据源重验断线续传|
|P0-06.02.02|JSON、CSV。|M2/M3|新增|runtime/ledger.js、story.js|ledger|[交互 L166](INTERACTION-AUDIT.md#L166)|通过|新数据源重验断线续传|
|P0-06.02.03|表格数据转换。|M2/M3|新增|runtime/ledger.js、story.js|ledger annual-extra.browser|[交互 L167](INTERACTION-AUDIT.md#L167)|通过|新数据源重验断线续传|
|P0-06.02.04|外部数据接口。|M2/M3|新增|runtime/ledger.js、story.js|ledger annual-extra.browser|[交互 L168](INTERACTION-AUDIT.md#L168)|通过|新数据源重验断线续传|
|P0-06.02.05|宿主实时推送。|M2/M3|新增|runtime/ledger.js、story.js|annual-extra.browser|[交互 L169](INTERACTION-AUDIT.md#L169)|通过|新数据源重验断线续传|
|P0-06.02.06|增量更新。|M2/M3|新增|runtime/ledger.js、story.js|ledger annual-extra patch story|[交互 L170](INTERACTION-AUDIT.md#L170)|通过|新数据源重验断线续传|
|P0-06.02.07|数据校验。|M2/M3|新增|runtime/ledger.js、story.js|ledger story|[交互 L171](INTERACTION-AUDIT.md#L171)|通过|新数据源重验断线续传|
|P0-06.02.08|缺失值和异常值处理。|M2/M3|新增|runtime/ledger.js、story.js|ledger annual-extra.browser|[交互 L172](INTERACTION-AUDIT.md#L172)|通过|新数据源重验断线续传|
|P0-06.02.09|离线数据快照。|M2/M3|新增|runtime/ledger.js、story.js|ledger annual-extra.browser|[交互 L173](INTERACTION-AUDIT.md#L173)|通过|新数据源重验断线续传|

## P0-06.03

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-06.03.01|聚合、分组、排序、过滤。|M2/M3|新增|runtime/ledger.js|ledger annual-extra.browser|[交互 L174](INTERACTION-AUDIT.md#L174)|通过|换公式后独立复算|
|P0-06.03.02|同比、环比、增长率。|M2/M3|新增|runtime/ledger.js|annual-extra|[交互 L175](INTERACTION-AUDIT.md#L175)|通过|换公式后独立复算|
|P0-06.03.03|公式计算。|M2/M3|新增|runtime/ledger.js|ledger|[交互 L176](INTERACTION-AUDIT.md#L176)|通过|换公式后独立复算|
|P0-06.03.04|参数关联。|M2/M3|新增|runtime/ledger.js|annual-extra|[交互 L177](INTERACTION-AUDIT.md#L177)|通过|换公式后独立复算|
|P0-06.03.05|条件计算。|M2/M3|新增|runtime/ledger.js|ledger annual-extra annual-extra.browser|[交互 L178](INTERACTION-AUDIT.md#L178)|通过|换公式后独立复算|
|P0-06.03.06|数据依赖关系。|M2/M3|新增|runtime/ledger.js|ledger annual-extra|[交互 L179](INTERACTION-AUDIT.md#L179)|通过|换公式后独立复算|
|P0-06.03.07|增量重新计算。|M2/M3|新增|runtime/ledger.js|ledger annual-extra annual-extra.browser|[交互 L180](INTERACTION-AUDIT.md#L180)|通过|换公式后独立复算|
|P0-06.03.08|假设分析。|M2/M3|新增|runtime/ledger.js|story.browser|[交互 L181](INTERACTION-AUDIT.md#L181)|通过|换公式后独立复算|
|P0-06.03.09|多方案实时对比。|M2/M3|新增|runtime/ledger.js|story|[交互 L182](INTERACTION-AUDIT.md#L182)|通过|换公式后独立复算|

## P0-06.04

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-06.04.01|数据变化驱动图表连续更新。|M2/M3|新增|runtime/charts.js、storyView.js|charts charts.browser annual-extra.browser|[交互 L183](INTERACTION-AUDIT.md#L183)|通过|换键后重验选择|
|P0-06.04.02|数据变化驱动模型、材质、粒子和文字变化。|M2/M3|新增|examples/linked、runtime/story.js|story.browser|[交互 L184](INTERACTION-AUDIT.md#L184)|通过|换键后重验选择|
|P0-06.04.03|柱状图向折线图等不同表现形式连续转换。|M2/M3|新增|runtime/charts.js、storyView.js|charts annual-extra.browser|[交互 L185](INTERACTION-AUDIT.md#L185)|通过|换键后重验选择|
|P0-06.04.04|重点数据突出显示。|M2/M3|新增|runtime/charts.js、storyView.js|charts charts.browser annual-extra.browser|[交互 L186](INTERACTION-AUDIT.md#L186)|通过|换键后重验选择|
|P0-06.04.05|图表下钻。|M2/M3|新增|runtime/charts.js、storyView.js|annual-extra.browser|[交互 L187](INTERACTION-AUDIT.md#L187)|通过|换键后重验选择|
|P0-06.04.06|局部放大。|M2/M3|新增|runtime/charts.js、storyView.js|charts.browser|[交互 L188](INTERACTION-AUDIT.md#L188)|通过|换键后重验选择|
|P0-06.04.07|二维数据与三维场景联动。|M2/M3|新增|examples/linked、runtime/story.js|story.browser|[交互 L189](INTERACTION-AUDIT.md#L189)|通过|换键后重验选择|
|P0-06.04.08|数据更新期间保持对象身份和动画连续性。|M2/M3|新增|runtime/charts.js、storyView.js|charts story|[交互 L190](INTERACTION-AUDIT.md#L190)|通过|补跨字段同名键|

## P0-07.01

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-07.01.01|章节。|M2/M3|扩展|runtime/story.js、storyView.js|continuity.browser|[交互 L196](INTERACTION-AUDIT.md#L196)|通过|新增分支重放两条路径|
|P0-07.01.02|场景。|M2/M3|扩展|runtime/story.js、storyView.js|space-audit.browser|[交互 L197](INTERACTION-AUDIT.md#L197)|通过|新增分支重放两条路径|
|P0-07.01.03|镜头。|M2/M3|扩展|runtime/story.js、storyView.js|continuity.browser mechanism|[交互 L198](INTERACTION-AUDIT.md#L198)|通过|新增分支重放两条路径|
|P0-07.01.04|叙事节点。|M2/M3|扩展|runtime/story.js、storyView.js|continuity.browser|[交互 L199](INTERACTION-AUDIT.md#L199)|通过|新增分支重放两条路径|
|P0-07.01.05|演示步骤。|M2/M3|扩展|runtime/story.js、storyView.js|oscillator.browser continuity.browser|[交互 L200](INTERACTION-AUDIT.md#L200)|通过|新增分支重放两条路径|
|P0-07.01.06|分支。|M2/M3|扩展|runtime/story.js、storyView.js|continuity.browser story|[交互 L201](INTERACTION-AUDIT.md#L201)|通过|新增分支重放两条路径|
|P0-07.01.07|条件触发。|M2/M3|扩展|runtime/story.js、storyView.js|continuity.browser story|[交互 L202](INTERACTION-AUDIT.md#L202)|通过|新增分支重放两条路径|
|P0-07.01.08|等待用户输入。|M2/M3|扩展|runtime/story.js、storyView.js|continuity.browser story|[交互 L203](INTERACTION-AUDIT.md#L203)|通过|新增分支重放两条路径|
|P0-07.01.09|自由探索。|M2/M3|扩展|runtime/story.js、storyView.js|continuity.browser story|[交互 L204](INTERACTION-AUDIT.md#L204)|通过|新增分支重放两条路径|
|P0-07.01.10|全局导航。|M2/M3|扩展|runtime/story.js、storyView.js|continuity.browser|[交互 L205](INTERACTION-AUDIT.md#L205)|通过|新增分支重放两条路径|
|P0-07.01.11|关键节点书签。|M2/M3|扩展|runtime/story.js、storyView.js|continuity.browser story|[交互 L206](INTERACTION-AUDIT.md#L206)|通过|新增分支重放两条路径|

## P0-07.02

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-07.02.01|全局时间轴。|M2/M3|扩展|runtime/story.js、ports.js|continuity.browser|[交互 L207](INTERACTION-AUDIT.md#L207)|通过|改时钟后比对事件序列|
|P0-07.02.02|对象独立时间轴。|M2/M3|扩展|runtime/story.js、ports.js|story control|[交互 L208](INTERACTION-AUDIT.md#L208)|通过|改时钟后比对事件序列|
|P0-07.02.03|动画并行与串行。|M2/M3|扩展|runtime/story.js、ports.js|continuity.browser control story|[交互 L209](INTERACTION-AUDIT.md#L209)|通过|改时钟后比对事件序列|
|P0-07.02.04|延迟、循环和条件等待。|M2/M3|扩展|runtime/story.js、ports.js|continuity.browser|[交互 L210](INTERACTION-AUDIT.md#L210)|通过|改时钟后比对事件序列|
|P0-07.02.05|暂停与继续。|M2/M3|扩展|runtime/story.js、ports.js|continuity.browser control story|[交互 L211](INTERACTION-AUDIT.md#L211)|通过|改时钟后比对事件序列|
|P0-07.02.06|速度调整。|M2/M3|扩展|runtime/story.js、ports.js|space-audit oscillator.browser|[交互 L212](INTERACTION-AUDIT.md#L212)|通过|改时钟后比对事件序列|
|P0-07.02.07|前进、后退及跳转。|M2/M3|扩展|runtime/story.js、ports.js|continuity.browser|[交互 L213](INTERACTION-AUDIT.md#L213)|通过|改时钟后比对事件序列|
|P0-07.02.08|状态快照与恢复。|M2/M3|扩展|runtime/story.js、ports.js|story continuity.browser|[交互 L214](INTERACTION-AUDIT.md#L214)|通过|改时钟后比对事件序列|
|P0-07.02.09|确定性回放。|M2/M3|扩展|runtime/story.js、ports.js|story mechanism|[交互 L215](INTERACTION-AUDIT.md#L215)|通过|改时钟后比对事件序列|
|P0-07.02.10|用户中途干预。|M2/M3|扩展|runtime/story.js、ports.js|continuity.browser story.browser|[交互 L216](INTERACTION-AUDIT.md#L216)|通过|改时钟后比对事件序列|

## P0-07.03

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-07.03.01|自由摄像机。|M2/M3|扩展|examples/mechanism、district、launch|mechanism continuity.browser|[交互 L217](INTERACTION-AUDIT.md#L217)|通过|换机位重验过渡|
|P0-07.03.02|对象跟随。|M2/M3|扩展|examples/mechanism、district、launch|mechanism.browser district space-audit.browser|[交互 L218](INTERACTION-AUDIT.md#L218)|通过|换机位重验过渡|
|P0-07.03.03|路径运动。|M2/M3|扩展|examples/mechanism、district、launch|district|[交互 L219](INTERACTION-AUDIT.md#L219)|通过|换机位重验过渡|
|P0-07.03.04|自动构图。|M2/M3|扩展|examples/mechanism、district、launch|mechanism|[交互 L220](INTERACTION-AUDIT.md#L220)|通过|仅验指定产品|
|P0-07.03.05|镜头聚焦。|M2/M3|扩展|examples/mechanism、district、launch|mechanism.browser spotlight.browser|[交互 L221](INTERACTION-AUDIT.md#L221)|通过|换机位重验过渡|
|P0-07.03.06|景深变化。|M2/M3|扩展|runtime/post.wgsl|spotlight.browser|[交互 L222](INTERACTION-AUDIT.md#L222)|通过|换机位重验过渡|
|P0-07.03.07|二维与三维空间转换。|M2/M3|扩展|examples/mechanism、district、launch|mechanism.browser district space-audit.browser|[交互 L223](INTERACTION-AUDIT.md#L223)|通过|换机位重验过渡|
|P0-07.03.08|跨场景对象连续运动。|M2/M3|扩展|examples/mechanism、district、launch|space-audit.browser|[交互 L224](INTERACTION-AUDIT.md#L224)|通过|换机位重验过渡|
|P0-07.03.09|同一对象在不同叙事节点间保持身份。|M2/M3|扩展|examples/mechanism、district、launch|mechanism continuity.browser|[交互 L225](INTERACTION-AUDIT.md#L225)|通过|换机位重验过渡|
|P0-07.03.10|根据内容变化自动调整视角。|M2/M3|扩展|examples/mechanism、district、launch|mechanism|[交互 L226](INTERACTION-AUDIT.md#L226)|通过|换机位重验过渡|

## P0-07.04

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-07.04.01|背景音频。|M2/M3|扩展|runtime/media.js|media.browser|[交互 L227](INTERACTION-AUDIT.md#L227)|通过|实机补测音箱输出延迟|
|P0-07.04.02|旁白。|M2/M3|扩展|runtime/media.js|continuity.browser|[交互 L228](INTERACTION-AUDIT.md#L228)|通过|实机补测音箱输出延迟|
|P0-07.04.03|音频事件。|M2/M3|扩展|runtime/media.js|media.browser continuity.browser|[交互 L229](INTERACTION-AUDIT.md#L229)|通过|实机补测音箱输出延迟|
|P0-07.04.04|字幕。|M2/M3|扩展|runtime/media.js|continuity.browser|[交互 L230](INTERACTION-AUDIT.md#L230)|通过|实机补测音箱输出延迟|
|P0-07.04.05|讲解节奏同步。|M2/M3|扩展|runtime/media.js|media.browser continuity.browser|[交互 L231](INTERACTION-AUDIT.md#L231)|通过|实机补测音箱输出延迟|
|P0-07.04.06|音画暂停与恢复。|M2/M3|扩展|runtime/media.js|media.browser continuity.browser|[交互 L232](INTERACTION-AUDIT.md#L232)|通过|实机补测音箱输出延迟|
|P0-07.04.07|时间跳转后的同步恢复。|M2/M3|扩展|runtime/media.js|media.browser|[交互 L233](INTERACTION-AUDIT.md#L233)|通过|实机补测音箱输出延迟|
|P0-07.04.08|宿主提供的实时语音反馈接口。|M2/M3|扩展|runtime/media.js|continuity.browser|[交互 L234](INTERACTION-AUDIT.md#L234)|通过|实机补测音箱输出延迟|

## P0-07.05

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-07.05.01|实时改变当前状态|M2/M3|新增|runtime/story.js、ledger.js|story.browser|[交互 L235](INTERACTION-AUDIT.md#L235)|通过|换假设后复算及恢复|
|P0-07.05.02|从指定节点重新推演|M2/M3|新增|runtime/story.js、ledger.js|story.browser story|[交互 L236](INTERACTION-AUDIT.md#L236)|通过|换假设后复算及恢复|
|P0-07.05.03|保留原案创建独立对照场景|M2/M3|新增|runtime/story.js、ledger.js|story|[交互 L237](INTERACTION-AUDIT.md#L237)|通过|换假设后复算及恢复|
|P0-07.05.04|自由探索后返回原位置|M2/M3|新增|runtime/story.js、ledger.js|continuity.browser|[交互 L238](INTERACTION-AUDIT.md#L238)|通过|换假设后复算及恢复|

## P0-08.01

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-08.01.01|当前场景与章节。|M2/M5|新增|runtime/story.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|chapter 与章节目录，场景由章节表示|
|P0-08.01.02|当前演示进度。|M2/M5|新增|runtime/story.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|time、progress、simulation 分列|
|P0-08.01.03|可控制对象。|M2/M5|新增|runtime/story.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|objects 列出装配及子件|
|P0-08.01.04|对象属性与状态。|M2/M5|新增|runtime/story.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|values、outputs、owners、overrides|
|P0-08.01.05|参数名称、类型、单位、范围和含义。|M2/M5|新增|runtime/story.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|zoom 0.8–2.2 x，取件序号有选项|
|P0-08.01.06|可执行动作。|M2/M5|新增|runtime/story.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|actions 按扩展开关增减|
|P0-08.01.07|数据源及数据关系。|M2/M5|新增|runtime/story.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|schema、source、query(trace)|
|P0-08.01.08|当前可用操作。|M2/M5|新增|runtime/story.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|须合看前提、归属与授权|
|P0-08.01.09|可恢复的历史状态。|M2/M5|新增|runtime/story.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|marks、branches 只在会话内有效|

## P0-08.02

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-08.02.01|调整运行参数。|M2/M5|新增|runtime/story.js、ledger.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|A1 调整倍率|
|P0-08.02.02|更改对象状态。|M2/M5|新增|runtime/story.js、ledger.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|A2、A3 改展开度和取件状态|
|P0-08.02.03|调整摄像机。|M2/M5|新增|runtime/story.js、ledger.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|A1 镜头倍率 1.25|
|P0-08.02.04|暂停、继续和跳转。|M2/M5|新增|runtime/story.js、ledger.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|A1 暂停，A4 跳转，A6 继续|
|P0-08.02.05|控制动画。|M2/M5|新增|runtime/story.js、ledger.js|control story.browser|[宿主](CONTROL-AUDIT.md)|通过|轨道接管后释放回原游标|
|P0-08.02.06|修改数据。|M2/M5|新增|runtime/story.js、ledger.js|annual-extra.browser|[宿主](CONTROL-AUDIT.md)|通过|update 校验补丁与推送版本|
|P0-08.02.07|触发重新计算。|M2/M5|新增|runtime/story.js、ledger.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|A4 利润重算为 300 万元|
|P0-08.02.08|切换场景。|M2/M5|新增|runtime/story.js、ledger.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|A4 切入 finance|
|P0-08.02.09|创建对照场景。|M2/M5|新增|runtime/story.js、ledger.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|A5 基准 500，方案 300|
|P0-08.02.10|查询执行结果。|M2/M5|新增|runtime/story.js、ledger.js|story|[宿主](CONTROL-AUDIT.md)|通过|result 按 id 查询最近 2048 条|
|P0-08.02.11|恢复干预前状态。|M2/M5|新增|runtime/story.js、ledger.js|story.browser replay|[宿主](CONTROL-AUDIT.md)|通过|A6 恢复 origin|

## P0-08.03

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-08.03.01|局部重新编译。|M2/M5|新增|runtime/extension.js、toolkits/host/component.mjs|extension.browser|[宿主](CONTROL-AUDIT.md)|通过|宿主只编译新增关系图。限自含矢量组件|
|P0-08.03.02|新旧状态兼容。|M2/M5|新增|runtime/extension.js、toolkits/host/component.mjs|extension.browser|[宿主](CONTROL-AUDIT.md)|通过|迁移公开的三项合计。限自含矢量组件|
|P0-08.03.03|原有对象身份保持。|M2/M5|新增|runtime/extension.js、toolkits/host/component.mjs|extension.browser|[宿主](CONTROL-AUDIT.md)|通过|保留原利润节点和倍率。限自含矢量组件|
|P0-08.03.04|新内容加载期间的持续运行。|M2/M5|新增|runtime/extension.js、toolkits/host/component.mjs|extension.browser|[宿主](CONTROL-AUDIT.md)|通过|M5 编译期间主作推进 19 步。限自含矢量组件|
|P0-08.03.05|编译失败后的自动回退。|M2/M5|新增|runtime/extension.js、toolkits/host/component.mjs|extension.browser|[宿主](CONTROL-AUDIT.md)|通过|编译错误直接保留旧作。限自含矢量组件|
|P0-08.03.06|不兼容状态的处理。|M2/M5|新增|runtime/extension.js、toolkits/host/component.mjs|extension.browser|[宿主](CONTROL-AUDIT.md)|通过|拒绝错型、缺路径与缺资源。限自含矢量组件|
|P0-08.03.07|动态内容与已有资源的生命周期管理。|M2/M5|新增|runtime/extension.js、toolkits/host/component.mjs|extension.browser|[宿主](CONTROL-AUDIT.md)|通过|十轮各留两个 Worker，撤回归零。限自含矢量组件|

## P0-08.04

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-08.04.01|自动演示控制权。|M2/M5|新增|runtime/story.js、ports.js|control story story.browser|[宿主](CONTROL-AUDIT.md)|通过|暂停保留自动轨道|
|P0-08.04.02|用户手动控制权。|M2/M5|新增|runtime/story.js、ports.js|control story story.browser|[宿主](CONTROL-AUDIT.md)|通过|用户优先，利润保持 440|
|P0-08.04.03|AI 临时控制权。|M2/M5|新增|runtime/story.js、ports.js|control story story.browser|[宿主](CONTROL-AUDIT.md)|通过|授权写入后利润 380|
|P0-08.04.04|同时修改同一个对象的冲突。|M2/M5|新增|runtime/story.js、ports.js|control story story.browser|[宿主](CONTROL-AUDIT.md)|通过|同一字段返回 CONFLICT|
|P0-08.04.05|临时接管与释放。|M2/M5|新增|runtime/story.js、ports.js|control story story.browser|[宿主](CONTROL-AUDIT.md)|通过|25% 处归还，采样值仍为 10|
|P0-08.04.06|恢复原有演示。|M2/M5|新增|runtime/story.js、ports.js|mechanism.browser|[宿主](CONTROL-AUDIT.md)|通过|恢复自动归属及后续事件|
|P0-08.04.07|重复指令和过期指令。|M2/M5|新增|runtime/story.js、ports.js|control story story.browser|[宿主](CONTROL-AUDIT.md)|通过|DUPLICATE、EXPIRED、STALE 拒绝|
|P0-08.04.08|执行中断与异常恢复。|M2/M5|新增|runtime/story.js、ports.js|extension.browser story|[宿主](CONTROL-AUDIT.md)|通过|取消候选，旧作继续|

## P0-08.05

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|P0-08.05.01|自然语言理解。|M2/M5|复用|独立宿主、toolkits/host|replay|[评测](EVALUATION.md)|通过|逐句计划由外部 AI 提供。生产接入另验|
|P0-08.05.02|演示内容创作。|M2/M5|复用|独立创作会话|unseen|[评测](EVALUATION.md)|通过|候鸟主题以独立会话创作。生产接入另验|
|P0-08.05.03|用户意图判断。|M2/M5|复用|独立宿主、toolkits/host|replay|[评测](EVALUATION.md)|通过|初次错两句，保留失败记录。生产接入另验|
|P0-08.05.04|场景设计与美术决策。|M2/M5|复用|独立创作会话|unseen|[评测](EVALUATION.md)|通过|候鸟版面由作者会话决定。生产接入另验|
|P0-08.05.05|AI 实时操作规划。|M2/M5|复用|独立宿主、toolkits/host|replay|[评测](EVALUATION.md)|通过|带计时计划七句逐项执行。生产接入另验|
|P0-08.05.06|演示质量评估。|M2/M5|复用|独立创作会话|unseen|[评测](EVALUATION.md)|通过|作品外检查版面与数据。生产接入另验|
|P0-08.05.07|自动修复与改进。|M2/M5|复用|独立创作会话|unseen|[评测](EVALUATION.md)|通过|候鸟保留三版源码与修正日志。生产接入另验|

## 专项场景

|编号|需求|阶段|决策|实现|测试|证据|状态|验证边界与下一步|
|---|---|---|---|---|---|---|---|---|
|01-A1|粒子汇成中文标题后再换一段文字。|M7|验证|examples/launch|morph.browser tour|[交互 L46](INTERACTION-AUDIT.md#L46)|通过|限星环与光年两套目标|
|01-A2|文字变三维金属实体，分解再复原。|M7|验证|examples/launch|glyph-solid|[交互 L47](INTERACTION-AUDIT.md#L47)|通过|变更后重放本场景|
|01-A3|多语言图文混排，动态改窗口与内容。|M7|验证|examples/typebook|typography.browser continuity.browser|[交互 L48](INTERACTION-AUDIT.md#L48)|通过|变更后重放本场景|
|01-A4|产品拆解时标题关键词移至对应零件旁。|M7|验证|examples/callout|space-audit.browser|[交互 L49](INTERACTION-AUDIT.md#L49)|通过|变更后重放本场景|
|01-A5|正文数字独立放大，连续变为图表。|M7|验证|examples/typebook|typography.browser|[交互 L50](INTERACTION-AUDIT.md#L50)|通过|变更后重放本场景|
|02-A1|一套能够自由拆解、旋转、放大和重新组装的机械产品。|M7|验证|examples/mechanism|mechanism.browser space-audit|[空间 L26](SPACE-AUDIT.md#L26)|通过|变更后重放本场景|
|02-A2|一套能够实时改变结构参数的建筑模型。|M7|验证|examples/district|district|[空间 L27](SPACE-AUDIT.md#L27)|通过|变更后重放本场景|
|02-A3|一套具有多层级组件关系的产品展示。|M7|验证|examples/district|space-audit district.browser|[空间 L28](SPACE-AUDIT.md#L28)|通过|变更后重放本场景|
|02-A4|外部模型导入后，能够独立修改部件、材质和运动状态。|M7|验证|examples/imported|assets.browser checks|[空间 L29](SPACE-AUDIT.md#L29)|通过|变更后重放本场景|
|03-A1|同一个模型在多种材质之间进行实时切换。|M7|验证|examples/district|district.browser|[空间 L30](SPACE-AUDIT.md#L30)|通过|变更后重放本场景|
|03-A2|玻璃、金属和透明物体共同存在的产品场景。|M7|验证|examples/district|medium.browser district.browser|[空间 L31](SPACE-AUDIT.md#L31)|通过|变更后重放本场景|
|03-A3|具有不同时间和灯光条件的室内外场景。|M7|验证|examples/district|space-audit|[空间 L32](SPACE-AUDIT.md#L32)|通过|变更后重放本场景|
|03-A4|近距离观察材质细节及远距离观察整体效果。|M7|验证|examples/district|district.browser patch.browser|[空间 L33](SPACE-AUDIT.md#L33)|通过|变更后重放本场景|
|03-A5|文字和粒子使用与普通模型相同的材质能力。|M7|验证|examples/district|district.browser|[空间 L34](SPACE-AUDIT.md#L34)|通过|变更后重放本场景|
|04-A1|七章连续演示与反复干预|M7|验证|examples/launch|morph.browser space-audit.browser|[空间 L35](SPACE-AUDIT.md#L35)|通过|变更后重放本场景|
|05-A1|可以实际操作和拆卸的机械装置。|M7|验证|examples/mechanism|mechanism|[交互 L51](INTERACTION-AUDIT.md#L51)|通过|变更后重放本场景|
|05-A2|可以拖动并产生真实运动反馈的文字。|M7|验证|examples/launch|continuity.browser morph.browser|[交互 L52](INTERACTION-AUDIT.md#L52)|通过|变更后重放本场景|
|05-A3|用户改变模型参数后，相关对象自动响应。|M7|验证|examples/district|district space-audit|[交互 L53](INTERACTION-AUDIT.md#L53)|通过|变更后重放本场景|
|05-A4|用户随时中断自动演示，进行自由操作，随后恢复原有演示。|M7|验证|examples/mechanism|mechanism.browser|[交互 L54](INTERACTION-AUDIT.md#L54)|通过|变更后重放本场景|
|06-A1|企业年报、下钻与现场推演|M7|验证|examples/annual|annual-extra.browser story.browser|[交互 L55](INTERACTION-AUDIT.md#L55)|通过|变更后重放本场景|
|07-A1|多场景讲解、分支和恢复|M7|验证|runtime/story.js、media.js|continuity.browser|[交互 L56](INTERACTION-AUDIT.md#L56)|通过|变更后重放本场景|
|08-A1|“把视角拉近一点。”|M7|验证|examples/live|replay|[宿主 L13](CONTROL-AUDIT.md#L13)|通过|新表述须重新规划|
|08-A2|“展示一下内部结构。”|M7|验证|examples/live|replay|[宿主 L14](CONTROL-AUDIT.md#L14)|通过|新表述须重新规划|
|08-A3|“把这个零件单独拿出来。”|M7|验证|examples/live|replay|[宿主 L15](CONTROL-AUDIT.md#L15)|通过|新表述须重新规划|
|08-A4|“如果明年成本增加 20%，利润会发生什么变化？”|M7|验证|examples/live|replay|[宿主 L16](CONTROL-AUDIT.md#L16)|通过|新表述须重新规划|
|08-A5|“把两种方案放在一起比较。”|M7|验证|examples/live|replay|[宿主 L17](CONTROL-AUDIT.md#L17)|通过|新表述须重新规划|
|08-A6|“从刚才的位置继续讲。”|M7|验证|examples/live|replay|[宿主 L18](CONTROL-AUDIT.md#L18)|通过|新表述须重新规划|
|08-A7|“把这些数字变成一幅动态关系图。”|M7|验证|examples/live|replay extension.browser|[宿主 L19](CONTROL-AUDIT.md#L19)|通过|新表述须重新规划|
