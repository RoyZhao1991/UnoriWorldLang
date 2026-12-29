# 岸电接点

将错位从 0% 拉到 100%，看电流和接点发热如何变化。左边的数字是两端温度的较大值，单位为摄氏度。右侧光柱表示发热功率与当前供电电压下理论峰值的比值。顶部灯带按流过的电荷移动。紫色接缝表示电绝缘。底图按当前文字和控制区域自动避让。

默认 24 伏时，完整贴合的两端通过 4.7603 安培，界面发热约 23.605 瓦。错位 74% 时电流降到 2.9976 安培，界面发热约 36 瓦。完全错开后电流和发热都归零。选择电绝缘膜，几何和传热关系继续生效。断开接点后，两种接触都消失。温度有热惯性，断电后仍随空气冷却。

## 模型边界

[程序](main.wl)是一个简化的直流电热演示。外部供电、电阻负载各 2 Ω。矩形导体的物理尺寸为 80 × 60 × 40 mm。电学使用等势体，热学使用两个集总热容，环境初始 22 °C。两侧各分配一半接点耗散热。线缆和外部负载散热不进入两个热容。电绝缘膜是局部定律覆盖，保留接触热阻。显示用的倒角、表壳和灯带不改变平面接触面积。禁止用演示参数作设备选型或运行依据。

作者在 WL 中给出电源、负载、尺寸、环境、材料属性、电绝缘覆盖、热源分配、求解时间步和测量目标。编译器和标准库按位置识别出正面积接触，选取导电、导热及空气换热定律，生成两个节点的电流平衡与两个温度的隐式热平衡，逐步消元并发布成功解。两组网络间的耦合方向、焦耳热换算和表盘满量程由作者明确指定。温度没有反过来改变电阻。

[双精度独立参考](../../tests/shore-power.test.mjs)直接以重叠面积、电路串联关系和二阶矩阵求逆验证。两套网络各自检查面积。浏览器检查 390×844、1280×720、原生 1080p 和 4K，各 9 个交互时刻。CPU 的状态区恢复检查和跨设备复现实测分别记录。

## 从仓库根目录复核

```sh
node wl.mjs inspect examples/shore-power/main.wl --equations
node wl.mjs inspect examples/shore-power/main.wl --impact slide --through --to main.dial
node wl.mjs inspect examples/shore-power/main.wl --impact isolate --through --to presentation.temps
node --test tests/shore-power.test.mjs
node --test tests/shore-power.browser.test.mjs
node wl.mjs run examples/shore-power/main.wl
```

离线字体来自 Unori Sans v0.201 的 02-B 和 02-C。两个 291 码位子集包含可见字符和等宽数字，目录内含许可、署名、字形轮廓及度量摘要。使用原发行压缩包、FontTools 4.69.1 和 Brotli 1.2.1 可离线复核。以下命令重新生成该目录中的字库和校验记录。

```sh
python3 examples/form-order/fonts/rebuild.py /path/to/UnoriSans-0.201.zip examples/shore-power/fonts
```
