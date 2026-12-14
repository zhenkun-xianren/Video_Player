# Video Player

STM32H743 视频播放器工程，包含启动菜单、视频播放、LVGL 界面、语音转文字、麦克风测试和七宫对话。ESP32-S3 负责语音数据的局域网传输，电脑端运行语音服务。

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
