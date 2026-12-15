# 七宫动作工坊 V0.3.0

电脑端离线动画预览。两只手共用同一套掌骨和指节参数，动作曲线可以独立编辑。保留程序 5 的日常装原画、发型、口型、固定落脚点和四个预览背景。这个版本只更新人物引擎与工坊。

## 观看和操作

打开 `D:\QigongStudio\七宫动作工坊.html` 或双击视频播放器目录的「启动七宫动作工坊.cmd」。网页内嵌图层，无需网络。用空格暂停或播放，用 Esc 打断并倾听。拖动进度条会暂停在指定姿势。

| 组合演示时间 | 观察位置 |
|---|---|
| 1.60 秒 | 双手摊开，比较两边手和前臂的长度 |
| 4.80–6.20 秒 | 画面左侧挥手，观察手腕轨迹和指尖换向 |
| 8.60 秒 | 画面右侧抬指，观察其余四指收拢 |
| 12 秒 | 双手确认，随后收回到扶领姿势 |

点「手部特写」放大，在画面下方切换观察侧。显示骨骼时可以查看两只手各自的指节。手型面板可同时覆盖双手。选择「跟随」回到动作曲线。放松、半握、张开、侧掌、掌心向上、掌心向下、抬指、轻握拳、抓握和手背均在同一几何网格上插值。手型朝向以腕关节为参照，随手臂一起转动。

## 文件和版本

- 源码位于 GitHub 的 `feature/character-system` 分支，标签 `character-v0.3.0`。Git 只收录源代码、动作参数和构建说明。原始画稿、工程和视频保留在本机资源库。
- `Models/Daily-v3` 保存身体图层、原画取样纹理和骨架，`Motions/v3` 保存曲线。旧版入口在 `Previews/0.2.3`。
- `Previews/0.3.0` 包含网页、16 秒全身静音视频和特写。对照视频左侧为 V0.2.3，右侧为 V0.3.0。L 和 R 均以人物自身为准。

## 构建和检查

使用 Node.js 22.23 和 package.json 中的依赖。以下命令在本目录中运行。示例使用单独资源目录以保留已有编辑文件。

```powershell
npm install
$env:QG_STUDIO = 'D:\QigongStudio-Example'
node snapshot.cjs 'D:\desktop\视频播放器\七宫陪伴桌面版'
node prepare.cjs
node build.cjs
npm test
node render.cjs
```

- 资源库已有 `Originals/Program5-v1` 时跳过 snapshot。prepare 验证原画归档校验和以及四张图集的共同待机帧，从第 90 和 123 帧提取服装和身体。手掌和手背分别从同一张 `art/original.png` 的两处取样。
- build 生成独立 HTML。设置环境变量 `QG_STAGE=1` 可仅生成版本预览。仅修改动作曲线时可以跳过 prepare。
- browser-test 用 CHROME_PATH 指定 Chrome，检查动作切换、暂停、打断、特写、十种手型、视口和网络请求。绘制优先使用 WebGL2，网址末尾加 `?cpu` 强制软件绘制。
- render 使用 FFMPEG 环境变量指定的 FFmpeg 输出 720 × 1080、30 fps 静音视频。可用 `node compare.cjs <V0.2.3源码目录>` 在保留旧版模型的资源库中生成同期对照。
- hand-check 检查两侧纹理边界、腕点、指节长度、手型对称性、打断和挥手位移。check 检查角度、连接、剪裁、可见轮廓及连续切换。body-check 检查口型节奏、面部与鞋子。报告位于 `Reports/0.3.0`。画面投影长度只用于回归检查。

## 动作维护

`daily-rig.json` 的关节采用 480 × 720 坐标系，角度用度，时间用秒。arms.length 定义共同的前臂长度。engine.js 用前臂朝向计算投影，skin.js 将衣袖从肘部过渡到袖口。腕部独立定位，手指不继承衣袖的伸长。

`hand` 定义掌弓截面、五个指根和每指三段长度。hand.js 沿指节生成截面，掌心和手背有各自的纹理坐标。每手 804 个顶点和 1232 个三角形，局部深度缓冲处理遮挡。两手沿用同一套手指笔触，侧面由截面构成。极近距离能看出原画取样的分辨率限制，握拳、抓握没有物体碰撞求解。

`motions.json` 中每条曲线的第一列是时间，其余列对应 tracks。neutral 为非零待机值，未列出的通道默认为零。每条片段都从待机值开始和结束。upper、fore、palm 控制角色右臂，左臂使用同名加 L。手型通道在 handChannels 中定义。动作切换保留位置和切换前的速度，手型覆盖使用独立计时。

## 编辑工程

```powershell
node openraster.cjs
node performance.cjs
& 'D:\tool\Blender-4.5.18\blender.exe' --background --factory-startup --disable-autoexec --python-exit-code 1 --python .\blender_scene.py -- $env:QG_STUDIO
```

Krita 可打开 Art/Daily-v3 下的 ORA，两个待机手部参考层可独立查看。Blender 工程在 Animation/Daily-v3，含 480 帧、两只手的绝对形态键和内嵌纹理。performance.cjs 导出的中间数据为 performance.json、hand-R.bin 和 hand-L.bin。Blender 预览和网页的采样、轮廓明暗会略有差别。两个工程导出器会保留已有文件。编辑源稿的改动需要手动同步再构建网页。
