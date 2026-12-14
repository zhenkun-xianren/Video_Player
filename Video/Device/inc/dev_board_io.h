#ifndef DEV_BOARD_IO_H
#define DEV_BOARD_IO_H

#include <stdbool.h>
#include "video_io_types.h"

/** @brief Audio 能力句柄。 */
typedef struct AudioDevice AudioDevice;

/**
 * @brief 初始化设备能力并提交就绪状态。
 * @param self 当次运行使用的已装配设备句柄。
 * @return 设备已就绪时为 true。
 */
bool DevAudio_Init(AudioDevice *self);

/**
 * @brief 同步播放 8 位单声道 PCM。
 * @param self 已初始化的设备句柄。
 * @param pcm 单声道有符号 PCM 缓冲，播放结束前保持有效。
 * @param count 样本数。
 * @param repeat_request 可选的重复标志，指向持续有效的内存。
 * @param playback 播放统计输出。
 * @return DEV_AUDIO_OK 表示已完成播放。
 */
AudioResult DevAudio_Play(AudioDevice *self,
                          const int8_t *pcm,
                          uint32_t count,
                          const volatile uint32_t *repeat_request,
                          AudioPlayback *playback);

/**
 * @brief 同步播放 16 位、16 kHz 的单声道音频。
 * @param self 已初始化的设备句柄。
 * @param pcm 单声道有符号 PCM 缓冲，播放结束前保持有效。
 * @param count 样本数。
 * @param playback 播放统计输出。
 * @return DEV_AUDIO_OK 表示已完成播放。
 */
AudioResult DevAudio_PlayPcm16(AudioDevice *self,
                               const int16_t *pcm,
                               uint32_t count,
                               AudioPlayback *playback);

/**
 * @brief 为板级配置采样率的单声道流准备播放器。
 * @param self 已初始化的设备句柄。
 * @return DEV_AUDIO_OK 表示可以送入帧。
 */
AudioResult DevAudio_StreamStart(AudioDevice *self);

/**
 * @brief 启动预填充后的音频流。
 * @param self 已初始化的设备句柄。
 */
void DevAudio_StreamBegin(AudioDevice *self);

/**
 * @brief 查询音频队列的剩余容量。
 * @param self 已初始化的设备句柄。
 * @return 可提交的样本帧数。
 */
uint32_t DevAudio_StreamFree(AudioDevice *self);

/**
 * @brief 查询已缓存的音频量。
 * @param self 已初始化的设备句柄。
 * @return 待播放的样本帧数。
 */
uint32_t DevAudio_StreamBuffered(AudioDevice *self);

/**
 * @brief 将样本提交到音频队列。
 * @param self 已初始化的设备句柄。
 * @param pcm 单声道有符号 PCM 缓冲，播放结束前保持有效。
 * @param frames 单声道 PCM 帧数。
 */
void DevAudio_StreamWrite(AudioDevice *self, const int16_t *pcm, uint32_t frames);

/**
 * @brief 标记最后一批音频数据已送入。
 * @param self 已初始化的设备句柄。
 */
void DevAudio_StreamEnd(AudioDevice *self);

/**
 * @brief 查询播放位置。
 * @param self 已初始化的设备句柄。
 * @return 已经输出的样本帧数。
 */
uint32_t DevAudio_StreamFrames(AudioDevice *self);

/**
 * @brief 查询流播放欠载次数。
 * @param self 已初始化的设备句柄。
 * @return 自最近一次启动起的欠载次数。
 */
uint32_t DevAudio_StreamUnderruns(AudioDevice *self);

/**
 * @brief 查询最近的流传输诊断。
 * @param self 已初始化的设备句柄。
 * @return 错误位图，成功为零。
 */
uint32_t DevAudio_StreamError(AudioDevice *self);

/**
 * @brief 停止 DMA 音频流并释放传输资源。
 * @param self 已初始化的设备句柄。
 */
void DevAudio_StreamStop(AudioDevice *self);

/** @brief Mic 能力句柄。 */
typedef struct MicDevice MicDevice;

/**
 * @brief 初始化设备能力并提交就绪状态。
 * @param self 当次运行使用的已装配设备句柄。
 * @return DEV_MIC_OK 表示设备就绪。
 */
MicResult DevMic_Init(MicDevice *self);

/**
 * @brief 同步读取麦克风采样。
 * @param self 已初始化的设备句柄。
 * @param samples 至少可容纳 count 个 16 位采样的缓冲。
 * @param count 样本数。
 * @return DEV_MIC_OK 表示本批采样完成。
 */
MicResult DevMic_Capture(MicDevice *self, uint16_t *samples, uint32_t count);

/** @brief Nor 能力句柄。 */
typedef struct NorDevice NorDevice;

/**
 * @brief 初始化设备能力并提交就绪状态。
 * @param self 当次运行使用的已装配设备句柄。
 * @return 设备已就绪时为 true。
 */
bool DevNor_Init(NorDevice *self);

/**
 * @brief 读取 NOR 的 ID 和 CFI，并核对本板擦写参数。
 * @param self 已初始化的设备句柄。
 * @param info ID 和 CFI 校验信息输出。
 * @return 匹配时返回 true。
 */
bool DevNor_Identify(NorDevice *self, NorInfo *info);

/**
 * @brief 查询指定扇区的写保护。
 * @param self 已初始化的设备句柄。
 * @param byte_offset 相对 NOR 映射起始地址的字节偏移。
 * @return 明确未保护时返回 true。
 */
bool DevNor_IsSectorWritable(NorDevice *self, uint32_t byte_offset);

/**
 * @brief 读取一个对齐的 NOR 半字。
 * @param self 已初始化的设备句柄。
 * @param byte_offset 相对 NOR 映射起始地址的字节偏移。
 * @return 16 位读值，设备未就绪时为 UINT16_MAX。
 */
uint16_t DevNor_ReadWord(NorDevice *self, uint32_t byte_offset);

/**
 * @brief 编程一整页已经擦除的 NOR 存储。
 * @param self 已初始化的设备句柄。
 * @param byte_offset 相对 NOR 映射起始地址的字节偏移。
 * @param words 持续有效的 256 个半字的 NOR 写入页。
 * @param status 底层状态字输出。
 * @return DEV_NOR_OK 表示该页写入完成。
 */
NorResult DevNor_ProgramPage(NorDevice *self,
                             uint32_t byte_offset,
                             const uint16_t *words,
                             uint32_t *status);

/**
 * @brief 擦除字节偏移所指的一个对齐扇区。
 * @param self 已初始化的设备句柄。
 * @param byte_offset 相对 NOR 映射起始地址的字节偏移。
 * @param status 底层状态字输出。
 * @return DEV_NOR_OK 表示已确认擦除完成。
 */
NorResult DevNor_EraseSector(NorDevice *self, uint32_t byte_offset, uint32_t *status);

/** @brief Jpeg 能力句柄。 */
typedef struct JpegDevice JpegDevice;

/**
 * @brief 初始化设备能力并提交就绪状态。
 * @param self 当次运行使用的已装配设备句柄。
 * @return 设备已就绪时为 true。
 */
bool DevJpeg_Init(JpegDevice *self);

/**
 * @brief 启动异步 JPEG 解码。
 * @param self 已初始化的设备句柄。
 * @param input 32 字节对齐且填零补齐的压缩数据缓冲，解码期间保持有效。
 * @param padded_bytes 含补齐的输入长度，单位字节。
 * @return 解码已提交时为 true。
 */
bool DevJpeg_Start(JpegDevice *self, uint8_t *input, uint32_t padded_bytes);

/**
 * @brief 轮询当前解码状态。
 * @param self 已初始化的设备句柄。
 * @return 0 为忙，1 为完成，负数为失败。
 */
int DevJpeg_Poll(JpegDevice *self);

/**
 * @brief 取得解码器拥有的 MCU 缓冲。
 * @param self 已初始化的设备句柄。
 * @return 借用缓冲，下一次解码开始前有效。
 */
const void * DevJpeg_Pixels(JpegDevice *self);

/**
 * @brief 读取已解出的行。
 * @param self 已初始化的设备句柄。
 * @return 可读取的像素行数。
 */
uint16_t DevJpeg_AvailableRows(JpegDevice *self);

/**
 * @brief 读取解码诊断错误。
 * @param self 已初始化的设备句柄。
 * @return 非零表示解码或硬件错误。
 */
uint32_t DevJpeg_Error(JpegDevice *self);

/**
 * @brief 中止当前解码并释放 DMA 资源。
 * @param self 已初始化的设备句柄。
 */
void DevJpeg_Abort(JpegDevice *self);

/** @brief Rgb 能力句柄。 */
typedef struct RgbDevice RgbDevice;

/**
 * @brief 初始化设备能力并提交就绪状态。
 * @param self 当次运行使用的已装配设备句柄。
 * @param mode 固定电平或绿色 PWM 模式。
 * @return 设备已就绪时为 true。
 */
bool DevRgb_Init(RgbDevice *self, RgbMode mode);

/**
 * @brief 更新三个逻辑通道的灯光。
 * @param self 已初始化的设备句柄。
 * @param red 红灯是否点亮。
 * @param green 绿色亮度，按千分比计，范围 0 至 1000。
 * @param blue 蓝灯是否点亮。
 * @return 全部通道更新成功时为 true。
 */
bool DevRgb_Set(RgbDevice *self, bool red, uint16_t green, bool blue);

/** @brief Runtime 能力句柄。 */
typedef struct RuntimeDevice RuntimeDevice;

/**
 * @brief 初始化设备能力并提交就绪状态。
 * @param self 当次运行使用的已装配设备句柄。
 * @return 设备已就绪时为 true。
 */
bool DevRuntime_Init(RuntimeDevice *self);

/**
 * @brief 读取独立于业务的系统节拍。
 * @param self 已初始化的设备句柄。
 * @return 无符号毫秒计数，允许回绕。
 */
uint32_t DevRuntime_TickMs(RuntimeDevice *self);

/**
 * @brief 进入等待中断的空闲状态。
 * @param self 已初始化的设备句柄。
 */
void DevRuntime_Idle(RuntimeDevice *self);

/**
 * @brief 读取性能计数时基。
 * @param self 已初始化的设备句柄。
 * @return 每微秒的 CPU 周期数。
 */
uint32_t DevRuntime_CyclesPerUs(RuntimeDevice *self);

/**
 * @brief 将指定地址范围的脏数据写回内存。
 * @param self 已初始化的设备句柄。
 * @param address 缓存维护的内存首地址。
 * @param bytes 覆盖长度，单位字节。
 */
void DevRuntime_CleanData(RuntimeDevice *self, void *address, uint32_t bytes);

/**
 * @brief 配置板级指令缓存和数据缓存。
 * @param self 已初始化的设备句柄。
 * @param instruction 是否启用指令缓存。
 * @param data 是否启用数据缓存。
 */
void DevRuntime_SetCache(RuntimeDevice *self, bool instruction, bool data);

/** @brief 调用板级返回启动菜单的方法。@param self 已初始化的运行时句柄。 */
void DevRuntime_ReturnToMenu(RuntimeDevice *self);

#endif
