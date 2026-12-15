# 七宫动作工坊 0.2.1

电脑端离线动画，使用程序 5 的日常装原图。共有 22 个角色图层、21 个连续通道、12 个可选动作和 16 秒组合演示。脸和鞋子保留刚性区域，腰、腿、披肩、裙摆、围巾和双马尾用加权骨骼控制。网页优先使用 WebGL2，也能使用 CPU 离线绘制。

## 直接查看

在已有资源库的电脑上打开 `D:\QigongStudio\七宫动作工坊.html`，或双击项目目录的启动七宫动作工坊.cmd。成品只需浏览器，无需启动服务。按空格暂停，按 Esc 收手倾听，可拖动进度和切换背景。

选择双手摊开，约 1.2 秒时暂停，在自然、张开、收拢、抬指间切换。切回跟随后会恢复当前动作的手型。打开显示骨骼可以观察两条肩肘腕关节链。手型覆盖有独立的时间进度，打断时平滑退出。

## 版本

人物系统的源码分支为 `feature/character-system`。对应标签为 `character-v0.1.0`、`character-v0.2.0` 和 `character-v0.2.1`。V0.1 的程序、素材和两个编辑工程仍在本机各自的版本目录。Git 只存放工坊源码、配置、测试、文档和启动脚本。本机原始画稿与导出文件独立存放。

## 从原始图集构建

开发环境为 Node.js 22.23，依赖见 package.json。下列 PowerShell 命令在本目录中运行，示例使用单独的资源目录以保留已编辑的内容。

```powershell
npm install
$env:QG_STUDIO = 'D:\QigongStudio-Example'
node snapshot.cjs 'D:\desktop\视频播放器\七宫陪伴桌面版'
node prepare.cjs
node build.cjs
node check.cjs
node body-check.cjs
node browser-test.cjs
node render.cjs
```

- 首次归档从已有工程的 motion 和 art 文件夹导入素材。原帧索引 INDEX.BIN 的路径是可选的第二个参数。资源库已有 Originals/Program5-v1 时可跳过 snapshot，它不会覆盖已有归档。
- prepare 校验归档的 SHA-256 清单、四张图集的共同待机帧，再生成 Models/Daily-v2.1。手和身体来自第 90 帧，左手移开后的领结与披肩取自第 123 帧。保留原版头发、脸部、口型和腿部。手型在现有部件上连续变化，不切换整个人物。
- 修改 motions.json 后重跑 build 和测试即可。build 把图层、动作和播放代码打包到 Previews/0.2.1 下的 HTML，并更新资源根目录入口。如果仅需分版预览，可先设置环境变量 QG_STAGE 为 1。
- check 检查关键帧、角度范围、左右臂与指根的连接、动作打断时的连续性和快速连续切换。另有透明边界、独立色块、袖口和腿部接缝检查。结果写入 Reports/0.2.1/motion-check.json。若 V0.1 模型位于同一资源库，还会比对六个图层的校验值。
- browser-test 可用 CHROME_PATH 指定 Chrome。render 使用支持 libx264 的 FFmpeg，环境变量 FFMPEG 可指定可执行文件。输出 720 × 1080 的 30 fps 静音 MP4 和六姿势对照。

## 重心与动作时序

根据人物自身方位安排动作。独立的重心曲线控制横移 weight、屈膝下沉 drop、骨盆侧倾 roll 和两侧肩膀的透视变化 turn。示意、指向、抬手、挥手和摊手各有准备、发力和收势。非主导手臂有自己的配合动作。delays 在片段内部错开上臂、肘、手腕、手指的转向时间，两端保持原始关键帧。

skin.js 把三张连续图层绑定到 1,520 个顶点，并把权重传给 Blender。engine.js 用固定时间步长计算 hair、scarf、hem 三条阻尼跟随曲线，让暂停、拖动、慢放与离线渲染可以复现相同姿势。开合嘴使用 speechPattern 中的时间点。当前仍为静音演示。

body-check 检查脚底固定、面部相对于头部的位置、动作幅度及嘴型频率，结果在 Reports/0.2.1/body-check.json。browser-test 在同一时间点对比默认渲染器与 CPU 输出。

参考了 Live2D 官方 [Mao](https://github.com/Live2D/CubismWebSamples/blob/develop/Samples/Resources/Mao/motions/mtn_02.motion3.json)、[Hiyori](https://github.com/Live2D/CubismWebSamples/blob/develop/Samples/Resources/Hiyori/motions/Hiyori_m03.motion3.json)、[Haru](https://github.com/Live2D/CubismWebSamples/blob/develop/Samples/Resources/Haru/motions/haru_g_m26.motion3.json) 样例中不同部位的关键时刻，以及 [CGWORLD 的抬手分解](https://cgworld.jp/feature/207-t2-animator1-2.html) 和 [AnimSchool 关于动作衔接的讲解](https://blog.animschool.edu/2024/04/19/follow-through-and-overlap-animation-tips/)。本工程的动作曲线按七宫的原图关节单独制作，不包含这些参考角色的资产。

## 继续制作

daily-rig.json 中的关节和图层沿用角色自身的左右方向。坐标为 480 × 720 逻辑像素，角度用度，时间用秒。layersOrder 给出由后至前的可见层、父级变换与名称。digits 指定每组指根、父手掌、控制通道、旋转和弯曲缩短比例。右手五指分别绑定，协调张合。左食指独立控制，其他可见手指成组。

motions.json 中每条曲线的首列为时间，其余列对应 tracks。lean 和 bow 控制躯干，tilt 控制头部。upper、fore、palm 控制右臂，左臂使用同名加 L。clavR 和 clavL 控制肩带。fanR、fanL、indexL 控制手指。最后三个通道也可以通过 handPoses 的数值覆盖。每个片段从基准姿势出发并收回，同一时段每个关节只使用一条动作曲线。

engine.js 用躯干变换确定领口和肩膀位置。每侧独立求解肩、肘、腕和指根。切换动作时保留当下姿势和估算速度，并限制关节范围。scene.js 供浏览器和视频导出共用。

```powershell
node openraster.cjs
node performance.cjs
& 'D:\tool\Blender-4.5.18\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python .\blender_scene.py -- $env:QG_STUDIO
```

用 Krita 打开 Art/Daily-v2.1 下的 ORA，可另存为 KRA。Blender 工程在 Animation/Daily-v2.1，含 480 帧、18 个控制对象、一套蒙皮骨架和内嵌图层。两种工程导出器均拒绝覆盖已有文件。网页目前读取编译后的图层和动作数据，编辑器中的修改需要手动同步。

本版仅供电脑端动作验证。没有连接实际播报、识别服务和开发板。左手受扶领原图透视限制，尚不能进行逐指抓握。脚底固定，双腿配合承重。保留原始站姿，尚未制作跨步或转身。
