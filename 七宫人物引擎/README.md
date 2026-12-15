# 七宫动作工坊 0.1.0

电脑端独立的日常装人物制作与检查工具。打开生成的 `七宫动作工坊.html` 即可离线播放，成品不依赖 Node、Krita 或 Blender。组合演示 12 秒，另有九个可单独切换的动作。空格暂停，Esc 让七宫收手倾听。打开“显示骨骼”，用 0.25 倍速观察颈部和手臂。

## 资源与构建

本机资源库默认位于 `D:\QigongStudio`。仓库只提供本工具源码，原始图集、绘画工程及预览保存在本机。生成前请用独立的资源目录，避免重新编译时改动已编辑的图层。

开发环境使用 Node.js 22.23，依赖版本见 package.json。在本目录运行 PowerShell 命令。已有可用依赖时可跳过 npm install。

```powershell
npm install
$env:QG_STUDIO = 'D:\QigongStudio-Example'
node snapshot.cjs 'D:\desktop\视频播放器\七宫陪伴桌面版'
node prepare.cjs
node build.cjs
node check.cjs
node browser-test.cjs
```

- 首次归档从本机已有的 motion 和 art 文件夹复制素材，第二个可选参数为原帧索引 INDEX.BIN 的路径。已存在 `Originals\Program5-v1` 时跳过 snapshot。归档脚本拒绝覆盖旧版。
- prepare 校验归档中的 SHA-256 清单和四张图集共用的待机姿势，再生成 `Models\Daily-v1`。修改动作时只需重跑 build 和测试。build 会核对图层校验值，把模型、动作和背景打包进单个 HTML。
- check 检查关节连接、活动范围、遮挡接缝、边缘裁切及动作打断，写入 `Reports\0.1.0\motion-check.json`。浏览器测试可用 CHROME_PATH 指定 Chrome 可执行文件。
- render 需要支持 libx264 的 FFmpeg，可用环境变量 FFMPEG 指定路径。运行 `node render.cjs` 生成 720 × 1080 静音视频和六姿势对照图。

## 继续制作

`daily-rig.json` 定义人物关节、角度范围与分层轮廓。坐标空间为 480 × 720，原画图层输出比例为 1.5。`motions.json` 存储曲线和组合动作。每条 key 的首项是从片段开始计算的秒数，后续值与 tracks 一一对应。lean 和 bow 为像素位移，其他通道为角度。一个动作内，同一时段同一关节只接受一条曲线。

`engine.js` 从躯干求出颈部位置，头部、眨眼和口型共用头部变换。角色右臂依次通过肩、肘、腕连接。换动作时保留当前位姿与估算速度，再平滑过渡。`scene.js` 在浏览器和视频导出中共用同一绘制顺序。

```powershell
node openraster.cjs
node performance.cjs
& 'D:\tool\Blender-4.5.18\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python .\blender_scene.py -- $env:QG_STUDIO
```

用 Krita 打开 `Art\Daily-v1` 下的 ORA，可另存为 KRA。Blender 工程在 `Animation\Daily-v1` 下，预置 360 帧和 6 个控制对象，资源已内嵌。ORA 和 Blend 生成器保护已有工程。编辑器中的改动目前需手动同步到工坊，网页不会读取编辑中的原稿。

首版独立控制角色右臂，扶领侧手臂仍随外套移动，头发随头部移动。口型为静音演示，尚未连接语音服务或开发板。
