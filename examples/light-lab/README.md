# 光的去向 · 玻璃实验室

交互演示。拖动角度或者让三章自动播放。先看光路，再测接收屏上的横向距离，最后观察第一次透射的能量如何分配。桌面横屏显示三维投影标注，窄屏改为上下分区。光点是传播方向示意，未按光速或两种介质的传播时间标定。

## 运行

在项目根目录用 Node.js 22 运行。用支持 WebGPU 的浏览器打开生成的 `lab.html`。

```sh
node wl.mjs web examples/light-lab/main.wl --verify --release -o lab.html
node wl.mjs inspect examples/light-lab/main.wl --json
node wl.mjs catalog "optics slab"
node wl.mjs catalog labels.row
node wl.mjs catalog reserveDigits
node wl.mjs catalog on_change
```

## 修改

| 改动 | 应核对的结果 |
|---|---|
| 调整初始角度 `angle` | 光路、落点和图表都来自 `measureBeam`。改变角度时 `revisions` 增加，切换章节不会增加。 |
| 更换平板材料 | `optics` 的 `ior` 参与建模。第三章说明中的折射率也是作者写的，改材料时同时改文案。 |
| 改平板厚度或接收距离 | 单位为毫米，`on view` 中每毫米为 0.1 场景单位。当前几何示意图与文案由作者绘制，需要同步改变。 |
| 调整投影标注 | `labels.row` 接收锚点坐标、尺寸、数量、上下界和间距，只在 `SOLVED` 时读取结果。 |
| 更换数据单位 | 在 `flow.units` 增加自定义单位。数字与单位可分开设样式。保留 `motion.target` 和 `key` 与对应图表的行键。 |

[模型和边界](../optical-model/README.md) · [依赖判定](../../docs/ON-CHANGE.zh-CN.md) · [段落排版](../../docs/TYPOGRAPHY.md)

## 验证

```sh
node --test tests/light-lab.test.mjs
node --test tests/light-lab.browser.test.mjs
node tests/light-lab-audit.mjs
node tests/light-lab-cost.mjs
```

浏览器测试使用断网环境，按六个状态检查每个视口。最后两步检查正文数值、图表文字、柱子高度和动画交接结果。离线审计重新生成发布页，比较摘要并在 Wasm 中重放输入。
