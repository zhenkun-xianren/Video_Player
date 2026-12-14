#ifndef MIC_TEST_STREAM_H
#define MIC_TEST_STREAM_H

#include <stdbool.h>
#include <stdint.h>

typedef struct MicStream MicStream;

/** @brief 启动板载 ADC 采集。@param self 已装配的采集句柄。
 *  @param pcm 持续可写的存储。@param capacity 容量，单位样本。@return 采样已启动时为 true。 */
bool MicStream_Start(MicStream *self, uint16_t *pcm, uint32_t capacity);

/** @brief 查询本段已采集的样本数。@param self 正在采集的设备。
 *  @param samples 样本数输出。@return 采集链路正常时为 true。 */
bool MicStream_Available(MicStream *self, uint32_t *samples);

/** @brief 停止采集并收齐当前 DMA 尾块。@param self 正在采集的设备。
 *  @param samples 按顺序留在缓存的样本数。@return 数据完整时为 true。 */
bool MicStream_Stop(MicStream *self, uint32_t *samples);

#endif
