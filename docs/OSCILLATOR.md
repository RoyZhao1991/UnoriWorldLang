# 回到平衡点

[双车实验](../examples/oscillator/main.wl) 用同样的质量、弹簧和初始位移释放两辆小车。绿色 A 组保持临界阻尼，橙色 B 组可调。左边显示两辆车的即时位置，右边显示从同一初始条件计算出的四秒位移曲线。暂停后仍可拖动曲线游标读数、改变阻尼比并重算。

| 同时释放 | 等待选择 |
| --- | --- |
| ![阻尼比和位移曲线](../examples/oscillator/release.png) | ![相平面和实验选择](../examples/oscillator/choose.png) |

```sh
node wl.mjs web examples/oscillator/main.wl --release --verify -o examples/oscillator/index.html
node --test tests/oscillator.test.mjs tests/oscillator.browser.test.mjs
```

作品为离线矢量页面，可直接打开。按空格播放或暂停。数字键 1、2、3 切换 B 组的欠阻尼、临界和过阻尼示例，R 清除局部试验，恢复宿主参数与叙事游标。拖动曲线在暂停时保留读数，继续播放后回到叙事时间。默认速度下，叙事两秒对应实验一秒。

## 课堂路径

1. 在 `release` 同时释放两车。建议在实验第 1 秒暂停，比较两车是否已经越过平衡点。
2. `choose` 展示位移与速度构成的相平面，等待听众选择。纵轴除以固有角频率后与横轴同量纲。相平面靠近原点表示位置和速度都接近零。
3. 听众选择后，在 `trial` 对齐初态。`testOver` 为真进入 `over`，为假进入 `under`。两组都回到 `result`，在此重新拖动对照。
4. 对没有外力、初速度为零的线性单自由度模型，阻尼过小会越过平衡点，阻尼过大则靠近平衡点很慢。临界阻尼给出无越过条件下最快的回稳。接近临界的欠阻尼在短窗口里可能看不到过零，不能据此改判类型。理想模型一般是渐近回稳。

## 公式与范围

[OpenStax 大学物理第 15.5 节](https://openstax.org/books/university-physics-volume-1/pages/15-5-damped-oscillations) 介绍黏性阻尼方程与回稳条件。[MIT 18.03 的阻尼讲义](https://live.ocw.mit.edu/courses/18-03sc-differential-equations-fall-2011/7e212064ad281d00e1dac893b1f722a7_MIT18_03SCF11_s13_2text.pdf) 给出常系数方程的三类根。本作品假设弹簧在线性区内、阻力与速度成正比、质量和劲度系数不随时间变化。模型未计入干摩擦、间隙、轮子转动惯量或外部驱动。

[std/oscillator](../lib/oscillator.wl) 以 SI 单位实现解析解。方程为 (m x″ + c x′ + kx = 0)，令 ω₀ = √(k/m)，ζ = c/(2√(km))，α = ζω₀。初态为 (x₀,v₀)，任一时刻取

- x = Cx₀ + B(v₀ + αx₀)
- v = Cv₀ − B(ω₀²x₀ + αv₀)
- E = (kx² + mv²)/2，dE/dt = −cv²

欠阻尼时，令 β = ω₀√(1−ζ²)，则 C = exp(−αt) cos(βt)，B = exp(−αt) sin(βt)/β。临界时 C = exp(−αt)，B = tC。过阻尼时用两实根的指数直接组合。临界附近使用级数避免两个近似相同的指数相减。变更阻尼时，把切换时刻的位移和速度原样作为下一段的初态。图中每条曲线用 145 个采样点连线，游标处的读数直接由方程求解。

| 端口 | 范围 | 用途 |
| --- | --- | --- |
| mass | 0.5–4 kg | 两车质量 |
| stiffness | 4–36 N/m | 弹簧劲度系数 |
| displacement | 0.05–0.12 m | 初始位移，初速度固定为零 |
| zeta | 0–2 | B 组目标阻尼比 |
| switchAt | 0–4 s | 0 从初始条件重算，正数表示在实验第几秒将 B 组从 ζ = 0.18 切换至目标值 |
| testOver | 布尔 | 条件分支的选择 |

`wl.io.state().outputs` 给出 `sampleTime`、`ratio`、`omega`、`coefficient`。后者是当前实际阻尼系数，单位 N·s/m。`reference` 和 `experiment` 各为 [位移 m, 速度 m/s]，`joules` 为两组机械能。`sampleCount` 只在重建两条轨迹时增加，单纯播放不重复计算整张图。

## 可复现对照

[离线浏览器测试](../tests/oscillator.browser.test.mjs) 从初始书签 S0 开始，跳转到实验第 1 秒保存 one。改变 B 组的 switchAt 为 1、zeta 为 1.8 时，游标处位移与速度保持连续。从 S0 单独创建 alternate 分支，将 zeta 改为 1.8 后再跳转到同一时刻，此时 B 组已从起点按过阻尼推演。A 组读数保持原值。恢复 one 时核查原分支、时钟、两组输出、控制权与焦点。接着在选择章两次恢复同一书签，分别点击两个选项，核对事件次序与结论章等待。

[独立数值参考](../tests/oscillator.test.mjs) 使用双精度四阶 Runge–Kutta 积分原方程，步长不大于 1/4096 秒，并在切换时刻精确分段。验收前设定绝对误差上限，位移 2×10⁻⁶ m、速度 2×10⁻⁵ m/s。648 个状态覆盖三组质量、刚度和初位移，九个阻尼比、六个时刻与两种切换设置，分别核对两辆车。实测最大误差约为 7.13×10⁻⁸ m 与 1.30×10⁻⁶ m/s。另测无阻尼守恒、机械能耗散、输入切换连续性与缓存复用。这是限定输入范围的数值抽样。
