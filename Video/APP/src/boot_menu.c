
#include "boot_menu.h"

#include <stdint.h>

#define COLOR_SCREEN  0x161616
#define COLOR_CARD    0x242424
#define COLOR_LINE    0x3a3a3a
#define COLOR_TEXT    0xf4f4f4
#define COLOR_MUTED   0xb0b0b0
#define COLOR_ACCENT  0x20c0c0
#define COLOR_ACCENT_DARK 0x204848
#define COLOR_ERROR   0xff8048

/** @brief 创建可直接指定几何的对象。@param parent 父容器。@param x 横坐标。
 *  @param y 纵坐标。@param w 宽，像素。@param h 高，像素。@param color RGB888。
 *  @return LVGL 对象。 */
static lv_obj_t *Box(lv_obj_t *parent, int32_t x, int32_t y, int32_t w, int32_t h, uint32_t color)
{
    lv_obj_t *obj = lv_obj_create(parent);
    lv_obj_remove_style_all(obj);
    lv_obj_set_scrollable(obj, false);
    lv_obj_set_clickable(obj, false);
    lv_obj_set_pos(obj, x, y);
    lv_obj_set_size(obj, w, h);
    lv_obj_set_style_bg_color(obj, lv_color_hex(color), 0);
    lv_obj_set_style_bg_opa(obj, LV_OPA_COVER, 0);
    return obj;
}

/** @brief 放置单个文本控件。@param parent 父容器。@param text 文本。
 *  @param font 字体。@param color RGB888。@param x 横坐标。@param y 纵坐标。
 *  @return LVGL 标签。 */
static lv_obj_t *Text(lv_obj_t *parent, const char *text, const lv_font_t *font, uint32_t color,
                      int32_t x, int32_t y)
{
    lv_obj_t *label = lv_label_create(parent);
    lv_label_set_text(label, text);
    lv_obj_set_style_text_font(label, font, 0);
    lv_obj_set_style_text_color(label, lv_color_hex(color), 0);
    lv_obj_set_pos(label, x, y);
    return label;
}

/** @brief 为按钮添加清楚的按下态。@param button 可点击对象。@param pressed 按下颜色。 */
static void MakeButton(lv_obj_t *button, uint32_t pressed)
{
    lv_obj_set_clickable(button, true);
    lv_obj_set_style_bg_color(button, lv_color_hex(pressed), LV_STATE_PRESSED);
    lv_obj_set_style_radius(button, 12, 0);
}

/** @brief 由触屏队列触发一次导入。@param event LVGL 点击事件。 */
static void ImportClicked(lv_event_t *event)
{
    BootMenu *menu = lv_event_get_user_data(event);
    if (!menu->busy)
        menu->pending = (BootMenuAction){BOOT_MENU_IMPORT, 0U};
}

/** @brief 由触屏队列触发一次程序选择。@param event LVGL 点击事件。 */
static void ProgramClicked(lv_event_t *event)
{
    BootMenu *menu = lv_event_get_user_data(event);
    if (!menu->busy)
    {
        lv_obj_t *card = lv_event_get_current_target_obj(event);
        menu->pending = (BootMenuAction){BOOT_MENU_SELECT, (uint32_t)(uintptr_t)lv_obj_get_user_data(card)};
    }
}

/** @copydoc BootMenu_Init */
void BootMenu_Init(BootMenu *menu)
{
    *menu = (BootMenu){0};
    menu->screen = lv_screen_active();
    lv_obj_set_style_bg_color(menu->screen, lv_color_hex(COLOR_SCREEN), 0);
    lv_obj_set_style_text_font(menu->screen, &boot_font_20, 0);
    lv_obj_set_scrollable(menu->screen, false);

    Text(menu->screen, "程序启动器", &boot_font_32, COLOR_TEXT, 32, 25);
    menu->storage = Text(menu->screen, "", &boot_font_20, COLOR_MUTED, 0, 41);
    lv_obj_set_width(menu->storage, 256);
    lv_obj_set_style_text_align(menu->storage, LV_TEXT_ALIGN_RIGHT, 0);
    lv_obj_set_x(menu->storage, 512);
    Box(menu->screen, 32, 88, 736, 1, COLOR_LINE);

    menu->cards = Box(menu->screen, 32, 108, 736, 253, COLOR_SCREEN);
    lv_obj_set_flex_flow(menu->cards, LV_FLEX_FLOW_COLUMN);
    lv_obj_set_style_pad_row(menu->cards, 3, 0);
    lv_obj_set_scrollable(menu->cards, true);
    lv_obj_set_scroll_dir(menu->cards, LV_DIR_VER);
    lv_obj_set_scrollbar_mode(menu->cards, LV_SCROLLBAR_MODE_AUTO);

    Box(menu->screen, 32, 381, 736, 1, COLOR_LINE);
    menu->import = Box(menu->screen, 32, 405, 182, 48, COLOR_CARD);
    MakeButton(menu->import, COLOR_ACCENT_DARK);
    lv_obj_set_style_border_color(menu->import, lv_color_hex(COLOR_LINE), 0);
    lv_obj_set_style_border_width(menu->import, 1, 0);
    Text(menu->import, LV_SYMBOL_DOWNLOAD, &lv_font_montserrat_20, COLOR_ACCENT, 14, 11);
    Text(menu->import, "从 SD 导入", &boot_font_20, COLOR_TEXT, 45, 9);
    lv_obj_add_event_cb(menu->import, ImportClicked, LV_EVENT_CLICKED, menu);

    menu->status = Text(menu->screen, "", &boot_font_20, COLOR_MUTED, 239, 410);
    lv_obj_set_width(menu->status, 520);
    lv_label_set_long_mode(menu->status, LV_LABEL_LONG_DOT);
    menu->bar = lv_bar_create(menu->screen);
    lv_obj_remove_style_all(menu->bar);
    lv_obj_set_pos(menu->bar, 239, 441);
    lv_obj_set_size(menu->bar, 464, 6);
    lv_obj_set_style_radius(menu->bar, 3, 0);
    lv_obj_set_style_bg_color(menu->bar, lv_color_hex(COLOR_LINE), 0);
    lv_obj_set_style_bg_opa(menu->bar, LV_OPA_COVER, 0);
    lv_obj_set_style_radius(menu->bar, 3, LV_PART_INDICATOR);
    lv_obj_set_style_bg_color(menu->bar, lv_color_hex(COLOR_ACCENT), LV_PART_INDICATOR);
    lv_obj_set_style_bg_opa(menu->bar, LV_OPA_COVER, LV_PART_INDICATOR);
    menu->percent = Text(menu->screen, "", &lv_font_montserrat_14, COLOR_MUTED, 715, 433);
    lv_obj_set_hidden(menu->bar, true);
    lv_obj_set_hidden(menu->percent, true);
}

/** @brief 添加程序卡片。@param menu 菜单。@param image 程序。@param installed 当前片内程序。 */
static void AddCard(BootMenu *menu, const BootImage *image, const BootImage *installed)
{
    const bool chat = image->id == BOOT_CHAT_ID;
    const bool voice = image->id == BOOT_VOICE_ID || chat;
    const bool mic_test = image->id == BOOT_MIC_TEST_ID;
    const bool ready = installed != NULL && (voice ? installed->id == BOOT_VOICE_ID && (!chat || installed->version >= BOOT_CHAT_VERSION) : BootImage_Same(image, installed));
    lv_obj_t *card = Box(menu->cards, 0, 0, 736, 48, COLOR_CARD);
    MakeButton(card, COLOR_ACCENT_DARK);
    lv_obj_set_user_data(card, (void *)(uintptr_t)image->id);
    lv_obj_add_event_cb(card, ProgramClicked, LV_EVENT_CLICKED, menu);

    lv_obj_t *icon = Box(card, 18, 5, 38, 38, COLOR_ACCENT_DARK);
    lv_obj_set_style_radius(icon, 10, 0);
    const char *symbol = chat ? LV_SYMBOL_VOLUME_MAX : mic_test ? LV_SYMBOL_USB :
                         (voice ? LV_SYMBOL_AUDIO : (image->id == 1U ? LV_SYMBOL_VIDEO : LV_SYMBOL_LIST));
    lv_obj_t *icon_label = Text(icon, symbol,
                               &lv_font_montserrat_24, COLOR_ACCENT, 0, 0);
    lv_obj_center(icon_label);

    lv_obj_t *name = Text(card, image->name, &boot_font_20, COLOR_TEXT, 76, 10);
    lv_obj_set_width(name, 260);
    lv_label_set_long_mode(name, LV_LABEL_LONG_DOT);
    lv_obj_t *version = Text(card, "", &boot_font_20, COLOR_MUTED, 349, 10);
    if (mic_test)
        lv_label_set_text(version, "内置程序");
    else if (voice && !ready)
        lv_label_set_text(version, "SD 卡程序");
    else if (ready)
        lv_label_set_text_fmt(version, "版本 %lu  /  已装载", (unsigned long)installed->version);
    else
        lv_label_set_text_fmt(version, "版本 %lu  /  NOR", (unsigned long)image->version);
    Text(card, "启动", &boot_font_20, COLOR_ACCENT, 621, 10);
    Text(card, LV_SYMBOL_RIGHT, &lv_font_montserrat_20, COLOR_ACCENT, 687, 12);
}

/** @brief 添加语音转文字及上位机测试。@param menu 菜单。@param installed 当前片内程序。 */
static void AddVoiceCards(BootMenu *menu, const BootImage *installed)
{
    static const BootImage voice = {.id = BOOT_VOICE_ID, .name = "语音转文字"};
    static const BootImage mic_test = {.id = BOOT_MIC_TEST_ID, .name = "上位机测试"};
    AddCard(menu, &voice, installed);
    AddCard(menu, &mic_test, NULL);
    static const BootImage chat = {.id = BOOT_CHAT_ID, .name = "5  语音对话"};
    AddCard(menu, &chat, installed);
}

/** @copydoc BootMenu_Show */
void BootMenu_Show(BootMenu *menu, const BootImage *images, uint32_t count,
                   const BootImage *installed, bool online)
{
    lv_obj_clean(menu->cards);
    lv_label_set_text(menu->storage, online ? "NOR 程序库" : "NOR 未连接");
    uint32_t ordinary = 0U;
    for (uint32_t i = 0U; i < count; ++i)
    {
        if (images[i].id == BOOT_VOICE_ID || images[i].id == BOOT_MIC_TEST_ID || images[i].id == BOOT_CHAT_ID)
            continue;
        if (ordinary++ == 2U)
            AddVoiceCards(menu, installed);
        AddCard(menu, &images[i], installed);
    }
    if (ordinary <= 2U)
        AddVoiceCards(menu, installed);

    if (ordinary == 0U)
    {
        lv_obj_t *panel = Box(menu->cards, 0, 0, 736, 150, COLOR_CARD);
        lv_obj_set_style_radius(panel, 12, 0);
        Text(panel, "程序库为空", &boot_font_20, COLOR_TEXT, 22, 34);
        Text(panel, "放入 SD 卡后，点从 SD 导入", &boot_font_20, COLOR_MUTED, 22, 76);
    }
    lv_obj_scroll_to_y(menu->cards, 0, LV_ANIM_OFF);
}

/** @brief 记录一次返回菜单请求。@param event LVGL 点击事件。 */
static void MicTestBack(lv_event_t *event)
{
    BootMicTestPage *page = lv_event_get_user_data(event);
    page->return_requested = true;
}

/** @copydoc BootMenu_ShowMicTest */
void BootMenu_ShowMicTest(lv_obj_t *screen, BootMicTestPage *page)
{
    *page = (BootMicTestPage){0};
    lv_obj_clean(screen);
    lv_obj_set_style_bg_color(screen, lv_color_hex(COLOR_SCREEN), 0);
    Text(screen, "上位机测试", &boot_font_20, COLOR_TEXT, 32, 34);
    Box(screen, 32, 88, 736, 1, COLOR_LINE);
    page->status = Text(screen, "启动中", &boot_font_20, COLOR_ACCENT, 32, 125);
    Text(screen, "使用上位机连接并开始录音", &boot_font_20, COLOR_MUTED, 32, 174);
    page->back = Box(screen, 32, 405, 182, 48, COLOR_CARD);
    MakeButton(page->back, COLOR_ACCENT_DARK);
    lv_obj_set_style_opa(page->back, LV_OPA_50, LV_STATE_DISABLED);
    Text(page->back, "返回菜单", &boot_font_20, COLOR_TEXT, 45, 9);
    lv_obj_add_event_cb(page->back, MicTestBack, LV_EVENT_CLICKED, page);
}

/** @copydoc BootMenu_MicTestStatus */
void BootMenu_MicTestStatus(BootMicTestPage *page, MicTestState state)
{
    static const char *const status[] = {"等待连接", "正在录音", "正在回放", "启动失败"};
    lv_label_set_text(page->status, status[state]);
    if (state == MIC_TEST_RECORDING || state == MIC_TEST_PLAYING)
        lv_obj_add_state(page->back, LV_STATE_DISABLED);
    else
        lv_obj_remove_state(page->back, LV_STATE_DISABLED);
}

/** @copydoc BootMenu_TakeAction */
BootMenuAction BootMenu_TakeAction(BootMenu *menu)
{
    BootMenuAction action = menu->pending;
    menu->pending = (BootMenuAction){0};
    return action;
}

/** @copydoc BootMenu_Progress */
void BootMenu_Progress(BootMenu *menu, BootPhase phase, uint32_t done, uint32_t total)
{
    static const char *const messages[] = {"正在检查程序", "正在导入 NOR", "正在擦除片内应用区",
                                          "正在写入片内 Flash", "正在读回校验"};
    menu->busy = true;
    lv_obj_add_state(menu->import, LV_STATE_DISABLED);
    lv_obj_set_hidden(menu->bar, false);
    lv_obj_set_hidden(menu->percent, false);
    lv_obj_set_style_text_color(menu->status, lv_color_hex(COLOR_MUTED), 0);
    lv_label_set_text(menu->status, messages[phase]);
    uint32_t percent = total != 0U ? done * 100U / total : 0U;
    lv_bar_set_value(menu->bar, (int32_t)percent, LV_ANIM_OFF);
    lv_label_set_text_fmt(menu->percent, "%lu%%", (unsigned long)percent);
}

/** @copydoc BootMenu_Report */
void BootMenu_Report(BootMenu *menu, BootResult result)
{
    static const char *const messages[] = {"已完成", "存储读写失败", "无法识别 NOR Flash",
        "NOR 预留区有数据或受保护", "NOR 程序库空间不足", "程序包或启动入口无效",
        "镜像校验失败", "请使用较新的程序版本", "片内 Flash 写入失败",
        "无法读取 SD 卡", "SD 卡中未找到程序包"};
    menu->busy = false;
    lv_obj_remove_state(menu->import, LV_STATE_DISABLED);
    lv_obj_set_hidden(menu->bar, true);
    lv_obj_set_hidden(menu->percent, true);
    lv_obj_set_style_text_color(menu->status, lv_color_hex(result == BOOT_OK ? COLOR_ACCENT : COLOR_ERROR), 0);
    lv_label_set_text(menu->status, messages[result]);
}
