
#ifndef VIDEO_BOOT_MENU_H
#define VIDEO_BOOT_MENU_H

#include "boot_image.h"
#include "lvgl/lvgl.h"
#include "mic_test_protocol.h"

#define BOOT_MENU_WIDTH 800
#define BOOT_MENU_HEIGHT 480

typedef enum
{
    BOOT_MENU_NONE,
    BOOT_MENU_SELECT,
    BOOT_MENU_IMPORT
} BootMenuActionKind;

typedef struct
{
    BootMenuActionKind kind;
    uint32_t id;
} BootMenuAction;

typedef struct
{
    lv_obj_t *screen;
    lv_obj_t *cards;
    lv_obj_t *storage;
    lv_obj_t *status;
    lv_obj_t *bar;
    lv_obj_t *percent;
    lv_obj_t *import;
    BootMenuAction pending;
    bool busy;
} BootMenu;

typedef struct
{
    lv_obj_t *status;
    lv_obj_t *back;
    bool return_requested;
} BootMicTestPage;

LV_FONT_DECLARE(boot_font_20);
LV_FONT_DECLARE(boot_font_32);

/** @brief 创建桌面和实板共用的 LVGL 菜单。@param menu 界面状态。 */
void BootMenu_Init(BootMenu *menu);

/** @brief 显示应用和 NOR 状态。@param menu 界面状态。@param images 可用程序。
 *  @param count 程序数。@param installed 当前片内镜像描述或 NULL。@param online NOR 是否在线。 */
void BootMenu_Show(BootMenu *menu, const BootImage *images, uint32_t count,
                   const BootImage *installed, bool online);

/** @brief 切换到上位机测试页面。@param screen 当前屏幕。@param page 测试界面状态。 */
void BootMenu_ShowMicTest(lv_obj_t *screen, BootMicTestPage *page);

/** @brief 显示当前状态并在采集或回放时禁用返回。
 *  @param page 测试界面状态。@param state 板载录音测试状态。 */
void BootMenu_MicTestStatus(BootMicTestPage *page, MicTestState state);

/** @brief 取出触摸操作。@param menu 界面状态。@return 一次性操作。 */
BootMenuAction BootMenu_TakeAction(BootMenu *menu);

/** @brief 在菜单中更新装载进度。@param menu 界面状态。@param phase 当前阶段。
 *  @param done 已处理字节。@param total 总字节。 */
void BootMenu_Progress(BootMenu *menu, BootPhase phase, uint32_t done, uint32_t total);

/** @brief 结束操作并显示结果。@param menu 界面状态。@param result 操作结果。 */
void BootMenu_Report(BootMenu *menu, BootResult result);

/** @brief 源像素到 Bootloader LCD 的调色板编号。@param pixel RGB565 像素。@return 8 位编号。 */
uint8_t BootColor_Index(uint16_t pixel);

/** @brief 查询显示或模拟用的调色板颜色。@param index 8 位编号。@return RGB888。 */
uint32_t BootColor_Rgb(uint8_t index);

#endif
