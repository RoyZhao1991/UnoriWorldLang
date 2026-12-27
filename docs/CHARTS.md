# 交互图表

`runtime/charts.js` 提供统一的 SVG 绘制与交互接口。图形直接响应宿主的模拟时钟，纯二维使用不需要 WebGPU。所有示例数据见 [20 例图谱](../examples/chartbook/samples.json)。浏览器测试逐个独立装载这些对象，未使用线上字体、底图、服务或脚本。

## 复用决策

现有 `runtime/vector.js` 的 SVG 绘制按指令序号保留元素。数据排序和下钻需要按记录、字段和图形语义保存身份。沿用原生 SVG、增量写属性和统一时间步的做法，把数据映射、比例尺和布局算法集中到一个可内联模块。数据契约与精确计算仍归账本。图表只负责投影、选择与表达。

评估了 [D3 的线性比例尺](https://d3js.org/d3-scale/linear)、[树布局](https://d3js.org/d3-hierarchy/tree)及 [d3-sankey](https://github.com/d3/d3-sankey) 的输入和输出约定。当前布局采用独立实现的线性映射、角度累计、分层有向图、流量比例和等距圆柱投影。沿用数据域到屏幕域的映射和按流量分配带宽的通用方法。这样可直接嵌入发布页，保留精确字符串，省去外部模块加载与第二个调度器。本模块未引入、复制或分发第三方绘图库、字体或地理素材。若需优化大型图交叉或地理投影，可在构建阶段替换布局函数，并在采用前重新核对所选版本、许可与声明。

## 接入

```js
import {createChart} from './runtime/charts.js';
const chart = createChart(container, {
  onSelect(key, row) { scene.focus(key); },
  onDrill(key, row) { report.enter(key); },
  onChange(event) { log(event); }
});
chart.update({
  type:'column', title:'营业利润', unit:'万元', duration:0.4,
  series:[{key:'value',label:'本期'},{key:'prior',label:'上期'}],
  rows:[
    {key:'east',label:'东区',value:'350.00',prior:'250.00'},
    {key:'west',label:'西区',value:'150.00',prior:'150.00'}
  ]
});
chart.select('east');
chart.update({type:'line'});
// 在已有的场景帧回调中执行。dt 用秒。暂停时传入 0。
chart.frame(dt);
```

容器需有可用宽高。首帧立即可见，之后 `update` 合并顶层属性，传入的数组整体替换。改系列、数据集或图种时请显式清除不再适用的 links、series 等字段。切换图种重置视窗。duration 为 0 时立即呈现。容器尺寸改变后，后续 frame 调用会重新排版。销毁时调用 `chart.destroy()`。

| 图形类型 | 行字段与约定 |
| --- | --- |
| column、bar、line、area | 纵柱、横条、折线、面积。多系列成组。缺失点令折线断开。柱与折线点共用图形身份。 |
| pie、donut | 非负份额。多系列从外至内分环，零总量返回诊断。donut 可设置 centerLabel。 |
| scatter、bubble | x 为横坐标，系列为纵坐标，气泡面积与非负 size 成比例。 |
| radar | 至少三行，按输入顺序排列维度。同一数值域比较多个系列。 |
| heatmap、table | 行为类别，列为数值系列。热力图按最大绝对值归一化，以颜色区分正负。 |
| waterfall | 单系列变化额。total 为 true 的行从零画到显式合计，后续增减从该值继续。 |
| funnel | 按输入顺序，用非负值编码阶段宽度。 |
| tree、flow、network、sankey | 行为节点。用 parent 指向父键或传入 links 数组，每条含 source、target 和可选 value。树要求单父无环，流程图按方向连线，关系图按圆周排布，桑基图要求正流量、有向无环。 |
| timeline | start 与可选 end 接受同单位数值或 YYYY-MM-DD。单点画里程碑，日期按 UTC。 |
| map | 用 lon、lat 定位，或给行传入 GeoJSON Polygon、MultiPolygon。features 接受底图多边形数组，bounds 按西南东北京纬度给出。数据和边界由作品提供，不自行请求地图。 |
| kpi | 按可用宽度分栏的指标卡。 |

行 key 是稳定且唯一的字符串或安全整数，回调中统一为字符串。label 为展示文字。普通图形未注明系列时读取 value。系列可用键名或含 key、label、color、unit 的对象。传入十进制字符串可保留原始小数尾零与精确大数。坐标、面积、几何累计及刻度仅用于视觉投影。账本提供经独立核验的合计，避免从像素、刻度、气泡或流带反推财务金额。读数使用 `snapshot().points` 的 values 和 text。可在创建时注入 format(value, series, row)。theme 可取 dark，labels 为 false 时精简标注。缺值显示破折号，非法数字、重复键和缺失边端点会拒绝整个更新。

## 交互与回归

单击或空格选中，双击或 Enter 发出下钻事件。回调由外层根据键装入对应数据、更新三维对象或建立返回点。空白处点按和 Esc 取消选择。滚轮放大局部后可拖动平移。长表格滚轮滚动，组合 Ctrl 或 Command 缩放。键盘还支持加减号。控制端可调用 select(key)、drill(key)、zoom(1 至 8)、reset()。程序选中默认静默，避免多图相互触发。删除记录清除对应选中状态。

`snapshot()` 返回键、原始值、格式化读数、选中、视窗与动画状态。diagnostics 可包含 missing-value、short-label、zero-sum、scroll 和 out-of-bounds。长标签截断后通过原生提示和辅助功能名称保留全文。超密关系图可能有连线交叉，等距圆柱投影要求预先裁好边界并拆分跨日期变更线的多边形。更新时重新计算布局，DOM 仅写变化属性。动画过程仅访问变化集合，文字读数采用目标值。当前未提供大型图自动避让、表格虚拟化或通用投影库。

运行 `node --test tests/charts.test.mjs tests/charts.browser.test.mjs`。离线 Chrome 测试检查各图的行键、坐标和文字边界，实际派发鼠标点击、双击、滚轮及键盘事件，检查重排后的柱折转换、缩放、静止帧零写入与销毁。

## 现场切换

播放器在公开对象的 chartTypes 中列出可切换类型。共用分类及数列的 column、bar、line、area、table、kpi、heatmap 可互换，pie 与 donut 可互换。其余保留各自数据协议。切换到需要其他维度、日期或边的图形，应另行声明并提供有效数据。对象操作拒绝不兼容映射。若作品提供的动态序列无法布局，保留最近一次有效图形并在节点 data-error 和提示条显示原因。新的有效数据可恢复。
