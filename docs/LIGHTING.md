# 聚光与景深

```wl
on view(_a){
  camera{eye:vec3(0.0,2.0,7.0),look:vec3(0.0,1.0,0.0),fov:42deg}
  light{at:vec3(0.0,4.0,1.0),axis:vec3(0.0,-3.0,-1.0),cone:24deg,
        radius:8.0,size:0.18,color:vec3(8.0,6.0,4.0)}
  grade{focus:7.07,blur:4.0,bloom:0.04,exposure:1.0}
}
```

- `axis` 为从光源指向目标的非零方向，默认竖直向下。正的 `cone` 是外半角，最大 90 度。默认为零，沿用全向点光。使用余弦区间外侧四分之一做平滑衰减，作用于实体、透明介质、粒子和反弹光采样。光照半径与有限发光面大小仍由 `radius`、`size` 决定。发光面近似只扩大高光，不计算矩形光源积分，局部灯不单独投影阴影。
- `focus` 是相机前向深度，单位与场景一致。`blur` 是 720 像素高画面的远景散焦半径，默认 0，范围 0 到 12。任一为零时关闭。原理为在 HDR 图像上按 10 个圆盘点采样，半径随相对离焦程度与画面高度变化。前景边界按深度拒绝邻域采样。屏幕叠字最后合成，保持清晰。遮挡后不可见的信息无法恢复，透明重叠和极细边缘会出现误差。
- 未声明或恒为零的聚光和散焦不会引入相应的 GPU 采样路径。局部灯的原有八个通道及光源分箱保持原布局，锥体方向按需追加上传。测试命令为 `node --test tests/lighting.browser.test.mjs tests/spotlight.browser.test.mjs tests/materials.browser.test.mjs tests/medium.browser.test.mjs`。条纹靶复测会独立偏转锥体、恢复全向灯、改变焦面并核对像素对比度。
