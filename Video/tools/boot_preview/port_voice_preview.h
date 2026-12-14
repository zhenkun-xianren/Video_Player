#ifndef VIDEO_PORT_VOICE_PREVIEW_H
#define VIDEO_PORT_VOICE_PREVIEW_H

#include "dev_voice.h"

/** @brief 装配 Windows 模拟器语音端口。@param port 本机识别服务 TCP 端口。@return 设备或 NULL。 */
VoiceDevice *PortVoicePreview_Bind(uint16_t port);

#endif
