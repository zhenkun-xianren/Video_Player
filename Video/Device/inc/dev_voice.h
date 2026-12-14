#ifndef VIDEO_DEV_VOICE_H
#define VIDEO_DEV_VOICE_H

#include "voice_wire.h"

typedef struct VoiceDevice VoiceDevice;

/** @brief 请求开始录音。@param device 语音设备。@return 已开始建立会话为 true。 */
bool DevVoice_Begin(VoiceDevice *device);

/** @brief 停止采集并请求最终转写。@param device 正在录音的语音设备。 */
void DevVoice_End(VoiceDevice *device);

/** @brief 非阻塞查询录音停止后是否仍在连接或上传，供主循环区分上传与转写。
 *  @param device 语音设备。@return 正在上传为 true，无此阶段或设备未就绪为 false。 */
bool DevVoice_IsUploading(const VoiceDevice *device);

/** @brief 立即停止采集并放弃会话。@param device 语音设备。 */
void DevVoice_Cancel(VoiceDevice *device);

/** @brief 推进一次通信并取得一条更新。@param device 语音设备。
 *  @param message 返回草稿、最终文本或错误。@return 有一条可用更新为 true。 */
bool DevVoice_Poll(VoiceDevice *device, VoiceMessage *message);

#endif
