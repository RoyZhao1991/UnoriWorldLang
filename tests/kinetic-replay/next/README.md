# 零强度泛光的下一步试验

本目录的补丁以 candidate 为基础，仅供后续验证，本轮候选测量没有包含它。它保留接触阴影和双边滤波，在没有屏幕反射且 F[12].y 为正负零时跳过多级泛光构建。屏幕反射独立读取泛光纹理的 mip 层，所以只要 rays 为真，就必须保持完整链。任何非零强度都恢复完整链。该修改沿用 profile 的编译期裁剪范围，仍分配 mip 资源。

在 tests/kinetic-replay 内运行以下 CPU 复核。

```sh
node replay.mjs candidate build ../.. ./third
git -C ./third apply --no-index "$PWD/next/dead-mips.patch"
node next/check.mjs ./third
node kernel.mjs ./third
```

已核对编译后的实际循环在 1 至 6 层、屏幕射线开关、空深度、深度是否更新和五种增益下的 240 组调度，并核对《潮弦》两档各 112 帧的强度。该项尚未进行 GPU 验证。需先排除着色器 mix 在零增益时仍读取上一轮无穷大或非数值纹理导致的传播，必要时显式跳过该取样。须用真实作品测正值切至零再恢复、屏幕反射与泛光共用、尺寸或历史重建、局部更新和全部回退路径。

后续可在独立目录执行以下画质核验。将 WL_PEER_MODULES 设为上文所述的绝对路径。先逐帧核对与候选的线性 HDR、RGBA、状态、4× MSAA 和绘制数量，再另存第三版的页面哈希与计时原始轮，使用相同的交错日程。禁止将它的计时拼入已归档的 candidate。

```sh
cd third
node tests/kinetic-peer/run.mjs verify ./cold 1920 3840
node tests/kinetic-peer/sequence.mjs ./full ./cold
```
