# 双轴齿轮检修

[作品入口](../examples/mechanism/main.wl) 声明四个叙事章节与公共端口。[装配文件](../examples/mechanism/assembly.wl) 负责几何、材质和零件命中形状。实际行为在固定步长的 Wasm 仿真中计算。三维显示需要 WebGPU。

```sh
node wl.mjs web examples/mechanism/main.wl --release --verify --gpu-check -o examples/mechanism/index.html
node --test tests/mechanism.test.mjs tests/mechanism.browser.test.mjs
```

初始视图中的讲解暂停，电机仍运转。底栏播放后依次展示传动、沿轴拆解、单件检修和复位。拖动端盖或两只轮的实体部位，零件沿本地轴线移动，放开后弹回。拖空白处环视，滚轮缩放。双击取出指定件，再次双击相同件归位。E 强制展开，P 停启电机，数字键 1 至 3 分别取出端盖、主动轮和从动轮。R 清除本地手动调整，H 隐藏作品文字。宿主选中项、叙事位置与输入参数由外层协议管理。

| 传动状态 | 检修状态 |
| --- | --- |
| ![组装](../examples/mechanism/assembled.png) | ![拆解](../examples/mechanism/exploded.png) |

## 可复用的几何和运动

- [std/gears](../lib/gears.wl) 用齿数和模数求分度圆，以 20° 压力角采样渐开线齿廓。齿圈网格、孔壁与输入事件的窄相位射线求交共用参数。主动轮 34 齿，从动轮 22 齿，转速关系为 −34/22。齿面离开时驱动按轴向距离逐渐停止。
- [std/mechanics](../lib/mechanics.wl) 包含观察射线、轴向投影、双面三角形、圆筒和盒体求交。最近交点产生一次捕获。端盖与轮辐使用圆筒和盒体近似，微小倒角和表面文字没有独立拾取区域。齿轮碰撞采用既定传动比和轴向止挡，未对每一对齿面做动态接触求解。
- `spring` 用隐式欧拉法计算质量、弹簧、阻尼和恒定加速度下的位移和速度。角度与角速度可复用同一公式。导轨在单向止挡投影位置，并只反弹指向止挡的速度。120 Hz 更新。坐标单位为 100 mm，轴孔直径间隙 0.2 mm，构建时核对 0.19 至 0.21 mm 的容差以及分度圆中心距。
- 钢、铜和铝使用示例密度、估算的 195 cm³ 体积和不同的回弹系数。模型用于说明材质变化对运动的影响。没有计量校准、载荷分析或制造公差认证。

## 发布版接口

通过 `wl.io.describe()` 读取当前要求。每次命令使用最新分支、代次、版本、有效期和唯一标识。可用以下调用在浏览器检查当前作品。

```js
let id = 0
function command(action, args={}) {
  const {generation, revision, branch} = wl.io.state()
  return wl.io.command({id:'demo-'+(++id), source:'user', generation, revision, branch,
    expires:Date.now()+10000, action, ...args})
}
command('jump', {key:'service'})
command('save', {key:'repair'})
command('fork', {key:'alternative', from:'repair'})
command('set', {changes:{zoom:1.35, azimuth:0.18, isolate:2, travel:0.7, finish:2},
  units:{zoom:'x', azimuth:'rad'}})
```

观察分支画面后发送 `command('restore',{key:'repair'})`。若需接管自动拆解，先对 `explode` 发送 claim，结束时发送 release。写入生效和零件结束弹性过渡是两个不同的时刻。

| 输入 | 范围与用途 |
| --- | --- |
| zoom、azimuth | 0.5 至 3 倍，方位偏移 −1.2 至 1.2 rad |
| explode、travel | 均为 0 至 1，前者由叙事轨道驱动，后者是所选部件的额外检修行程 |
| isolate | 0 归位，1 锁紧盖，2 主动轮，3 从动轮 |
| finish、rpm | 0 钢、1 铜、2 铝，输入转速 0 至 60 rpm |

`outputs.positions` 和 `velocities` 的顺序为端盖、主动轮、从动轮。`clearance` 为端盖相对主动轮的止挡余量，`angles`、`speeds` 按主动轮、从动轮排列。读取 `coverPoint`、`gearPoint`、`followerPoint` 可以定位画布中心坐标系中的测试点，单位为视口高度的一半，纵轴朝上。`captured` 为捕获编号，`behind` 记录端盖挡住的轮，`actions` 为已接受的点击次数。

## 验收边界

专项测试用默认 Chrome 图形适配器从断网的单文件进入，使用真实鼠标和触摸事件及公开端口，不访问检查器。检查遮挡、拖出视口、失焦、双击、第二指不干扰主指、触摸取消、缩放、冲突拒绝、非法整批、独立分支和恢复后只进入一次后续章节。另用 2,000 步混合输入检查行程与间隙，允许浮点余量 10⁻⁶。对优化与未优化程序逐步比对相同输入的全部可观察输出。

本作品使用单指拖动，双指缩放时不转移已捕获的零件。每个触点单独跟踪，失焦、丢失捕获和恢复拖动中的书签时取消旧手势，取消时传入 button = −1。它未验证多指各自拖动不同零件或任意外部网格的逐像素拾取。物理仿真和装配复位的样本测试不构成这些性质的通用形式证明。

### 独立镜头与回放检查

暂停讲解只固定故事时钟。三条零件导轨和镜头取景各有独立弹簧，均继续按 120 Hz 运行。最后一个零件归位时，取景仍可能在移动。`cameraSettled` 表示取景弹簧已到达目标且速度为零。若要用保存点做严格的静帧比较，先让电机停转，等到三条 `velocities` 都为零且 `cameraSettled` 成立。保存进行中的运动同样有效，恢复后应以同样的输入和模拟步数比较轨迹，单独核对后续章节事件仅触发一次。
