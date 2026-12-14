#include "app_voice.h"

#include "boot_menu.h"
#include <string.h>

LV_FONT_DECLARE(voice_font_20);

#define BG      0x101817U
#define PANEL   0x1a2423U
#define BORDER  0x354743U
#define INK     0xf0f8f5U
#define MUTED   0xb0c4bdU
#define ACCENT  0x78e8c6U
#define ERROR   0xffa586U
#define DARK    0x143630U
#define HOLD    0x286457U
#define UPLOAD_MS (VOICE_LIMIT_MS + 5000U) /* 允许按实时速度传完整段并留出连接时间。 */
#define REVIEW_MS (VOICE_FINAL_WAIT_MS + 2000U)

/** @brief 创建指定位置的有色容器。@param parent 父对象。@param x 左边界。
 *  @param y 上边界。@param w 宽度。@param h 高度。@param color RGB888。
 *  @param radius 圆角半径。@return 新对象，尺寸单位为像素。 */
static lv_obj_t *Box(lv_obj_t *parent, int32_t x, int32_t y, int32_t w, int32_t h,
                     uint32_t color, int32_t radius)
{
    lv_obj_t *box = lv_obj_create(parent);
    lv_obj_remove_style_all(box);
    lv_obj_set_pos(box, x, y);
    lv_obj_set_size(box, w, h);
    lv_obj_set_style_bg_color(box, lv_color_hex(color), 0);
    lv_obj_set_style_bg_opa(box, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(box, radius, 0);
    lv_obj_set_scrollable(box, false);
    lv_obj_set_clickable(box, false);
    return box;
}

/** @brief 创建状态或正文标签。@param parent 父对象。@param text UTF-8 内容。
 *  @param font 字体。@param color RGB888。@param x 横坐标。@param y 纵坐标。@return 标签。 */
static lv_obj_t *Label(lv_obj_t *parent, const char *text, const lv_font_t *font,
                       uint32_t color, int32_t x, int32_t y)
{
    lv_obj_t *label = lv_label_create(parent);
    lv_obj_set_pos(label, x, y);
    lv_obj_set_style_text_font(label, font, 0);
    lv_obj_set_style_text_color(label, lv_color_hex(color), 0);
    lv_label_set_text(label, text);
    return label;
}

/** @brief 更新正文并让最后一行可见。@param app 界面。@param text UTF-8 正文。 */
static void Output(AppVoice *app, const char *text)
{
    lv_label_set_text(app->output, text);
    lv_obj_update_layout(app->panel);
    lv_obj_scroll_to_y(app->panel, lv_obj_get_scroll_y(app->panel) +
                       lv_obj_get_scroll_bottom(app->panel), LV_ANIM_OFF);
}

/** @brief 更新录音阶段、按钮和状态颜色。@param app 界面。@param state 流程状态。 */
static void State(AppVoice *app, AppVoiceState state)
{
    static const char *const status[] = {
        "待录音", "正在录音", "正在复核", "识别完成", "未检测到语音", "录音失败", "正在上传"
    };
    const bool upload = state == APP_VOICE_UPLOAD;
    const bool recording = state == APP_VOICE_RECORDING;
    const bool review = state == APP_VOICE_REVIEW;
    app->state = state;
    lv_label_set_text(app->status, status[state]);
    lv_label_set_text(app->kind, state == APP_VOICE_FINAL ? "已复核" :
                      (review && lv_label_get_text(app->output)[0] != '\0' ? "草稿" : ""));
    lv_label_set_text(app->hold_text, recording ? "松手结束" :
                      (upload ? "正在上传录音" : (review ? "正在复核" : "按住说话")));
    lv_label_set_text(app->hint, recording ? "边说边显示文字" :
                      (upload ? "录音已完成" : (review ? "正在生成最终文字" : "松手后停止录音")));
    lv_obj_set_style_bg_color(app->dot, lv_color_hex(state == APP_VOICE_ERROR ? ERROR :
                              (state == APP_VOICE_IDLE ? MUTED : ACCENT)), 0);
    lv_obj_set_style_bg_color(app->hold, lv_color_hex(recording ? HOLD : ((review || upload) ? PANEL : DARK)), 0);
    lv_obj_set_style_bg_color(app->mic, lv_color_hex(recording ? ACCENT : INK), 0);
}

/** @brief 把采集与传输错误反馈给用户。@param app 界面。@param code 语音错误码。 */
static void Failure(AppVoice *app, uint8_t code)
{
    static const char *const messages[] = {"录音遇到错误，请重试。", "连接失败，请检查本地识别服务。",
        "麦克风不可用，请检查输入设备。", "识别服务繁忙，请稍后重试。",
        "音频传输中断，请再录一次。", "等待识别超时，请重试。"};
    State(app, APP_VOICE_ERROR);
    Output(app, messages[code <= VOICE_TIMEOUT ? code : 0U]);
}

/** @brief 停止采集，按设备实际状态进入上传或复核。@param app 正在录音的界面。 */
static void End(AppVoice *app)
{
    DevVoice_End(app->device);
    app->review = lv_tick_get();
    State(app, DevVoice_IsUploading(app->device) ? APP_VOICE_UPLOAD : APP_VOICE_REVIEW);
}

/** @brief 以触点的按下与松手控制录音。@param event LVGL 指针事件。 */
static void Hold(lv_event_t *event)
{
    AppVoice *app = lv_event_get_user_data(event);
    lv_event_code_t code = lv_event_get_code(event);
    if (code != LV_EVENT_PRESSED)
    {
        if (app->state == APP_VOICE_RECORDING &&
            (code == LV_EVENT_RELEASED || code == LV_EVENT_PRESS_LOST))
            End(app);
        return;
    }
    if (app->state == APP_VOICE_RECORDING || app->state == APP_VOICE_UPLOAD || app->state == APP_VOICE_REVIEW)
        return;
    if (!DevVoice_Begin(app->device))
    {
        Failure(app, VOICE_LINK);
        return;
    }
    app->begin = lv_tick_get();
    app->seconds = 0U;
    lv_label_set_text(app->timer, "00:00");
    Output(app, "");
    State(app, APP_VOICE_RECORDING);
}

/** @brief 结束会话并通知启动器返回。@param event LVGL 点击事件。 */
static void Back(lv_event_t *event)
{
    AppVoice *app = lv_event_get_user_data(event);
    AppVoice_Close(app);
    app->back = true;
}

/** @copydoc AppVoice_Show */
void AppVoice_Show(AppVoice *app, VoiceDevice *device)
{
    *app = (AppVoice){.device = device};
    lv_obj_t *screen = lv_screen_active();
    lv_obj_clean(screen);
    lv_obj_set_scrollable(screen, false);
    lv_obj_set_style_bg_color(screen, lv_color_hex(BG), 0);
    lv_obj_set_style_bg_opa(screen, LV_OPA_COVER, 0);

    lv_obj_t *back = Box(screen, 30, 26, 48, 42, PANEL, 12);
    lv_obj_set_clickable(back, true);
    lv_obj_set_style_bg_color(back, lv_color_hex(HOLD), LV_STATE_PRESSED);
    lv_obj_center(Label(back, LV_SYMBOL_LEFT, &lv_font_montserrat_20, INK, 0, 0));
    lv_obj_add_event_cb(back, Back, LV_EVENT_CLICKED, app);

    Label(screen, "语音转文字", &boot_font_32, INK, 94, 20);
#if defined(VIDEO_VOICE_APPLICATION)
    Label(screen, "V17  ADPCM 草稿", &voice_font_20, ACCENT, 322, 30);
#endif
    app->dot = Box(screen, 606, 44, 8, 8, ACCENT, 4);
    app->status = Label(screen, "", &boot_font_20, MUTED, 624, 31);
    Box(screen, 30, 88, 740, 1, BORDER, 0);

    lv_obj_t *card = Box(screen, 30, 105, 740, 231, PANEL, 16);
    lv_obj_set_style_border_color(card, lv_color_hex(BORDER), 0);
    lv_obj_set_style_border_width(card, 1, 0);
    Label(card, "识别结果", &boot_font_20, INK, 22, 15);
    app->kind = Label(card, "", &boot_font_20, ACCENT, 522, 15);
    lv_obj_set_width(app->kind, 192);
    lv_obj_set_style_text_align(app->kind, LV_TEXT_ALIGN_RIGHT, 0);
    Box(card, 22, 54, 694, 1, BORDER, 0);
    app->panel = Box(card, 22, 64, 695, 147, PANEL, 0);
    lv_obj_set_scrollable(app->panel, true);
    lv_obj_set_scroll_dir(app->panel, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(app->panel, LV_SCROLLBAR_MODE_AUTO);
    app->output = Label(app->panel, "", &voice_font_20, INK, 0, 9);
    lv_obj_set_width(app->output, 678);
    lv_label_set_long_mode(app->output, LV_LABEL_LONG_WRAP);
    lv_obj_set_style_text_line_space(app->output, 6, 0);

    app->hold = Box(screen, 142, 359, 516, 82, DARK, 16);
    lv_obj_set_style_border_color(app->hold, lv_color_hex(HOLD), 0);
    lv_obj_set_style_border_width(app->hold, 1, 0);
    lv_obj_set_clickable(app->hold, true);
    lv_obj_set_press_lock(app->hold, true);
    lv_obj_add_event_cb(app->hold, Hold, LV_EVENT_ALL, app);
    lv_obj_t *icon = Box(app->hold, 16, 13, 54, 54, HOLD, 13);
    app->mic = Box(icon, 22, 9, 10, 20, INK, 5);
    Box(icon, 17, 23, 20, 14, INK, 6);
    Box(icon, 19, 22, 16, 12, HOLD, 5);
    Box(icon, 22, 22, 10, 7, INK, 5);
    Box(icon, 26, 36, 2, 6, INK, 0);
    Box(icon, 22, 42, 10, 2, INK, 1);
    app->hold_text = Label(app->hold, "", &boot_font_20, INK, 87, 10);
    app->hint = Label(app->hold, "", &boot_font_20, MUTED, 87, 41);
    app->timer = Label(app->hold, "00:00", &lv_font_montserrat_24, ACCENT, 404, 24);

    State(app, APP_VOICE_IDLE);
    Output(app, "按住下方按钮开始说话。");
}

/** @copydoc AppVoice_Poll */
void AppVoice_Poll(AppVoice *app)
{
    if (app->back || (app->state != APP_VOICE_RECORDING && app->state != APP_VOICE_UPLOAD &&
                      app->state != APP_VOICE_REVIEW))
        return;

    uint32_t now = lv_tick_get();
    if (app->state == APP_VOICE_RECORDING)
    {
        uint32_t elapsed = now - app->begin;
        if (elapsed / 1000U != app->seconds)
        {
            app->seconds = elapsed / 1000U;
            lv_label_set_text_fmt(app->timer, "00:%02u", (unsigned)app->seconds);
        }
        if (elapsed >= VOICE_LIMIT_MS)
            End(app);
    }
    else if (app->state == APP_VOICE_UPLOAD && !DevVoice_IsUploading(app->device))
    {
        app->review = now;
        State(app, APP_VOICE_REVIEW);
    }
    else if (now - app->review >= (app->state == APP_VOICE_UPLOAD ? UPLOAD_MS : REVIEW_MS))
    {
        DevVoice_Cancel(app->device);
        Failure(app, VOICE_TIMEOUT);
        return;
    }

    VoiceMessage message;
    for (unsigned i = 0U; i < 3U && DevVoice_Poll(app->device, &message); ++i)
    {
        if (message.kind == VOICE_PARTIAL || message.kind == VOICE_FINAL)
        {
            char text[VOICE_PAYLOAD_BYTES + 1U];
            memcpy(text, message.payload, message.size);
            text[message.size] = '\0';
            Output(app, text);
            if (message.kind == VOICE_PARTIAL)
                lv_label_set_text(app->kind, "草稿");
        }
        if (message.kind == VOICE_FINAL)
            State(app, APP_VOICE_FINAL);
        else if (message.kind == VOICE_SILENCE)
        {
            State(app, APP_VOICE_EMPTY);
            Output(app, "这次没有识别到讲话，请再试一次。");
        }
        else if (message.kind == VOICE_ERROR)
            Failure(app, message.code);
    }
}

/** @copydoc AppVoice_Close */
void AppVoice_Close(AppVoice *app)
{
    DevVoice_Cancel(app->device);
}
