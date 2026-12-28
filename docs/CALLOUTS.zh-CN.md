# 演示中的动态标注

一个投影点只需给出归一化位置。文字沿声明的左列或右列避让，保留节点、读数、选中键和键盘焦点。完整可运行样例见 [河流观测](../tests/callouts.wl)。

```wl
output point:vec2=vec2(0.49,0.44)
presentation {
  version:1,lang:"zh-CN",
  chapters:[{id:"sample",title:"水位观测",layout:"stage",
    callouts:{east:{bounds:[0.67,0.14,0.28,0.62],side:"right",gap:8}},
    nodes:[
      {id:"upstream",kind:"text",text:"上游",
        pin:{group:"east",at:"outputs.point",key:"up"}},
      {id:"middle",kind:"label",text:"中游",pin:{group:"east",at:[0.53,0.44]}}
    ]
  }]
}
```

- 舞台左上角为 (0, 0)，右下角为 (1, 1)。`at` 可以是常量点或 vec2 输出。三维位置由作品通过相机投影为舞台点，若在相机背面请输出舞台外的坐标。当前无自动深度遮挡检测。
- `bounds` 依次为左、上、宽、高，可用常量或 vec4 输出。按画幅动态改变列位置可绑定 `aspect`，见样例。各列由作者划定，须为正文和图表预留空间。带 `fit` 的印迹会把标注列视为障碍。各列独立求解，未做跨列或任意形状的碰撞检测。
- `side` 表示列位于点的哪一侧。右列从左边缘接引线，左列相反。`gap` 是最小行间距，单位 CSS 像素，默认 8。按投影纵坐标排序，等高点按声明顺序排列。目标为最小化各文字框中心到目标纵坐标的平方距离之和。引线不保证在任意二维点分布下无交叉。
- 每列支持 1 至 16 个顶层水平 `text` 或纯文字 `label`，可用富文本、数值格式、字重和自动换行。不同时指定固定位置、路径、竖排或 `flow.avoid`。竖直避让由编译至 WebAssembly 的 [std/labels.layout](../lib/labels.wl) 计算。浏览器测量真实行高，输入不变复用上次解。水平移动、选中或更新读数且行高不变时无需重解。
- `key` 可选。提供时可点击或用 Tab 聚焦后按 Enter 或空格，联动相同键的图表和文字。指定同章 `chart` 时还执行该图表的 `select` 绑定。行数据过滤后若键不存在，标注保留文字，停用本项选择并报告 `CALLOUT_KEY`。
- 静态非法坐标、未知组、输出类型不符等报 `E0270`。离开舞台的动态锚点会隐藏，返回后恢复。异常值或位置报 `CALLOUT_POINT`、`CALLOUT_BOUNDS` 或 `CALLOUT_SIDE`。空间不足时 `CALLOUT_NO_SPACE` 附所缺高度，整列切换为滚动文字，暂时撤下引线。不可拆分内容超宽报 `CALLOUT_WIDTH`。计算约束或精度异常报 `CALLOUT_INVALID`。
- 调试时可读 `wl.io.callout("upstream")`，含锚点、实际文字框、已显示读数、选中态和该列求解次数。状态为 `placed`、`hidden` 或 `list`，离章返回 null。`wl.io.diagnose()` 返回当前诊断。

图表可以通过可选的 `maxHeight` 指定占视口高度的上限，范围为 (0, 1]。在[热设计实验](../examples/heat-contact/main.wl)中，图表最多占 24.6% 的视口高度，竖屏下方保留三维物体和标注列的空间。该值不参与物理求解。未使用该字段的发布页不包含这段尺寸逻辑。

## 验证

```sh
node --test tests/callouts.test.mjs tests/callouts.browser.test.mjs
```

示例覆盖中英日文字、重合点、动态换序、间距、数值格式一致、焦点与选中、恢复、退化和章节切换。浏览器测试分别打开离线开发页和发布页，核对 1200×720 与 390×844 下的文字框与 SVG 引线坐标。它不测三维深度，也不作为跨引擎性能成绩。
