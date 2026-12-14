# 语音转文字

Windows 启动器与 STM32 使用相同的 800 × 480 LVGL 录音页面。点「语音转文字」进入，按住「按住说话」采集，松手停止。STM32 录音时保存完整原声，并通过 ESP32-S3 间歇发送压缩草稿。松手后从第一个样本上传原声，电脑复核后显示最终文字。Windows 预览继续实时显示草稿。单次最长 20 秒，少于 0.25 秒的录音按未识别到语音处理。左上角按钮返回启动器。

## Windows 预览

双击交付目录中的「启动语音预览.cmd」，或者在 PowerShell 中运行以下命令。预览使用 Windows 的默认录音设备，优先使用 WASAPI。当前电脑已装好的 Python 环境和模型位于 `D:/desktop/Qwen 3B Q4/voice-local`。

```powershell
& 'D:/desktop/internship_program/Video/Video/tools/voice/start-preview.ps1' -PreviewExe 'D:/desktop/视频播放器/outputs/语音转文字_20261208/VideoBootPreview.exe'
```

实时草稿复用旧工程的 Zipformer CTC。音频先经过带通、限幅和平滑增益处理，最终文本复用旧工程的 Silero VAD 语音片段切分和 SenseVoice 普通话识别。SenseVoice 启用文字规范化和标点。服务在本机运行，默认只监听回环端口 TCP 8767。 [SenseVoice 模型说明](https://k2-fsa.github.io/sherpa/onnx/sense-voice/pretrained.html)

## STM32 与 ESP32-S3

1. 在 SD 卡的 `BOOT` 目录中放入 `VOICE.VAP`。更新 STM32 的 `Bootloader.hex` 后，启动器会显示「语音转文字」。选中时从 SD 校验并装载到片内应用区。该应用使用 SD 直装，以适配现有的 NOR 分区容量。
2. Windows 接到与 ESP32-S3 相同的局域网后，用下方命令启动识别服务，同时监听回环地址和指定的 Windows WLAN IPv4。若预览已经运行，请先结束已启动的识别服务进程，再用该命令起服务。预览程序可继续连接回环端口。
3. 用 ESP-IDF 6.1 打开 `tools/voice/esp32s3`，在 `idf.py menuconfig` 的 `Video player voice bridge` 菜单填 Wi-Fi 名称、密码、电脑 IPv4 与端口。执行 `idf.py build`，具备相应板卡与烧录权限后按工程的 ESP32-S3 烧录流程使用。本机使用的 ESP32 镜像含私有 Wi-Fi 配置，请在本机保管。

```powershell
$env:PYTHONUTF8 = '1'
$wifiIp = (Get-NetIPConfiguration -InterfaceAlias 'WLAN').IPv4Address.IPAddress
& 'D:/desktop/Qwen 3B Q4/voice-local/.venv/Scripts/python.exe' 'D:/desktop/internship_program/Video/Video/tools/voice/voice_service.py' --lan-ip $wifiIp --record-dir 'D:/desktop/视频播放器/语音存储文件/原声'
```

STM32 的 TIM6 在一次按住期间持续触发 ADC1，以 16 kHz、16 位单声道采集。DMA 在两个各 320 样本的 SRAM 缓冲之间交替，已采完的一块按顺序追加到 SDRAM。松手后停止触发，并把最后一块中的有效样本也写入。一次录音的完整 PCM 在 SDRAM 中保留到下次开始录音。 [STM32H743 DMA 双缓冲参考手册](https://www.st.com/resource/en/reference_manual/rm0433-stm32h742-stm32h743753-and-stm32h750-value-line-advanced-armbased-32bit-mcus-stmicroelectronics.pdf#page=644)

程序 3 V16 在按住时通过 QSPI 读取已提交的 320 样本副本，原声上传游标保持在起点。ESP32-S3 在草稿期将最大发射功率设为 2 dBm 并回读。只对副本做整数 IMA ADPCM 编码，电脑解码后做带通、陷波、噪声估计和实时转写。预览每 960 ms 汇集一批，末尾不足一批的样本仍在正式原声里。

松手或达到 20 秒后先收齐 DMA 尾块，结束草稿连接，恢复原无线功率，再单独发起原声会话。收到电脑就绪确认后，STM32 从 SDRAM 依次读取原声，每帧最多 480 个样本，尾帧按实际长度发送。上传结束后单独计算复核等待时间。电脑降噪、识别，分别保存原声和降噪 WAV。收到保存确认后板载喇叭从板上原声缓冲回放。当前固件设置 QSPI 时钟为 8 MHz。 [Espressif 半双工 QSPI 协议](https://espressif.github.io/idf-extra-components/latest/esp_serial_slave_link/spi_slave_hd_protocol.html)

| QSPI | STM32H743 | ESP32-S3 |
|---|---|---|
| CS | PC14 | GPIO10 |
| SCK | PB2 | GPIO12 |
| IO0 | PF8 | GPIO11 |
| IO1 | PF9 | GPIO13 |
| IO2 | PF7 | GPIO14 |
| IO3 | PF6 | GPIO9 |

板端软件通过 32 字节共享寄存器确认 DMA 已就绪。STM32 每次交换两笔 1024 字节的 QSPI 分段事务。线上帧含会话号、序号、有效长度和 CRC32。电脑检测丢帧后结束本次会话，界面提示重试。STM32 和 Windows 的语音设备端口共用界面和消息格式。板端正文字体覆盖 GB2312 字符与常用符号。

## 构建

- STM32 使用 `tools/build_boot.ps1` 生成 `Voice_BootApp` 和 `VOICE.VAP`。`tools/tests/verify_boot_binaries.py` 核对 Flash 地址、向量及程序包。
- Windows 预览在 `tools/boot_preview` 下，用既有 MinGW CMake 目标编译。包含 `--capture-voice` 的预览回归使用本机测试服务。
- ESP32-S3 使用 `tools/voice/esp32s3` 下的 ESP-IDF 工程。Wi-Fi 配置由使用时的本机工程配置提供。

## 程序 3 草稿保护与快速复核

本次只调整电脑服务。继续使用 STM32 V17 的自检和 ESP32 的 ADPCM 协议。

- 预览按客户端和会话号保存实际发出的文字。连续两次更新一致的开头达到两个字时，后续草稿保留这段开头。原声从头上传期间，已有草稿不会被从头解码的短句覆盖。
- 完整原声校验后先独立存盘，再用电脑端同一套降噪、提响和短峰保护处理。整段复核以保存的降噪音频为主。已有草稿时，若结果互相冲突、变短、为空或超时，沿用草稿。只在整段降噪和带通原声都给出相同延续且保留原文时追加尾字。草稿为空时保留直接识别路径。
- ADPCM 正式连接不再等待多轮弱音重试或中文模型校对。收到 END 后，电脑为复核预留 1.5 秒。原声落盘确认仍然必须完成。耗时不含按键松开后上传完整 PCM 的时间。超时后后台可继续保存降噪文件，晚到的结果不能发送到屏幕。
- 查看传输诊断.jsonl 的 draft_history、upload_updates 和 fast_review。displayed 是最终复核前服务已发出的文字，candidate 是整段识别候选，decision 是采用原因，elapsed_ms 是电脑端计时。旧记录没有草稿原文，离线重放不能证明当时屏幕的每次刷新。

## V17 程序 3 短峰保护

按住说话时仍使用 48 个 ADPCM 块一批的实时草稿，保留 H16 传输协议和 ESP32-S3 镜像。STM32 启动时通过固定数据自检，电脑在该次 READY 的 code 中返回 17。正常录音无需通过自检才可启动。普通 READY 的 code 仍为 0。

松手后程序核对原声长度与 CRC32，再由电脑整段降噪、提响、应用 voice_peak_guard.py。只对已正常发送的完整批次做检查。原声 300–3400 Hz 和提响输出须同时出现短峰，且离持续语音变化至少 600 ms 才会衰减。最大衰减 12 dB，中间 50 ms，两端各 25 ms 平滑过渡。没有足够的后续参考、草稿故障、批次数异常或短峰处理失败时，保留原有降噪路径。程序 4 和板载喇叭原声路径不变。

保存的板载降噪 WAV 和送入整段复核的主音频使用同一份处理结果。原声继续独立保存并供已有弱音复核。传输诊断.jsonl 的 mode 字段沿用 H16，peak_guard.version 为 17，cut_count 是本次处理的峰数。events 记录相对录音起点的时间和衰减值。批次时间按采样点估计，不能代替无线发射测量。

回归测试可在 voice_adpcm_smoke.py 的 --real 参数后追加 --expected-guarded 文件路径，逐样本比对试听副本，并验证进入复核流程的 PCM 与保存结果一致。

## V16 预览和正式复核

- 启动时 STM32 以保留会话号 0xD16B1600 发一批固定测试块，电脑只解码计数、确认、取消。该流程不开 ADC、不调用识别、不写 WAV。用户按键优先。ESP32 自己的 48 块内存测速也不使用麦克风。
- VST1 类型 9，原因码 2，每包 6 个独立块，每批 8 包。每块头部为小端有符号首样本、步长索引、保留零字节。319 个差分值从低半字节开始存放，末字节高半字节为零。块长 164 字节，采样率 16000 Hz，单声道。预览带宽比 V13 大，周期性无线干扰仍需实板测量。
- 松手时 STM32 仍发模式 7，ESP32 把电脑端 BEGIN 改为模式 8。四项统计依次为已发送块数、保留零、整批数、故障码。故障码沿用 V13。END 原声长度、CRC32、预览块数的含义保持不变。上位机保留旧模式兼容。传输诊断.jsonl 中模式为 H16，检查 adpcm_frames、decoded_frames、preview_partials、preview_fault 和 load_ok。
- 上位机共用 audio_denoise.py，整段找不到连续的语音频带变化时不启用人声增益。已有轻声和尾音保护继续生效，原声文件、电脑最终复核和板上回放均不使用 ADPCM。
- tools/tests/voice_adpcm_smoke.c 与 tools/voice/esp32s3/main/voice_adpcm.c 一起编译。向 tools/tests/voice_adpcm_smoke.py 依次传入生成的程序和历史 WAV 路径。加 --real 比较同一原声走两条路径的降噪和文字。测试仅使用临时目录及本机随机端口。

## V13 历史草稿和正式复核

- ESP-IDF 6.1 的目标为 ESP32-S3，CPU 240 MHz，Wi-Fi 任务使用核 0，编码与上传任务使用核 1。上电首次联网后在空闲时用 16 帧内存测试数据检查功率设置、恢复、编码耗时和剩余栈。自检不启动麦克风，不发送音频。
- 预览连接发 VST1 类型 8，序号为首个 20 ms 帧下标。每包最多 24 帧，原因码 1 表示停顿，2 表示到时发送。电脑仅回 PARTIAL，丢弃未发出的压缩尾段。草稿错误不影响正式录音。
- 正式连接发 BEGIN，模式 7，载荷为四个小端 uint32，依次为已发 Opus 帧数、停顿批数、到时批数和草稿故障码。0 正常，1 初始网络、功率或编码器失败，2 队列或帧顺序问题，3 编码或发送失败，4 接收失败或超时。END 中依次为原声样本数、原声 CRC32、送往 ESP32 的草稿块数。电脑核对完整 PCM 后才落盘和复核。
- 录音保存到 D:/desktop/视频播放器/语音存储文件，原声在其“原声”子目录。传输诊断.jsonl 中 H13 的 decoded_frames、preview_partials、pause_bursts、deadline_bursts、preview_fault 与 load_ok 用来确认草稿实际运行情况。负载不足的短录音或中断样本仍可正常保存原声，但不宜用于评价发射干扰。
- 电脑解码库与 ESP32 共用 Xiph.Org [Opus 1.5.2 源码](https://downloads.xiph.org/releases/opus/opus-1.5.2.tar.gz)。源码清单和校验值在组件的 CMakeLists.txt。Windows 64 位 MinGW 环境中，从 tools/voice 目录执行以下命令即可重建。替换 DLL 前结束使用该文件的服务。

```powershell
cmake -S pc-opus -B "$env:TEMP/voice-opus-pc" -G Ninja -DCMAKE_C_COMPILER=gcc
cmake --build "$env:TEMP/voice-opus-pc"
cmake --install "$env:TEMP/voice-opus-pc" --prefix "$PWD"
```

主机回归位于 tools/tests。voice_upload_smoke.c 检查采样、尾块、取消、草稿故障、整段校验和原声回放。voice_draft_smoke.c 链接 ESP32 的 voice_draft.c、voice_draft_filter.c 和本机 Opus 库。将生成的测试程序路径和一份历史板载 WAV 路径依次传给 voice_hybrid_smoke.py，加 --real 可比较真实降噪和最终文字。回归使用临时目录及随机本地端口，不访问麦克风。

## V11 历史回退结果

2026-12-11 已实测 V12 的六个档位。降低发射功率能减小 300 毫秒周期的突波，但在 5 dBm 下仍可观测到突波和明显漏字。STM32 已回退 V11 录完再传，ESP32 已恢复原桥接程序。两端工程源码已同步回退。重新编译的两个应用均与实机读回逐字节相同。电脑服务仍兼容 V11 的空 END 帧，同时保留分析 V12 录音的能力。

本机服务可通过 D:/desktop/internship_program/Video/Video/tools/voice/start-board-service.ps1 启动。V11 保存板载原声和电脑降噪 WAV，收到原声保存确认后从 STM32 的 SDRAM 回放。原声保存位置为 D:/desktop/视频播放器/语音存储文件/原声。降噪音频保存在上一级。V12 特有的档位按钮和按批次诊断日志在 V11 不会出现。

V11 重装包位于 D:/desktop/视频播放器/outputs/程序3_录完再传_20261210/SD/BOOT/VOICE.VAP。诊断记录、图表和单独归档的 V12 源文件位于 D:/desktop/视频播放器/outputs/程序3_实时传输诊断_20261211。compare_voice_stream.py 支持 --front-only --reference-session 066ee701，按本次指定的 A 档对照开头 0.35 至 1.65 秒。voice_stream_smoke.py 可在临时目录验证电脑端协议和同源音频。两种检查都不启动麦克风。

## 2026-12-08 历史验证

2026-12-08 在 Windows LVGL 中用 5.59 秒普通话样本验证长按、实时草稿、松手复核及返回启动器。WLAN 地址测试收到了七次草稿，首条约在开始后 1.5 秒，松手后约 0.24 至 0.63 秒收到一次最终文本。Windows 默认麦克风成功打开和停止。模拟板端通过 PCM 分帧、尾帧、松手顺序及断链处理测试。

STM32 启动器和语音程序使用 Arm Compiler 6.24 构建，均为零错误、零警告。VOICE.VAP 的版本、向量、载荷 CRC 和 Flash 边界均通过复核。ESP32-S3 使用 ESP-IDF 6.1 构建，启用 Wi-Fi 的编译配置链接通过。

STM32 V2 已备份原片内 Flash、烧录和读回校验。启动器从片内已装载区打开语音界面。实测 DMA 的 CT 位在两个目标间切换。一次采集保留 20,231 个样本，松手时写入最后 71 个样本，松手后计数保持稳定，SDRAM 开头的样本与录音中的读回一致。ESP32-S3 的 USB 串口已识别，下载握手待硬件进入 ROM 下载模式后验证。
