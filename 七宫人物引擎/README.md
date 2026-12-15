# 七宫动作工坊 0.2.2

电脑端离线动画，日常装以程序 5 的原图为基准。挥手侧换为有厚度的三维手掌和五指，配合 16 张角色图层、29 个连续通道、12 个可选动作和 16 秒组合演示。脸和鞋子保留刚性区域，腰、腿、披肩、裙摆、围巾和双马尾用加权骨骼控制。网页优先使用 WebGL2，也能使用 CPU 离线绘制。

## 直接查看

在已有资源库的电脑上打开 `D:\QigongStudio\七宫动作工坊.html`，或双击项目目录的启动七宫动作工坊.cmd。成品只需浏览器，无需启动服务。按空格暂停，按 Esc 收手倾听，可拖动进度和切换背景。

选择挥手或挥手问候，在画面右上角点手部特写。手型选择跟随后，可在 1.1 秒到 1.7 秒观察掌心转向和各指弯曲。特写和全身共用播放进度，打开显示骨骼可检查每一节手指。

选择双手摊开，约 1.2 秒时暂停，在自然、张开、收拢、抬指间切换。切回跟随后会恢复当前动作的手型。打开显示骨骼可以观察两条肩肘腕关节链。手型覆盖有独立的时间进度，打断时平滑退出。

## 版本

人物系统的源码分支为 `feature/character-system`。对应标签为 `character-v0.1.0`、`character-v0.2.0`、`character-v0.2.1` 和 `character-v0.2.2`。V0.1 的程序、素材和两个编辑工程仍在本机各自的版本目录。Git 只存放工坊源码、配置、测试、文档和启动脚本。本机原始画稿与导出文件独立存放。

## 从原始图集构建

开发环境为 Node.js 22.23，依赖见 package.json。下列 PowerShell 命令在本目录中运行，示例使用单独的资源目录以保留已编辑的内容。

```powershell
npm install
$env:QG_STUDIO = 'D:\QigongStudio-Example'
node snapshot.cjs 'D:\desktop\视频播放器\七宫陪伴桌面版'
node prepare.cjs
node build.cjs
node hand-check.cjs
node check.cjs
node body-check.cjs
node browser-test.cjs
node render.cjs
```

- 首次归档从已有工程的 motion 和 art 文件夹导入素材。原帧索引 INDEX.BIN 的路径是可选的第二个参数。资源库已有 Originals/Program5-v1 时可跳过 snapshot，它不会覆盖已有归档。
- prepare 校验归档的 SHA-256 清单、四张图集的共同待机帧，再生成 Models/Daily-v2.2。左手和身体来自第 90 帧，左手移开后的领结与披肩取自第 123 帧。保留原版头发、脸部、口型和腿部。手型在现有部件上连续变化，不切换整个人物。
- 修改 motions.json 后重跑 build 和测试即可。build 把图层、动作和播放代码打包到 Previews/0.2.2 下的 HTML，并更新资源根目录入口。如果仅需分版预览，可先设置环境变量 QG_STAGE 为 1。
- check 检查关键帧、角度范围、左右臂与指根的连接、动作打断时的连续性和快速连续切换。另有透明边界、独立色块、袖口和腿部接缝检查。结果写入 Reports/0.2.2/motion-check.json。若 V0.1 模型位于同一资源库，还会比对六个图层的校验值。
- browser-test 可用 CHROME_PATH 指定 Chrome。render 使用支持 libx264 的 FFmpeg，环境变量 FFMPEG 可指定可执行文件。输出 720 × 1080 的 30 fps 静音 MP4 和六姿势对照。

## 立体右手

hand.js 用掌弓和指节的三维坐标生成 1,248 个顶点与 2,304 个三角形。掌面有厚度，手腕轴与小臂末端相连，五指各有三段。每帧使用深度缓冲决定指尖、拇指和掌心的遮挡关系。右手没有待机贴图依赖。Krita 里的右手是专供原画对位的静态参考。

daily-rig.json 的 rightHand 定义掌心横截面、根关节、指节长度、初始指向及弯曲范围。动作文件中，palmTurn 控制掌心侧转，palmPitch 控制掌面俯仰，cup 控制弓度，五条 Bend 通道控制各指弯曲。greetingHand、liftHand、offerHand 与 looseHand 分别服务于打招呼、抬手、摊手和放松。手指相对腕部的时间差由 delays 控制。

hand-check 检查五指的空间位移、指节长度、腕部连接、画面边缘和打断瞬间的指尖位置。结果在 Reports/0.2.2/hand-check.json。要复现对照视频，可在本目录执行 `node compare.cjs <V0.2.1引擎源码目录>`，两版模型均需位于同一个资源库。成片先以正常速度播放，再以半速播放。

## 重心与动作时序

根据人物自身方位安排动作。独立的重心曲线控制横移 weight、屈膝下沉 drop、骨盆侧倾 roll 和两侧肩膀的透视变化 turn。示意、指向、抬手、挥手和摊手各有准备、发力和收势。非主导手臂有自己的配合动作。delays 在片段内部错开上臂、肘、手腕、手指的转向时间，两端保持原始关键帧。

skin.js 把三张连续图层绑定到 1,520 个顶点，并把权重传给 Blender。engine.js 用固定时间步长计算 hair、scarf、hem 三条阻尼跟随曲线，让暂停、拖动、慢放与离线渲染可以复现相同姿势。开合嘴使用 speechPattern 中的时间点。当前仍为静音演示。

body-check 检查脚底固定、面部相对于头部的位置、动作幅度及嘴型频率，结果在 Reports/0.2.2/body-check.json。browser-test 在同一时间点对比默认渲染器与 CPU 输出。

参考了 Live2D 官方 [Mao](https://github.com/Live2D/CubismWebSamples/blob/develop/Samples/Resources/Mao/motions/mtn_02.motion3.json)、[Hiyori](https://github.com/Live2D/CubismWebSamples/blob/develop/Samples/Resources/Hiyori/motions/Hiyori_m03.motion3.json)、[Haru](https://github.com/Live2D/CubismWebSamples/blob/develop/Samples/Resources/Haru/motions/haru_g_m26.motion3.json) 样例中不同部位的关键时刻，以及 [CGWORLD 的抬手分解](https://cgworld.jp/feature/207-t2-animator1-2.html) 和 [AnimSchool 关于动作衔接的讲解](https://blog.animschool.edu/2024/04/19/follow-through-and-overlap-animation-tips/)。本工程的动作曲线按七宫的原图关节单独制作，不包含这些参考角色的资产。

## 继续制作

daily-rig.json 中的关节和图层沿用角色自身的左右方向。坐标为 480 × 720 逻辑像素，角度用度，时间用秒。layersOrder 给出由后至前的可见层、父级变换与名称。digits 保留左手的指根、父级、控制通道和旋转比例。左食指独立控制，其他可见手指成组。

motions.json 中每条曲线的首列为时间，其余列对应 tracks。lean 和 bow 控制躯干，tilt 控制头部。upper、fore、palm 控制右臂，左臂使用同名加 L。clavR 和 clavL 控制肩带。fanR、fanL、indexL 控制手指。手型覆盖的通道顺序由 handChannels 定义。每个片段从基准姿势出发并收回，同一时段每个关节只使用一条动作曲线。

engine.js 用躯干变换确定领口和肩膀位置。每侧独立求解肩、肘、腕和指根。切换动作时保留当下姿势和估算速度，并限制关节范围。scene.js 供浏览器和视频导出共用。

```powershell
node openraster.cjs
node performance.cjs
& 'D:\tool\Blender-4.5.18\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python .\blender_scene.py -- $env:QG_STUDIO
```

用 Krita 打开 Art/Daily-v2.2 下的 ORA，可另存为 KRA。Blender 工程在 Animation/Daily-v2.2，含 480 帧、蒙皮骨架和内嵌图层。右手使用同一套三维网格，动画按绝对形态键保存。performance.cjs 导出 performance.json 和 hand-poses.bin，生成 Blender 工程后无需读取外部缓存。Blender 中使用简化材质，掌纹与网页的实时描线略有不同。两种工程导出器均拒绝覆盖已有文件。网页目前读取编译后的图层和动作数据，编辑器中的修改需要手动同步。

本版仅供电脑端动作验证。没有连接实际播报、识别服务和开发板。左手受扶领原图透视限制，尚不能进行逐指抓握。脚底固定，双腿配合承重。保留原始站姿，尚未制作跨步或转身。
