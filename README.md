# Video Player

STM32H743 视频播放器工程，包含启动菜单、视频播放、LVGL 界面、语音转文字、麦克风测试和七宫对话。ESP32-S3 负责语音数据的局域网传输，电脑端运行语音服务。

## 电脑版晚安动作

在日常装晚安预览中，等她闭眼后点「唤醒」。电脑版沿用 V22 的播放逻辑与原始人物帧，只在晚安、呼吸和唤醒过程中按显示时刻取用中间帧。其他动作保留原有时序。

在 `七宫陪伴桌面版` 下运行 `node tests/build-night.cjs <临时工作目录>` 可用本地 motion 原始图集重建 13 张补帧图集。构建需要 Node 22、`@napi-rs/canvas`、Python、NumPy 和 OpenCV。源码仓库不含人物图集和视频。运行 `node tests/daily-frames.mjs` 使用 GCC 编译 V22 的动作函数，对照本机原始 `INDEX.BIN` 检查顺序和时序。

启动七宫陪伴桌面版后，可以[查看日常装晚安动作](http://127.0.0.1:8779/?preview=goodnight&v=4#outfit=normal)或[进入对话](http://127.0.0.1:8779/#outfit=normal)。说「晚安」「我要睡觉了」或点击「晚安」，场景切到夜间卧室，保留当前服装。日常装使用原有图集，依次挥手、收手、低头闭眼。再次发起对话后恢复先前选择的背景。

本次只更新电脑网页。启动本机服务后在 `七宫陪伴桌面版` 下运行 `node tests/goodnight.cjs 8779` 检查场景切换、打断和唤醒。加 `--voice` 可同时验证本地日语播报。测试使用 Chrome 和 playwright-core，不打开麦克风。

## V22 静音误触发修复

程序 5 的板端人声检测连续跟踪整体底噪，并识别持续的窄带干扰。起录时抑制宽带突发噪声，录音时使用较宽松的门限和最近八帧的命中数判断尾音。保留约 1.6 秒预录、连续 100 帧静音后结束和 20 秒上限。只改变起止判断，原始 PCM、电脑端识别和 V21 人物合成保持不变。

使用本地单声道 16 kHz、16 位 PCM WAV 验证，测试不启动麦克风或语音服务。运行 `python Video/tools/chat5/test_vad_replay.py --noise 环境噪声.wav --speech 短句.wav 轻声.wav`，噪声样本应至少 5 秒且首尾没有人声。录音只在本机测试，不随源码发布。

更新时保留已有的背景和人物资源。安装器先核对卡上的 V21 原包，将它保留为 `BOOT/VOICE21.VAP`。如果写卡中断，重试时只允许复用空的 V22 临时文件，非空文件必须和当前固件逐字节一致。

## V21 换背景后去除人物紫色阴影

仅更新程序 5 的人物合成。保留 V20 背景和 411 帧原动作。启动时读取 `QIGONG/EDGE21.PAK`，在内存中恢复透明区域，按当前背景混合半透明边缘。原有 `INDEX.BIN`、`MOTION.PAK` 和 `BG20.PAK` 无需重做。边缘包缺失或 CRC 校验失败时沿用 V20 显示方式。

- STM32 应用 CRC32 为 `30D886BD`，边缘包为 `7AE624D0`。安装时更新卡上 `BOOT/VOICE.VAP` 和 `QIGONG/EDGE21.PAK`。保留 `BOOT/VOICE20.VAP` 供回退。
- 在 `Video/tools/chat5` 中使用 `csc /r:System.Drawing.dll /r:System.Web.Extensions.dll /main:PackEdges /out:PackEdges.exe PackMotion.cs PackEdges.cs` 编译，再运行 `PackEdges.exe <原始motion目录> <INDEX.BIN> <MOTION.PAK> <BG20.PAK> <输出EDGE21.PAK>`。
- 在仓库根目录执行 `python Video/tools/chat5/test_scenes.py <QIGONG目录> <BG20.PAK> <EDGE21.PAK>` 检查合成、切换、特效擦除和界面边界。省略最后一个参数可检查旧包兼容性。

## V20 语音切换背景

程序 5 保留竖屏人物、原有 411 帧动作、字幕、采音和播报流程。进入程序时显示白天背景。可以说「把背景换成星空」「换成下雪的背景」「上一个背景」「换个背景」「恢复原版背景」。指定的背景保持到下一次切换或退出程序 5。「恢复自动背景」后在对话时按泰安天气和北京时间重新选景。

固件与电脑服务配套使用。新版本的电脑服务仍兼容 V19。板端将当前场景随原对话请求上报，电脑使用现有转写消息的标志位回复场景指令。ESP32-S3 沿用现有桥接固件。

- 板端使用 `BOOT/VOICE.VAP` 和 `QIGONG/BG20.PAK`，原有 `QIGONG/INDEX.BIN`、`QIGONG/MOTION.PAK` 不变。缺少背景包时可显示原版紫色背景。
- 使用 [PackScenes.cs](Video/tools/chat5/PackScenes.cs) 将已有的八格背景图和 QGP1 索引打包。使用自有素材重新生成资源时，将打包器输出的 CRC32 同步到 `Video/Src/port_chat_media.c` 并重新编译。资源及固件二进制文件只保存在本机。
- 语音命令检查可运行 `python Video/tools/tests/test_scene_commands.py`。背景合成检查可运行 `python Video/tools/chat5/test_scenes.py <QIGONG目录> <BG20.PAK路径>`，需 GCC、NumPy 和本地动画资源。

## 日期与星期查询

`v19-calendar` 在程序 5 的电脑语音服务中加入北京时间日历。可以问「今天几月几号」「今天星期几」「今天几号、星期几、现在几点了」。日期、星期和时间来自同一次本地时钟读取，断网可用。中文和日语共用计算结果。沿用 V19 固件和原有启动入口。

## 首个归档版本

`v19-weather` 对应程序 5 竖屏 V19 和 2026 年 12 月 14 日的电脑语音服务。STM32 应用 CRC32 为 `3110D582`。电脑端支持查询北京时间、山东泰安市区当前天气和气温，以及明天、后天的天气和最高最低气温。天气数据来自 [Open-Meteo](https://open-meteo.com/en/docs)。

## 代码目录

| 目录 | 内容 |
| --- | --- |
| [Video](Video) | STM32CubeMX 工程、驱动、应用和中间件 |
| [Video/MDK-ARM](Video/MDK-ARM) | Keil 工程和链接脚本，语音应用使用 Voice_BootApp.uvprojx |
| [Video/tools/voice](Video/tools/voice) | 程序 3 和 5 共用的电脑服务，使用 TCP 8767 |
| [Video/tools/voice/esp32s3](Video/tools/voice/esp32s3) | ESP-IDF 桥接工程 |
| [Video/tools/chat5](Video/tools/chat5) | 板端动画资源打包和校验工具 |
| [语音测试程序](语音测试程序) | 麦克风测试上位机、降噪及识别模块 |
| [七宫实时动作桌面版](七宫实时动作桌面版) | 程序 5 使用的本地语音组件和原桌面端代码 |
| [七宫陪伴桌面版](七宫陪伴桌面版) | 独立的陪伴桌面端代码 |
| [tests](tests) | 时间、天气和对话分流回归测试 |

## 本地使用

在仓库根目录执行 `python tests/test_weather.py` 可离线检查时间与天气逻辑。模型、音色和动画资源需要单独准备，原启动脚本使用本机工程路径。迁移时请按实际目录配置路径，包括语音服务的 `--voice-root`、`--denoise-dir` 和环境变量 `CHAT5_DESKTOP`。

ESP32 的 Wi-Fi 参数及配对信息由本地配置提供。仓库不包含密钥、录音、私有资源、模型文件、已编译固件或整片读回备份。第三方库的许可文件保留在对应目录中。
