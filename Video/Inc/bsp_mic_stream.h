#ifndef VIDEO_BSP_MIC_STREAM_H
#define VIDEO_BSP_MIC_STREAM_H

#include <stdbool.h>
#include <stdint.h>

/** @brief 绑定整段录音使用的连续存储。@param storage 录音生命周期内有效的半字数组。
 *  @param capacity 可写样本数。@return 缓冲区可用且当前没有录音时为 true。 */
bool BspMicStream_Bind(uint16_t *storage, uint32_t capacity);

/** @brief 开始 16 kHz 持续采样，双缓冲按顺序写入整段存储。@return 启动成功时为 true。 */
bool BspMicStream_Start(void);
#if defined(VIDEO_VOICE_APPLICATION)
/* 程序 5 专用，循环采集，逐个取走已完成的 20 ms 块。 */
bool BspMicStream_StartRing(uint16_t *ring, uint32_t blocks);
int BspMicStream_NextBlock(int16_t *out);
#endif

/** @brief 停止采样并保留已完成数据。@return 停止且数据完整时为 true。 */
bool BspMicStream_Stop(void);

/** @brief 查询尚未读取的样本。@param available 样本数输出。@return 没有 ADC 或 DMA 溢出时为 true。 */
bool BspMicStream_Available(uint32_t *available);

/** @brief 只读复制指定位置已经完成的采样，不推进正式上传游标。
 *  @param offset 起始样本序号。@param pcm 小端 PCM 缓冲。@param count 样本数。
 *  @return 已完成复制时为 true。 */
bool BspMicStream_Peek(uint32_t offset, uint8_t *pcm, uint32_t count);

/** @brief 读取已采集的 PCM 并推进发送游标。@param pcm 小端 16 位输出字节区。
 *  @param count 样本数。@return 数量合法且读取成功为 true。 */
bool BspMicStream_Read(uint8_t *pcm, uint32_t count);

/** @brief 借用已停录的整段单声道 16 位 PCM，采样率 16 kHz。
 *  @param count 成功时为样本数，失败时为 0。
 *  @return 完整录音的只读数据，直到开始下一次录音。无有效数据时为 NULL。 */
const int16_t *BspMicStream_Recording(uint32_t *count);

#endif
