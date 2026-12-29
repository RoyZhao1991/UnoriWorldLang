# 高级文本、字库与现场检查

[潮汐手记](../examples/typebook/main.wl) 依次演示三语图文、异形绕排与竖排、正文数字放大并进入柱状图。可离线首次打开。第一章修改站点名称，第二章切换横竖屏，第三章在播放中调节潮差。示范数据用于检验绑定与动画。

## 声明与排版

在 presentation 的 text 节点添加下列字段，由浏览器使用本机排版器和嵌入字体完成字形塑造。布局与动画采用同一组 DOM 和 SVG 元素。

| 字段 | 作用 |
| --- | --- |
| rich | 有序的文字片段列表。支持 text、id、lang、dir、font、size、spacing、weight、color、italic、underline、background、nowrap、format 及 motion。size 与 spacing 传数值时使用 em，外层节点的 size 按正文比例指定。保留换行符。 |
| rich[].reserveDigits | 在段落文字片段上预留 1 至 32 个半角数字的最小宽度。用当前字形的 0 字宽和表格数字，末端对齐。更长的内容自然撑开，原文和复制内容不补零。暂不覆盖路径文字。 |
| format | 数值字符串可配置 group、minDigits、prefix、suffix。默认仅添加千分位并补齐小数。需要固定显示位数时使用 [decimals](DECIMAL-RUNS.zh-CN.md)，可同时指定 locale。 |
| flow | leading 是行距比例，indent 是首行缩进，columns 为最多列数，minColumn 为最小列宽，gap 为列距，后三者中长度单位为 em。balance 平衡短标题。transition 用模拟秒控制相邻单行片段重排的平滑过渡。 |
| flow.avoid | 数组元素含 side、width、height、shape、margin、x、y。shape 使用 CSS 圆、多边形等形状。可直接提供 label 和 background，也可用 id 将同屏图形放入浮动避让区。例如 `{id:"figure",width:150,height:150,shape:"circle(48%)",side:"right"}`。三维投影须由场景提供对应屏幕占位。 |
| vertical | true 为自右向左的竖排，"lr" 为自左向右。用 flow.height 约束每列高度。 |
| path | d 为 SVG 路径，viewBox、offset、anchor、stroke、width 控制坐标、沿线起点、对齐与引导线。曲线使用矢量文本，仍可替换与复制。 |
| motion | unit 可为 paragraph、line、word、char 或 run。按显示行、分词和字素分组，避免把组合附加符切成两半。duration、delay、stagger 用秒。from、to 允许 x/y/z 位移、rotate 角度、scale 和 opacity。path 为二维或三维路径点列表。easing 为 spring 时可设 damping 与 frequency。 |
| motion.target | 指向同屏柱图的 id，key 是数据行标识，series 指定系列字段。peak 为额外放大比例。动画保留原句中的数字，屏幕上的同值副本移向对应柱顶。 |

每个动画默认读取章节 elapsed，可选 clock 为 time 或 simulation。暂停和跳转均由宿主驱动。保留相邻片段，数据更新时只替换发生变化的文字。将需要连写或复杂塑形的文字按词或整段处理。逐字拆分可能破坏原有连字。需要真实三维字形与逐笔分解时，使用[金属字示例](MORPH.md)。

## 数字、单位与中文标点

例如在演示中用 `{text:"{values.angle}",reserveDigits:2}` 绑定 0 至 60 的入射角，后一个片段书写度数符号。将其与 `flow.keepUnits` 组合，数值由 42 变成 0 时仍保留两位字宽，度数符号紧随数值。

普通段落可以开启 `flow.keepUnits`。下面的 `text` 节点绑定作品中已声明的 `values.rate`。

```wl
{id:"body",kind:"text",lang:"zh-CN",
 flow:{keepUnits:true,units:["万亿次/秒","台套"]},
 rich:[{text:"当前吞吐（"},{text:"{values.rate}",weight:700,format:{}},
       {text:" GB/s），持续运行 24 小时。"}]}
```

排版使用绑定和格式化后的整段原文。中文开括号与后一个字素同排，句末标点与前一个字素同排，数字与常见单位（如 GB/s、°C、元、小时）同排。可用 `units` 追加自定义单位，按字面匹配并优先取最长的单位。数值支持符号、小数、千位分隔和科学计数法。保留空格和显式换行，允许跨多个样式片段组合。未启用时沿用原排版。SVG 路径文字不支持此选项。

检查时，组合比整行还宽会报告 `UNBREAKABLE`，给出原文、段落内 UTF-16 起点和量得的尺寸。出现替换字符，或所选字重和声明的备用字体都缺字时，`MISSING_GLYPH` 给出字体、片段、绑定路径、当前文字、字符及 Unicode 码位。系统回退字体的实际字形覆盖情况仍须在目标环境核对。

含内嵌字体的网页可按需调用 `wl.io.glyphCoverage()`。打包时从字体的 Unicode 字符映射表提取区间，共享等价字重的区间数据。检查当前正文和标题时按字体列表和请求字重逐项查找。可读取的字体映射优先于手填的 `coverage`，两者冲突会留在 `attempts` 里。没有映射快照时可以用声明作为依据，结果会标注 `source`。

每个片段的 `glyphs` 按字素去重。`mapped` 表示首选字体有对应编码，`fallback` 表示声明的后备字体有编码，`missing` 表示列表内均缺失，`replacement` 表示原文含 U+FFFD。系统字体、组合字形、跨片段字素和未支持的格式可能返回 `unknown` 或 `unsupported`。这些状态不会当成缺字报警。编码映射不能证明字形的轮廓、连写、三维采样或浏览器实际选用的字体正确。无内嵌字体的发布页会省去接口，工具可用 `wl.io.glyphCoverage?.()` 探测。

## 检查与边界

用 `wl.io.diagnose()` 按需检查当前页面，记录 code、object、bounds、chapter、time、reason 与 help。报告覆盖越界、意外重叠、异常断行、小字号、内容密度、前景对比度、标题层级、动画遮挡及动态布局跳动。诊断还识别替换字符、缺失的图表目标与不一致的数值。声明字体的 coverage 后可检查额外字符。随附的 Tide.json 与 TideBold.json 提供子集实际覆盖范围。

字号、密度、层级与对比度采用可复查的启发式阈值。重叠检查以外框为准，复杂图案、透明背景和作者有意叠放的效果需人工复核。动态检测只覆盖取样时刻。测试在同一台设备上使用 Chrome 的三个视口，不能推断不同操作系统所有字体的像素结果相同。

## 创作期子集

```sh
python3 -m venv toolkits/fonts/.venv
toolkits/fonts/.venv/bin/python -m pip install -r toolkits/fonts/requirements.txt
for weight in 400 700
do
  target=Tide
  if test "$weight" = 700
  then target=TideBold
  fi
  toolkits/fonts/.venv/bin/python toolkits/fonts/subset.py "$NOTO_SC" "examples/typebook/$target.woff2" --weight "$weight" --text examples/typebook/main.wl --extra "北岸码头晨间水文观测点站海峡两岸" --license examples/typebook/OFL.txt --family "Tide SC"
done
node wl.mjs web examples/typebook/main.wl --verify --release --notice examples/typebook/OFL.txt -o examples/typebook/index.html
node --test tests/typography.browser.test.mjs
```

已提交可直接构建的两个 WOFF2 子集，无需安装 Python 依赖。仅重做子集时把 NOTO_SC 指向 Noto Sans SC 2.004 可变 TTF 原件。源文件校验和与覆盖清单见同目录 JSON。示例使用本机已提供的 Noto Sans SC，按原附 [OFL 1.1](../examples/typebook/OFL.txt) 保留版权和许可，修改后的字体家族名为 Tide SC。创作期使用 FontTools 4.69.1 和 Brotli 1.2.1，两个包的本地许可均为 MIT。只把裁剪结果与字体许可随作品分发。其他字库需使用其对应许可。

## 复用决策

- 保持项目已有的 DOM、CSS 网格和 SVG 支持，原生换行、浮动避让、竖排和文本路径可直接测量最终字形位置。[Pretext](https://github.com/chenglou/pretext) 的文本测量与预测排版可用于以后批量离屏预排。当前验证需要真实 DOM 行框，未新增独立测量器。
- [HarfBuzz](https://harfbuzz.github.io/what-is-harfbuzz.html) 可显式获得字形定位。现有浏览器执行塑形，编译期沿用 WorldLang 的轮廓工具。[Yoga](https://www.yogalayout.dev/) 与 [Taffy](https://github.com/DioxusLabs/taffy) 可作为非浏览器宿主布局候选，此处避免重复建立并维护一份布局树。
- [subset-font](https://github.com/papandreou/subset-font) 提供基于 Wasm 的字体裁剪。选用 [FontTools](https://fonttools.readthedocs.io/en/latest/subset/index.html) 是为了在同一创作脚本内完成字重实例化、裁剪、字体改名与实际字表核查。未来可在相同输入、覆盖率和字重测试下替换。以上候选不作为浏览器运行依赖。

## 模型、图片与图表绕排

flow.avoid 中用 id 指定同章图片或图表，width、height 为占位尺寸，side 默认 left，可设 right。排版引擎把原 DOM 节点放入浮动区，保留图表事件。动态模型用 `flow:{avoid:[{bounds:"outputs.box",margin:8}]}`。作品输出 vec4，对应相机投影的左、上、宽、高，以画面左上为原点，按舞台宽高归一化。绕排器选择较近的一侧，随投影改变重新分配相交行，屏外或零面积时释放空间。当前使用作者或模型计算的保守投影框，不做任意网格的像素分割。避免将文本的自身排版结果反向用于计算相机投影。

正文默认采用浏览器普通换行。相同嵌入字库下，Chrome 与 WKWebView 的 pretty 规则可能在不同字处换行。跨引擎实测在 evidence/story/fonts.json，旧规则在 fonts-before.json。标题可保留 balance。正式工作仍需核对目标系统的字库、缩放与回退。
