#ifndef VIDEO_APP_VOICE_H
#define VIDEO_APP_VOICE_H

#include "dev_voice.h"
#include "lvgl/lvgl.h"

typedef enum
{
    APP_VOICE_IDLE, APP_VOICE_RECORDING, APP_VOICE_REVIEW, APP_VOICE_FINAL,
    APP_VOICE_EMPTY, APP_VOICE_ERROR, APP_VOICE_UPLOAD
} AppVoiceState;

typedef struct
{
    VoiceDevice *device;
    lv_obj_t *status;
    lv_obj_t *dot;
    lv_obj_t *timer;
    lv_obj_t *kind;
    lv_obj_t *panel;
    lv_obj_t *output;
    lv_obj_t *hold;
    lv_obj_t *hold_text;
    lv_obj_t *hint;
    lv_obj_t *mic;
    AppVoiceState state;
    uint32_t begin;
    uint32_t review;
    uint32_t seconds;
    bool back;
} AppVoice;

/** @brief 创建录音应用。@param app 界面状态。@param device 板载或预览语音端口。 */
void AppVoice_Show(AppVoice *app, VoiceDevice *device);

/** @brief 处理采集、上传、复核和各阶段超时。@param app 界面状态。 */
void AppVoice_Poll(AppVoice *app);

/** @brief 停止当前会话。@param app 界面状态。 */
void AppVoice_Close(AppVoice *app);

#endif
