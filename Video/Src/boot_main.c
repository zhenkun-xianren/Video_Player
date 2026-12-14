
#include "boot_menu.h"
#include "boot_store.h"
#include "bsp_app_flash.h"
#include "bsp_boot.h"
#include "bsp_lcd.h"
#include "bsp_nor.h"
#include "bsp_sd_slot.h"
#include "bsp_touch.h"
#include "dev_board_io_impl.h"
#include "device_touch_impl.h"
#include "player_file_impl.h"
#include "port_sd_card.h"
#include "port_video_devices.h"
#include "stm32h7xx.h"

#include <stdalign.h>

#if defined(VIDEO_VOICE_APPLICATION)
#include "app_voice.h"
#include "app_chat.h"
static bool s_chat;
#include "bsp_audio.h"
#include "bsp_mic_stream.h"
#include "bsp_sdram.h"
#include "bsp_voice_bus.h"
#include "port_voice_board.h"

#define VOICE_RECORD_SAMPLES ((VOICE_LIMIT_MS + 40U) * VOICE_RATE / 1000U)
_Static_assert(VOICE_RECORD_SAMPLES * sizeof(uint16_t) <= BSP_SDRAM_SIZE_BYTES, "Voice SDRAM allocation");

static const VoiceBoardOps s_voice_io = {
    .tick_ms = BspBoot_TickMs,
    .mic_start = BspMicStream_Start,
    .mic_stop = BspMicStream_Stop,
    .mic_available = BspMicStream_Available,
    .mic_peek = BspMicStream_Peek,
    .mic_read = BspMicStream_Read,
    .bus_init = BspVoiceBus_Init,
    .bus_ready = BspVoiceBus_Ready,
    .bus_exchange = BspVoiceBus_Exchange,
    .mic_recording = BspMicStream_Recording,
};
static const PortAudioOps s_voice_audio = {
    .stream_start = BspAudio_StreamStart,
    .stream_begin = BspAudio_StreamBegin,
    .stream_free = BspAudio_StreamFree,
    .stream_buffered = BspAudio_StreamBuffered,
    .stream_write = BspAudio_StreamWrite,
    .stream_end = BspAudio_StreamEnd,
    .stream_frames = BspAudio_StreamFrames,
    .stream_error = BspAudio_StreamError,
    .stream_stop = BspAudio_StreamStop,
};
static AppVoice s_voice;
static PortVoiceBoard s_voice_port;
#else
#include "mic_test_board.h"

static const PortNorOps s_nor_ops = {
    .initialize = BspNor_Init,
    .identify = BspNor_Identify,
    .is_sector_writable = BspNor_IsSectorWritable,
    .read_word = BspNor_ReadWord,
    .program_page = BspNor_ProgramPage,
    .erase_sector = BspNor_EraseSector,
};
static PortSdCard s_card;
static BootStore s_store;
static BootMenu s_menu;
#endif

static const PortTouchBus s_touch_bus = {.initialize = BspTouch_Init, .transfer = BspTouch_Transfer};
alignas(64) static uint8_t s_pixels[BOOT_MENU_WIDTH * BOOT_MENU_HEIGHT] __attribute__((section(".bss.boot_l8")));
alignas(32) static uint8_t s_draw[BOOT_MENU_WIDTH * 16U * sizeof(uint16_t)]
    __attribute__((section(".bss.boot_strip")));
static uint32_t s_palette[256];
static lv_indev_t *s_input;

/** @brief 刷新片内 L8 帧缓冲，让 LTDC 直接从 AXI SRAM 扫描。
 *  @param display LVGL 显示端。@param area 局部刷新矩形。@param pixels RGB565 像素。 */
static void Flush(lv_display_t *display, const lv_area_t *area, uint8_t *pixels)
{
#if defined(VIDEO_VOICE_APPLICATION)
    if (s_chat)
    {
        AppChat_Flush(area, pixels);
        lv_display_flush_ready(display);
        return;
    }
#endif
    uint32_t stride = lv_draw_buf_width_to_stride((uint32_t)lv_area_get_width(area), LV_COLOR_FORMAT_RGB565);
    for (int32_t y = area->y1; y <= area->y2; ++y)
    {
        const uint16_t *source = (const uint16_t *)(pixels + (uint32_t)(y - area->y1) * stride);
        uint8_t *dest = &s_pixels[y * BOOT_MENU_WIDTH + area->x1];
        for (int32_t x = area->x1; x <= area->x2; ++x)
            *dest++ = BootColor_Index(*source++);
    }
    __DMB();
    lv_display_flush_ready(display);
}

/** @brief 将板载单指触摸接成 LVGL 输入。@param input LVGL 输入。@param data 采样结果。 */
static void Touch(lv_indev_t *input, lv_indev_data_t *data)
{
    TouchDevice *device = lv_indev_get_user_data(input);
    TouchPoint point = DevTouch_Read(device);
    data->point = (lv_point_t){point.x, point.y};
    data->state = point.down ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
}

/** @brief 初始化片内帧缓冲、LVGL 和触摸。@return LCD 和触摸均可用为 true。 */
static bool InitDisplay(void)
{
    for (uint32_t i = 0U; i < 256U; ++i)
        s_palette[i] = BootColor_Rgb((uint8_t)i);

    const uint8_t background = BootColor_Index(0x1082U);
    for (uint32_t i = 0U; i < sizeof(s_pixels); ++i)
        s_pixels[i] = background;
    if (BspLcd_Init(s_pixels, s_palette, 256U) != BSP_LCD_OK)
        return false;

    lv_init();
    lv_tick_set_cb(BspBoot_TickMs);
    lv_display_t *display = lv_display_create(BOOT_MENU_WIDTH, BOOT_MENU_HEIGHT);
    if (display == NULL)
        return false;
    lv_display_set_color_format(display, LV_COLOR_FORMAT_RGB565);
    lv_display_set_buffers(display, s_draw, NULL, sizeof(s_draw), LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(display, Flush);

    TouchDevice *touch = PortTouch_Bind(&s_touch_bus);
    if (DevTouch_Init(touch, BOOT_MENU_WIDTH, BOOT_MENU_HEIGHT) == TOUCH_ONLINE)
    {
        s_input = lv_indev_create();
        if (s_input != NULL)
        {
            lv_indev_set_type(s_input, LV_INDEV_TYPE_POINTER);
            lv_indev_set_user_data(s_input, touch);
            lv_indev_set_read_cb(s_input, Touch);
        }
    }

    return true;
}

#if defined(VIDEO_VOICE_APPLICATION)
/** @brief 独立语音应用入口，装配录音后端并保持显示和通信调度。@return 持续运行。 */
int main(void)
{
    BspBootResult board = BspBoot_Init();
    if (board != BSP_BOOT_OK)
        BspBoot_Fail(board);
    if (!InitDisplay() || s_input == NULL)
        BspBoot_Fail(BSP_BOOT_ASSEMBLY);
    RCC->APB4ENR |= RCC_APB4ENR_RTCAPBEN;
    (void)RCC->APB4ENR;
    uint32_t mode = RTC->BKP29R;
    if (mode == BOOT_CHAT_MAGIC || mode == BOOT_CHAT_CHECK || mode == BOOT_CHAT_EXPORT)
        AppChat_Run(s_pixels, &s_chat, mode);
    if (BspSdram_Init() == BSP_SDRAM_OK)
        (void)BspMicStream_Bind((uint16_t *)(uintptr_t)BSP_SDRAM_BASE_ADDRESS, VOICE_RECORD_SAMPLES);
    AudioDevice *speaker = PortAudio_Bind(&s_voice_audio);
    if (!DevAudio_Init(speaker))
        speaker = NULL;
    AppVoice_Show(&s_voice, PortVoiceBoard_Bind(&s_voice_port, &s_voice_io, speaker));
    for (;;)
    {
        lv_timer_handler();
        AppVoice_Poll(&s_voice);
        PortVoiceBoard_Probe(&s_voice_port);
        PortVoiceBoard_ServicePlayback(&s_voice_port);
        if (s_voice.back)
            BspBoot_ReturnToMenu();
        BspBoot_Idle();
    }
}
#else
/** @brief 在启动器中运行上位机录音测试，返回时复位并重新装配 NOR。 */
static void RunMicTest(void)
{
    BootMicTestPage page;
    BootMenu_ShowMicTest(lv_screen_active(), &page);
    MicTestState state = MicTestBoard_Poll();
    BootMenu_MicTestStatus(&page, state);
    for (;;)
    {
        lv_timer_handler();
        const MicTestState next = MicTestBoard_Poll();
        if (next != state)
        {
            state = next;
            BootMenu_MicTestStatus(&page, state);
        }
        if (page.return_requested)
        {
            page.return_requested = false;
            if (state == MIC_TEST_IDLE || state == MIC_TEST_UNAVAILABLE)
                BspBoot_ReturnToMenu();
        }
        BspBoot_Idle();
    }
}

/** @brief 用当前 NOR 目录和片内记录刷新卡片。 */
static void ShowCatalog(void)
{
    BootImage images[BOOT_LIBRARY_ENTRIES];
    uint32_t count = 0U;
    for (uint32_t i = 0U; i < s_store.count; ++i)
    {
        const BootRecord *record = &s_store.records[i];
        if (BootStore_Find(&s_store, record->image.id) == record)
            images[count++] = record->image;
    }
    BootImage installed;
    bool has_installed = BspAppFlash_Installed(&installed);
    BootMenu_Show(&s_menu, images, count, has_installed ? &installed : NULL, s_store.online);
}

/** @brief 更新当前装载阶段和进度。@param context 菜单状态。
 *  @param phase 当前阶段。@param done 已处理字节。@param total 总字节。 */
static void Progress(void *context, BootPhase phase, uint32_t done, uint32_t total)
{
    BootMenu_Progress(context, phase, done, total);
    lv_timer_handler();
    lv_refr_now(NULL);
}

/** @brief 重新挂载 SD 卡并导入 BOOT 目录内的程序包。@return 导入结果。 */
static BootResult Import(void)
{
    if (!s_store.online)
        return BOOT_NO_NOR;
    PlayerFile *media = PortPlayerFile_Bind(PortSdCard_Bind(&s_card, BspSdSlot_Bus()));
    if (DevPlayerFile_Init(media) != 0U)
        return BOOT_NO_SD;
    static const char *const files[] = {"0:/BOOT/VIDEO.VAP", "0:/BOOT/LVGL.VAP", "0:/BOOT/APP.VAP"};
    BootResult result = BOOT_NO_PACKAGE;
    for (uint32_t i = 0U; i < sizeof(files) / sizeof(files[0]); ++i)
    {
        uint32_t size;
        if (DevPlayerFile_Open(media, files[i], &size) != 0U)
        {
            if (!DevPlayerFile_NotFound(media))
                return BOOT_IO;
            continue;
        }

        BootSource file = {DevPlayerFile_ReadAt, media, 0U};
        result = BootStore_Import(&s_store, &file, size, Progress, &s_menu);
        DevPlayerFile_Close(media);
        if (result != BOOT_OK)
            return result;
    }
    return result;
}

/** @brief 校验并启动先前装入的语音镜像。@param installed 已安装描述。
 *  @param otherwise 无可用镜像时报告的错误。@return 失败原因，成功时复位。 */
static bool s_chat_launch;
static BootResult LaunchInstalledVoice(const BootImage *installed, BootResult otherwise)
{
    if (installed->id != BOOT_VOICE_ID || (s_chat_launch && installed->version < BOOT_CHAT_VERSION))
        return otherwise;
    BootResult result = BspAppFlash_Verify(installed, Progress, &s_menu);
    if (result != BOOT_OK)
        return result;
    (void)BspAppFlash_RequestLaunch();
    return BOOT_FLASH_ERROR;
}

/** @brief 将 SD 上的 VOICE.VAP 校验后直装到片内应用区。@return 失败原因，成功时复位。 */
static BootResult LaunchVoice(void)
{
    BootImage installed = {0};
    if (!BspAppFlash_Installed(&installed))
        installed.id = 0U;
    PlayerFile *media = PortPlayerFile_Bind(PortSdCard_Bind(&s_card, BspSdSlot_Bus()));
    if (DevPlayerFile_Init(media) != 0U)
        return LaunchInstalledVoice(&installed, BOOT_NO_SD);

    uint32_t size;
    if (DevPlayerFile_Open(media, "0:/BOOT/VOICE.VAP", &size) != 0U)
    {
        BootResult unavailable = DevPlayerFile_NotFound(media) ? BOOT_NO_PACKAGE : BOOT_IO;
        return LaunchInstalledVoice(&installed, unavailable);
    }

    uint8_t header[BOOT_PACKAGE_HEADER];
    BootImage image;
    if (size < sizeof(header) || !DevPlayerFile_ReadAt(media, 0U, header, sizeof(header)) ||
        !BootImage_Decode(header, &image) || image.id != BOOT_VOICE_ID ||
        image.length != size - sizeof(header))
    {
        DevPlayerFile_Close(media);
        return BOOT_PACKAGE;
    }

    if ((s_chat_launch && image.version < BOOT_CHAT_VERSION) ||
        (installed.id == image.id && installed.version > image.version))
    {
        DevPlayerFile_Close(media);
        return LaunchInstalledVoice(&installed, BOOT_VERSION);
    }

    BootResult result = BOOT_OK;
    if (!BootImage_Same(&installed, &image) || BspAppFlash_Verify(&image, Progress, &s_menu) != BOOT_OK)
    {
        const BootSource source = {DevPlayerFile_ReadAt, media, BOOT_PACKAGE_HEADER};
        result = BootImage_Verify(&source, &image, BOOT_VERIFY, Progress, &s_menu);
        if (result == BOOT_OK)
            result = BspAppFlash_Install(&source, &image, Progress, &s_menu);
    }
    DevPlayerFile_Close(media);
    if (result != BOOT_OK)
        return result;
    (void)BspAppFlash_RequestLaunch();
    return BOOT_FLASH_ERROR;
}

/** @brief 校验用户选中的镜像，需要时写片内，再请求一次启动。
 *  @param id 目录程序号。@return 失败原因。 */
static BootResult Launch(uint32_t id)
{
    if (id == BOOT_MIC_TEST_ID)
    {
        (void)BspAppFlash_RequestBuiltin();
        return BOOT_FLASH_ERROR;
    }
    s_chat_launch = id == BOOT_CHAT_ID;
    BspAppFlash_ChatMode(s_chat_launch);
    if (id == BOOT_VOICE_ID || s_chat_launch)
        return LaunchVoice();
    const BootRecord *record = BootStore_Find(&s_store, id);
    if (record == NULL)
        return BOOT_PACKAGE;

    const BootImage *image = &record->image;
    BootImage installed;
    if (!BspAppFlash_Installed(&installed) || !BootImage_Same(&installed, image) ||
        BspAppFlash_Verify(image, Progress, &s_menu) != BOOT_OK)
    {
        const BootSource source = BootStore_Source(&s_store, record);
        BootResult result = BootImage_Verify(&source, image, BOOT_VERIFY, Progress, &s_menu);
        if (result != BOOT_OK)
            return result;
        result = BspAppFlash_Install(&source, image, Progress, &s_menu);
        if (result != BOOT_OK)
            return result;
    }
    (void)BspAppFlash_RequestLaunch();
    return BOOT_FLASH_ERROR;
}

/** @brief Bootloader 固件入口，负责选择镜像或运行触屏菜单。@return 持续运行。 */
int main(void)
{
    BspAppFlash_Init();
    const bool mic_test = BspAppFlash_TryLaunch();

    BspBootResult board = BspBoot_Init();
    if (board != BSP_BOOT_OK)
        BspBoot_Fail(board);
    if (mic_test)
        MicTestBoard_Init(true);
    if (!InitDisplay())
        BspBoot_Fail(BSP_BOOT_ASSEMBLY);
    if (mic_test)
        RunMicTest();
    BootMenu_Init(&s_menu);

    BootResult storage = BootStore_Init(&s_store, PortNor_Bind(&s_nor_ops));
    ShowCatalog();
    if (storage != BOOT_OK || s_input == NULL)
        BootMenu_Report(&s_menu, storage == BOOT_OK ? BOOT_IO : storage);

    for (;;)
    {
        lv_timer_handler();
        BootMenuAction action = BootMenu_TakeAction(&s_menu);
        if (action.kind != BOOT_MENU_NONE)
        {
            Progress(&s_menu, BOOT_VERIFY, 0U, 1U);
            BootResult result = action.kind == BOOT_MENU_IMPORT ? Import() : Launch(action.id);
            ShowCatalog();
            lv_indev_wait_release(s_input);
            BootMenu_Report(&s_menu, result);
        }
        BspBoot_Idle();
    }
}
#endif
