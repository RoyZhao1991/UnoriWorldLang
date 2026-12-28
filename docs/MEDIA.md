# 透光介质与波浪

要从镜面看到相机背后的玻璃，请另启用 [镜中介质](RAY-INSTANCES.md#镜中介质)。下文主视图的色散、粗糙度等选项不自动延伸到次级光路。

先根据看得见的现象选材质。所有计算使用线性 RGB。几何单位为米时，吸收和散射系数的单位是每米。图集中已有的颜色不能直接当吸收率使用。

| 目标 | 声明 | 必要条件 |
| --- | --- | --- |
| 潮湿表面、积水很薄的地面 | `Surface` 的 `film_*` 或 `std/finish.waterFilm` | 仍要看清基底材质 |
| 有池底的水、透光片材 | `material Name medium` | 后面有当帧可见的实体。没有实体的薄片要给定厚度 |
| 足够深、看不见底的水体 | `material Name medium deep` | 直接采用光学深处的散射极限，可采样平面倒影或环境，不读取折射背景 |
| 镜中封闭雾箱内的光束 | `material Name medium two_sided` | `boundary:true`、朝外的封闭网格和 `cinema` 中的 `rayScatterSteps` |
| 普通透明覆盖或着色罩 | `material Name blend` | 只需要透明混合 |

## 一张透光表面

```wl
use kit from "std/stock"
material Sheet medium {
  surface(f){
    return Medium{normal:f.normal,ior:1.52,rough:0.09,
      thickness:0.012,absorption:vec3(7.0,1.8,3.5)}
  }
}
world {
  place kit.Panel with Sheet at translate(vec3(0.0))
  place kit.Block with kit.Brushed at transform(vec3(0.0,0.0,-1.2),NO_ROTATION,vec3(0.35))
}
on view(a){camera{eye:vec3(0.7,0.25,1.7),look:vec3(0.0)}}
```

`thickness` 沿几何法线测量。正值限制介质厚度，零表示追踪到屏幕中可见的实体。给透明窗指定厚度可以避免把远处建筑之间的空气也当作玻璃。只有一个入射界面，不会自动寻找封闭模型的背面或求出射折射。

## 从建模意图计算参数

1. 在空气中使用 `ior=1.333` 作为清水的起点。设为 1 可检查无折射时的对齐。调节粗糙度控制反射高光宽度。只改粗糙度不会改变水的浑浊程度。
2. 希望一米后直射光剩下 60%、90%、94%，先把每个通道的透过率换为消光系数。公式为 `loss = -ln(T) / distance`，约为 `vec3(0.511,0.105,0.062)`。再把 loss 拆成非负的 absorption 与 scattering。直达透过率为 `exp(-(absorption + scattering) * path)`。散射越强，返回视线的雾状光通常越明显。深水分支取光程趋向无穷、底色完全衰减的近似，不能用于无消光的真空。
3. `phase` 为单次散射的方向性，建议先设为零。亮面的方向由视线、光源和法线共同决定。系数可用 `std/optics` 在 CPU 上预估。
4. `caustics` 调节可见接收面的聚光强度，从 0 开始。`focus_normal` 可独立提供平滑法线。用太细的波纹计算光线汇聚会产生亮点闪烁。主视图根据光束面积变化估算强度。镜中受光面可单独求解穿过光滑封闭介质的[折射日光](FOCUS.zh-CN.md)，使用 `normal`，暂不使用 `focus_normal`。
5. `std/waves` 的长度参数 `period` 是主波波长，单位为米。风向用非零二维向量，时间用秒。建议从 0.02 到 0.08 的波陡开始。几何大波与法线细波使用相同时间和坐标系，跨网格边界用连续的世界坐标。任意朝向的表面可把两个正交切向作为平面基底，再将 `spectrum` 返回的斜率转回世界空间。

## 镜中雾箱的吸收与散射

用 `cinema {reflection:1.0,rayMaterials:true,rayMedia:true,reflectionLayers:2,rayMediumDepth:1,rayScatterSteps:8}` 观察镜中反射光路上的单个封闭实体。两层分别用于进入和离开。步数是 1 至 32 的整数字面量，控制每段介质内的单次入散射采样。镜中薄片始终只把散射计入消光，封闭实体省略步数时也只计算消光。主相机的透光模型与平面倒影不受此选项影响。

在[光束示例](../acceptance/07/mirror-scatter.wl)中，按空格将 `scattering` 全部转给 `absorption`，保持总消光不变。背景的直达透过率不变，雾中可见的光束消失。再按空格恢复，用上下方向键改变 `phase`，观察散射方向对亮度的影响。参见[材质写法和适用范围](RAY-INSTANCES.md#镜中单次体积散射)及[实测](SCATTER.zh-CN.md)。

## 同一组参数驱动轮廓和高光

```wl
use waves from "std/waves"
mesh Field {waves.tile(64,0.05)}
material Fluid medium {
  displace(v){return waves.swell(v.world.xz,v.time,vec2(0.8,0.6),2.75,0.05)}
  surface(f){
    var m=waves.interfaceXZ(f,vec2(0.8,0.6),2.75,0.05,0.08)
    m.absorption=vec3(0.51,0.11,0.06)
    m.scattering=vec3(0.02,0.05,0.07)
    m.caustics=0.4
    return m
  }
}
world{place Field with Fluid at transform(vec3(0.0),NO_ROTATION,vec3(5.0))}
on view(a){camera{eye:vec3(0.0,1.2,3.0),look:vec3(0.0)}}
```

`tile` 生成以原点为中心的单位网格。传入的位移界限为局部长度，保守值可用 `(1 + 0.57*0.74 + 0.32*0.48) * abs(steep) * period / (2π)` 除以最小绝对缩放。高频波交给像素着色，远处无法分辨的斜率转化为高光宽度。需要暂停时，同时给顶点和片元传同一个可控时钟。参见 [午潮](../examples/optics/main.wl)。

## 细波、高光与镜头距离

- 让 `waves.swell` 和 `waves.interfaceXZ` 共用风向、主波波长、波陡和时间。低频决定轮廓和交互高度。三个短波频带各自生成局部波群，改变法线和聚光方向。波峰穿过波群，厘米尺度的传播速度会受表面张力影响。风向向量的长度不代表风速，静水使用零波陡。
- 拼接多块水面时保留相同的世界坐标和时间原点。局部 UV 适合读取交互场，用它重置波相会重复铺设同一块波纹。近景只想增加反光细节时，无需增加平面顶点。
- `Fragment.worldDx` 和 `worldDy` 是屏幕两轴上每个像素跨过的世界空间向量。直接传入片元，或先复制片元再改时钟。引擎按波向过滤掠射角下的细纹。手工构造片元而没有上述向量时，使用 `pixelSpan` 近似。
- `Medium.rough` 控制界面本身的粗糙度。`interfaceXZ` 自动填写 `slope_variance`，自定义波场可传入未分辨斜率的单轴方差。`spectrum` 返回的前两项是已分辨斜率，第三项是该方差。不要再把相同的方差叠加到粗糙度上。普通透明片材保留默认值 0。
- 想调太阳倒影宽度时先核对 `sun.source_angle`（光源视直径）和风浪强度，再调材质。镜头移动时细波引起的高光会改变。只调曝光会同时影响建筑和天空。
- 有明确平面的离屏反射用 `reflection`。平面有效范围内，捕获中没有物体的部分显示环境，避免将水下对象误当作倒影。投影边缘向屏幕空间和环境过渡。平面倒影按粗糙度、投影和纹理尺寸过滤，仍受捕获分辨率限制。

## 成本和边界

有限介质默认在第 0 层。为需要顺序透光的表面声明 `material Outer medium layer 1`，由远到近指定递增的非负层号。每个可见层读取前一个阶段解析出的颜色与深度，同层共享一份背景。离屏层跳过。按需复用两组背景缓冲，成本随可见层数增加。互相穿插或交换前后次序的表面需要分开安排。

用 `reflection{height:0.0}` 指定水平基准面，处在该平面上的波面可采样另一视角可见的物体。波动通过法线扰动倒影。反射边缘和未命中区域仍需环境光。有限折射依赖画面里已有的背景，遇到缺失深度、前景遮挡或视口边缘会收缩偏移，掠射角可能拉伸。此路径没有实现任意曲面的递归光线追踪、水下全反射或多次散射。

固定相机下，若只有受限区域内的深水表面变化，渲染器可以保留其余区域的解析结果。场源、视图、几何、阴影等条件变动时重新计算。近岸有可见底面时仍应使用有限介质。需要波的传播、浮沫、尾流或粒子撞击时参考[模拟场与粒子](FLOW.md)。

检查时固定相机和光照，依次切换静水、风浪、浑水，再旋转至低视角。观察浅阶、深处、跨水面物体和前景是否各自正确。使用 `node wl.mjs catalog medium --json` 与 `node wl.mjs catalog waves --json` 查看可用字段、默认值及函数签名。
