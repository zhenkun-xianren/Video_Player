#ifndef VOICE_DRAFT_FILTER_H
#define VOICE_DRAFT_FILTER_H
#include <stdint.h>
#include <stdbool.h>
#define DRAFT_SECTIONS 24U

/** @brief 每条预览连接独有的滤波状态，静态工作区避免在编码器栈上分配大数组。 */
typedef struct
{
    float input[512], re[512], im[512], mix[512], curve[512], noise[257];
    float state[DRAFT_SECTIONS][2], bias;
    unsigned blocks;
} VoiceDraftFilter;

/** @brief 清空预览滤波状态。@param s 草稿滤波器。 */
void VoiceDraftFilter_Init(VoiceDraftFilter *s);
/** @brief 处理一帧 320 样本的草稿。@param s 滤波器。@param pcm 只读 PCM16LE。@param out 编码输入。 */
void VoiceDraftFilter_Process(VoiceDraftFilter *s, const uint8_t *pcm, int16_t *out);
#endif
