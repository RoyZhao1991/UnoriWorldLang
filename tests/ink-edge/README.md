# 《形态与秩序》字形几何诊断

从仓库根目录执行。使用支持硬件 WebGPU 的桌面 Chrome，流光版原始对照依赖本机的宋体、苹方和 Helvetica Neue。其余三组均从作品载入沧循体，无需安装。

```sh
work=$(mktemp -d)
node tests/ink-edge/probe.mjs evidence/cb016da/form-order.wl "$work/base"
node tests/ink-edge/probe.mjs examples/form-order/main.wl "$work/realbase" --same-font
node tests/ink-edge/probe.mjs examples/form-order/main.wl "$work/after" --coverage outline
node tests/ink-edge/probe.mjs examples/form-order/main.wl "$work/hd" --width 1920
node tests/ink-edge/edge-score.mjs "$work/base" "$work/realbase" "$work/after" "$work/hd"
node tests/ink-edge/audit.mjs
node --test tests/ink-edge/topology.test.mjs
```

默认使用 3840×2160、设备像素比 1、原生渲染与 4× MSAA。可在各次 probe 命令中加 `--width 1920` 复测 1080p。每次采集使用新输出前缀。测试页面自动清理，输出目录中保留每个时刻的墨迹覆盖图、实际字体的原始蒙版、摘要和数值记录。覆盖图在黑底上以白色表示完全覆盖。它只用于检查成字时的几何，无法验证高光、材质、性能或变形中途的美术表现。

`--same-font` 将当前演示的 presentation 声明移入归档程序，保留旧几何、尺寸、动画、采样器和材质。对比 realbase 与 after 时，检查原始蒙版摘要是否相同。离线 audit 检查仓库内的记录与源程序，不会采集新画面。

## 采集方法

1. 从指定 WL 程序生成一次性副本。保留相机、字形、位置、几何、动画时间、物理输入和全部实例。移除表盘与金球，禁用后期效果，天空置黑。仅将成字部分的材质改为无光照白色。在新程序中使用同一 `outline(f).w` 做双面裁切，检查编译后材质仍输出样本掩码。
2. 由离线调试页推进到第 72、584、1123 步，对应「形」「序」「30」。数字先在第 1087 步绘制一次，测量时要求 480 毫秒过渡已经结束。按真实线性 HDR 读回红通道，白色占比只能为 0、1/4、1/2、3/4、1。仅截取覆盖包围盒及周边空白，保存的 x0、y0 是其在原图中的起点。
3. 记录浏览器实际用于生成采样点的 Canvas Alpha。通过 CDP 的 CSS.getPlatformFontsForNode 检查正文片段实际使用的字体，并另存 Canvas 的 font 字符串。前者指向正文节点，不能单独证明 Canvas 没有发生字体回退。检查两次采集的字体和原始蒙版摘要后再比较。
4. 分别按两个作品版本声明的几何和相机，将各自源字形投影至画面。原版复算边沿起伏与倒角深度，取四次逆投影迭代。新版根据文字框比例使用等比平面。轮廓参照来自采样前的字体蒙版，独立于粒子布点和 GPU 轮廓场。原版曲面近似可计入少量偏差。更改作品尺寸、坐标、字体排布或时序后需同步检查本测试的投影和断言。

## 指标

- 以覆盖达到 50% 为前景。前景按八连通，背景按四连通。参考蒙版的真实字腔与输出封闭空白按区域交并比大于 0.5 一一配对。未配对的输出空白计为额外孔洞 extra，未匹配的参考字腔单独计入 missingCounters。extraWithZero 只计包含至少一个完全露底像素的额外孔洞，extraFull 是这些孔的完全露底像素数。
- deepFull 统计在参考笔画内，半径 3 像素的离散圆邻域全部属于笔画、实际却完全露底的像素。它也会发现与外界连通的豁口，范围和 extraFull 不同。iou 表示原始字形投影与实际前景的交并比。
- 水平和垂直扫描时，在像素中心之间插值半覆盖交点。对参考边缘，取两侧各隔 3 条扫描线最近的同向交点。两侧横向偏移各不超过 2.75 像素且二阶差分绝对值不超过 0.55 像素时，才视为适合测量的平滑段。实际交点的同向匹配半径为 8 像素。deviationPx 为投影到参考法向的偏移，roughnessPx 是中心偏移减去两侧偏移平均值后的法向残差，单位为原生像素。miss 和 missTriples 单列中心及两侧无法匹配的情况。该指标衡量局部毛边，不能代替整体字形、笔锋与缺口的核验。
