# 10.05 双机短测与长测联合复核

**当前结论仍限一台 Apple M4。** 新工具把两台机器的短测与连续长测放在一起检查。原始报告保留逐帧时长、检查点 RGBA、整数状态、快照恢复和重放结果，全程无需录像。场景见 [10.05.wl](../acceptance/10/10.05.wl)，采集细节见 [预算与重放](BUDGET-VALIDATION.md)。

## 已核实的本机记录

三次采集的便携页面 SHA-256 均为 `49a2ba713c699c5f3e8c1501baa3eb70c7631f2fe90213b2878bfed2c188f22d`。固定 320 × 180、576 个动态对象，每帧推进一步、提交绘制并等待 GPU 队列完成。

| 记录 | 计时帧数 | 长测墙钟 | 中位 / P95 / P99（毫秒） |
| --- | ---: | ---: | ---: |
| 当前短测 `evidence/sunpath/m4.json` | 12,000 | 未记录 | 1.4 / 2.8 / 3.0 |
| 双周期 `evidence/branch/soak.json` | 131,042 | 190.3388 秒 | 1.3 / 2.4 / 3.0 |
| [百周期历史归档](PARTICLE.zh-CN.md) | 6,552,100 | 12,646.4463 秒 | 1.4 / 3.2 / 10.7 |

长测在各自的 5 和 201 个检查点通过状态、画面、恢复与重放复核。百周期处于混合负载下，有 33,711 帧超过 16.667 毫秒。三轮环境负载不同，上表只记录本机现象。这些同步延迟不能代表异步渲染吞吐量，双周期时长也不能代表数小时稳定性。旧版 `budget-wl-recovery-current.json` 对应其他构建，无法代替当前短测。

## 采集与比较

在两台机器上用同一版源码执行。下面给出 B 机命令，A 机使用单独的文件名。需要 Node.js 22 或更新版及硬件 WebGPU 的 Chrome。可用 `CHROME` 指定浏览器路径。保存时选用新文件，避免覆盖历史结果。

```sh
FRAMES=12000 node tests/budget-wl-device.mjs capture machine-B > b-short.json
node tests/budget-wl-soak.mjs b-long.json 131042
```

长测帧数在两边必须相同。双周期用于初步复核，百周期改用 6552100 帧。小时级结论按真实持续时间记录。每个长测在一个页面中持续运行，中间不重启、不恢复。两个原始 JSON 文件可供离线检查。

```sh
node tests/budget-wl-device.mjs soak-cross a-long.json b-long.json
node tests/budget-wl-device.mjs pair a-short.json a-long.json b-short.json b-long.json
```

完整仓库下可用 `@hundred` 代替 A 机的百周期长测路径。工具读取历史分段和终态，按顺序在内存中重建报告，核对原始文件摘要，不生成副本。精简源码包若未包含历史分段，则直接使用完整长测 JSON。仅有追加日志时仍须等待恢复和重放结束。

## 怎样解读结果

- `soak-cross` 在两端分别核对每个时长窗口、状态闭式解、同相位逐字节 RGBA、快照恢复和重放，然后比较全部不同相位。双周期和百周期都只采集两种相位。工具还要求页面与本地编译出的便携构建一致。
- `pair` 另查每端短测和长测的构建与硬件描述。若两次采到了同一相位，同机 RGBA 必须一致。短测沿用第 2 版原始证据要求，两端计时帧数相同且至少 12,000 帧。原有 `capture`、`compare`、`cross` 命令保持可用。
- 每像素取两幅图最大 RGB 通道差。全图均值上限 2 码，超过 16 码的像素占比上限 2%。新命令在所有整数起点滑动 20 × 20 窗口，局部均值上限 16 码。比较前不四舍五入。`peakTile` 和 `corner` 记录最差窗口均值及左上角，完全相同的图像没有最差位置。
- 两份长测会分别比较解压后的逐帧微秒值和窗口单调时钟轨迹，任一完整序列重复都会拒绝。短测也检查时长序列重复。改标签、换浏览器、改压缩方式都不能让重复记录通过。缺失硬件信息、软件渲染或相同 CPU 型号也不能通过自动筛查。
- 命令返回 0 只表示报告满足进入人工复核的条件。筛查拒绝时返回 1，见 `hardwareReview.reasons`。原始报告损坏、配对规格不符或缺少恢复证据时直接报错。`physicalDevicesVerified` 始终为 false。JSON 字符串和摘要无法证明主机身份。还需独立确认两台设备来源、软硬件版本、功耗、温度与同期负载，结合资源峰值和尾延迟评估稳定性。
- 这些图像检查只覆盖所列检查点的显示画面。工具没有采集线性 HDR、显示器呈现时间或全部驱动内存，也没有证实其他作品在异机上的一致性。

## 离线反例

```sh
node --test tests/budget-wl-pair.test.mjs tests/budget-wl-soak.test.mjs tests/budget-wl.test.mjs
node tests/budget-wl-device.mjs pair evidence/sunpath/m4.json evidence/branch/soak.json evidence/sunpath/m4.json evidence/branch/soak.json
```

第二条故意把同一批报告交两次，应返回 1。尽管所有采样画面都相同，检查器仍报告相同 CPU、短测计时重复、长测计时重复和时钟轨迹重复。CPU 测试中的合成数据仅用于检验规则。
