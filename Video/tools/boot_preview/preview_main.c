
#include "app_voice.h"
#include "boot_menu.h"
#include "boot_return.h"
#include "port_voice_preview.h"

#include <wchar.h>

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <stdalign.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define WIDTH BOOT_MENU_WIDTH
#define HEIGHT BOOT_MENU_HEIGHT

static const BootImage s_images[] = {
    {.id = 1U, .version = 1U, .length = 0xe3a0U, .crc = 1U, .name = "视频播放"},
    {.id = 2U, .version = 1U, .length = 0x115720U, .crc = 2U, .name = "LVGL 演示"}
};
static const BootImage s_voice_image = {.id = BOOT_VOICE_ID, .version = 1U, .name = "语音转文字"};

static HWND s_window;
static uint32_t s_pixels[WIDTH * HEIGHT];
static uint32_t s_palette[256];
alignas(32) static uint8_t s_draw[WIDTH * 16 * sizeof(uint16_t)];
static BootMenu s_menu;
static lv_indev_t *s_pointer;
static lv_point_t s_point;
static bool s_pressed;
static bool s_in_app;
static bool s_in_mic_test;
static BootMicTestPage s_mic_test;
static BootReturn s_return_menu;
static uint16_t s_overlay[BOOT_RETURN_SIZE * BOOT_RETURN_SIZE];
static uint32_t s_composed[WIDTH * HEIGHT];
static uint32_t s_video_scene[WIDTH * HEIGHT];
static bool s_video_scene_ready;
static const BootImage *s_installed;
static const BootImage *s_job;
static uint32_t s_job_started;
static bool s_importing;
static AppVoice s_voice;
static VoiceDevice *s_voice_device;

/** @brief 把 LVGL 输出转换为板上调色板色。@param display 显示器。
 *  @param area 刷新区域。@param pixels RGB565 数据。 */
static void Flush(lv_display_t *display, const lv_area_t *area, uint8_t *pixels)
{
    uint32_t stride = lv_draw_buf_width_to_stride((uint32_t)lv_area_get_width(area), LV_COLOR_FORMAT_RGB565);
    for (int32_t y = area->y1; y <= area->y2; ++y)
    {
        const uint16_t *row = (const uint16_t *)(pixels + (uint32_t)(y - area->y1) * stride);
        for (int32_t x = area->x1; x <= area->x2; ++x)
            s_pixels[y * WIDTH + x] = s_palette[BootColor_Index(row[x - area->x1])];
    }
    if (s_window != NULL)
        InvalidateRect(s_window, NULL, FALSE);
    lv_display_flush_ready(display);
}

/** @brief 将鼠标状态转换成 LVGL 触屏输入。@param dev 输入设备。@param data 采样输出。 */
static void Input(lv_indev_t *dev, lv_indev_data_t *data)
{
    (void)dev;
    data->point = s_point;
    data->state = s_pressed ? LV_INDEV_STATE_PRESSED : LV_INDEV_STATE_RELEASED;
}

/** @brief 提供模拟器时基。@return 毫秒数，允许回绕。 */
static uint32_t Tick(void)
{
    return (uint32_t)GetTickCount();
}

/** @brief 进入与板端共用的程序菜单。 */
static void ShowMenu(void)
{
    lv_obj_clean(lv_screen_active());
    BootMenu_Init(&s_menu);
    BootMenu_Show(&s_menu, s_images, sizeof(s_images) / sizeof(s_images[0]), s_installed, true);
    s_in_app = false;
    s_in_mic_test = false;
    s_return_menu = (BootReturn){0};
}

/** @brief 从同一目录载入用户视频的预览帧。 */
static void LoadVideoScene(void)
{
    wchar_t path[MAX_PATH];
    DWORD length = GetModuleFileNameW(NULL, path, MAX_PATH);
    if (length == 0 || length >= MAX_PATH)
        return;
    wchar_t *base = wcsrchr(path, L'\\');
    static const wchar_t name[] = L"preview-video.bmp";
    if (base == NULL || (size_t)(base - path) + 1U + sizeof(name) / sizeof(name[0]) > MAX_PATH)
        return;
    memcpy(base + 1, name, sizeof(name));
    HBITMAP bitmap = LoadImageW(NULL, path, IMAGE_BITMAP, 0, 0, LR_LOADFROMFILE | LR_CREATEDIBSECTION);
    if (bitmap == NULL)
        return;

    BITMAP info;
    if (GetObjectW(bitmap, sizeof(info), &info) == sizeof(info) &&
        info.bmWidth == WIDTH && info.bmHeight == HEIGHT)
    {
        BITMAPINFO layout = {0};
        layout.bmiHeader.biSize = sizeof(layout.bmiHeader);
        layout.bmiHeader.biWidth = WIDTH;
        layout.bmiHeader.biHeight = -HEIGHT;
        layout.bmiHeader.biPlanes = 1;
        layout.bmiHeader.biBitCount = 32;
        HDC dc = GetDC(NULL);
        if (dc != NULL)
        {
            s_video_scene_ready = GetDIBits(dc, bitmap, 0, HEIGHT, s_video_scene, &layout, DIB_RGB_COLORS) == HEIGHT;
            ReleaseDC(NULL, dc);
        }
    }
    DeleteObject(bitmap);
}

/** @brief 将与实板相同的 ARGB4444 圆形菜单合成到预览画面。@return 本帧像素。 */
static const uint32_t *VisiblePixels(void)
{
    const uint32_t *base = s_in_app && s_video_scene_ready && s_installed->id == 1U ? s_video_scene : s_pixels;
    if (!s_in_app || s_return_menu.phase != BOOT_RETURN_OPEN)
        return base;
    memcpy(s_composed, base, sizeof(s_composed));
    for (uint32_t y = 0U; y < BOOT_RETURN_SIZE; ++y)
    {
        uint32_t *row = s_composed + (y + (uint32_t)s_return_menu.top) * WIDTH + (uint32_t)s_return_menu.left;
        for (uint32_t x = 0U; x < BOOT_RETURN_SIZE; ++x)
        {
            uint16_t pixel = s_overlay[y * BOOT_RETURN_SIZE + x];
            const uint32_t a = pixel >> 12;
            if (a == 0U)
                continue;
            const uint32_t dst = row[x];
            const uint32_t r = (((pixel >> 8) & 15U) * 17U * a + ((dst >> 16) & 255U) * (15U - a) + 7U) / 15U;
            const uint32_t g = (((pixel >> 4) & 15U) * 17U * a + ((dst >> 8) & 255U) * (15U - a) + 7U) / 15U;
            const uint32_t b = ((pixel & 15U) * 17U * a + (dst & 255U) * (15U - a) + 7U) / 15U;
            row[x] = (r << 16) | (g << 8) | b;
        }
    }
    return s_composed;
}

/** @brief 用模拟应用页面验证返回路径。@param image 已选应用。 */
static void ShowApplication(const BootImage *image)
{
    s_in_app = true;
    if (image->id == BOOT_VOICE_ID)
    {
        AppVoice_Show(&s_voice, s_voice_device);
        return;
    }
    lv_obj_t *screen = lv_screen_active();
    lv_obj_clean(screen);
    lv_obj_set_style_bg_color(screen, lv_color_hex(0x161616), 0);
    lv_obj_t *title = lv_label_create(screen);
    lv_label_set_text(title, image->name);
    lv_obj_set_style_text_font(title, &boot_font_32, 0);
    lv_obj_set_style_text_color(title, lv_color_hex(0xf4f4f4), 0);
    lv_obj_align(title, LV_ALIGN_CENTER, 0, -22);

    lv_obj_t *hint = lv_label_create(screen);
    lv_label_set_text(hint, "Windows 模拟运行");
    lv_obj_set_style_text_font(hint, &boot_font_20, 0);
    lv_obj_set_style_text_color(hint, lv_color_hex(0xb0b0b0), 0);
    lv_obj_align(hint, LV_ALIGN_CENTER, 0, 30);

    s_return_menu = (BootReturn){0};
    if (s_window != NULL)
        InvalidateRect(s_window, NULL, FALSE);
}

/** @brief 处理一轮应用内手势。@param now 毫秒时基。 */
static void StepGesture(uint32_t now)
{
    BootReturnEvent event = BootReturn_Update(&s_return_menu, (int16_t)s_point.x, (int16_t)s_point.y,
                                             s_pressed, now, WIDTH, HEIGHT);
    if (event.repaint && s_return_menu.phase == BOOT_RETURN_OPEN)
        BootReturn_Draw(&s_return_menu, s_overlay, BOOT_RETURN_SIZE);
    if (event.action == BOOT_RETURN_MENU)
        ShowMenu();
    if (event.repaint && s_window != NULL)
        InvalidateRect(s_window, NULL, FALSE);
}

/** @brief 推进模拟装载或处理菜单交互。 */
static void Step(void)
{
    if (s_in_mic_test)
    {
        if (s_mic_test.return_requested)
            ShowMenu();
        return;
    }
    if (s_in_app)
    {
        if (s_installed->id == BOOT_VOICE_ID)
        {
            AppVoice_Poll(&s_voice);
            if (s_voice.back)
                ShowMenu();
        }
        else
            StepGesture(Tick());
        return;
    }

    BootMenuAction action = BootMenu_TakeAction(&s_menu);
    if (action.kind == BOOT_MENU_SELECT)
    {
        if (action.id == BOOT_MIC_TEST_ID)
        {
            s_in_mic_test = true;
            BootMenu_ShowMicTest(s_menu.screen, &s_mic_test);
            BootMenu_MicTestStatus(&s_mic_test, MIC_TEST_IDLE);
            return;
        }
        if (action.id == BOOT_VOICE_ID)
            s_job = &s_voice_image;
        for (size_t i = 0U; i < sizeof(s_images) / sizeof(s_images[0]); ++i)
            if (s_images[i].id == action.id)
                s_job = &s_images[i];
        s_job_started = Tick();
    }
    if (action.kind == BOOT_MENU_IMPORT)
    {
        s_importing = true;
        s_job_started = Tick();
    }

    uint32_t elapsed = Tick() - s_job_started;
    if (s_importing)
    {
        if (elapsed < 700U)
            BootMenu_Progress(&s_menu, BOOT_IMPORT, elapsed, 700U);
        else
        {
            s_importing = false;
            BootMenu_Report(&s_menu, BOOT_OK);
        }
    }
    if (s_job != NULL)
    {
        const uint32_t duration = s_job == s_installed ? 220U : (s_job->id == BOOT_VOICE_ID ? 400U : 1750U);
        if (elapsed >= duration)
        {
            s_installed = s_job;
            s_job = NULL;
            ShowApplication(s_installed);
        }
        else
        {
            BootPhase phase = elapsed < 310U ? BOOT_VERIFY : (elapsed < 680U ? BOOT_ERASE : BOOT_PROGRAM);
            BootMenu_Progress(&s_menu, phase, elapsed, duration);
        }
    }
}

/** @brief 输出由 LVGL 实际绘制的帧。@param path 保存路径。@return 写入成功。 */
static bool SaveBitmap(const wchar_t *path)
{
    BITMAPFILEHEADER file = {0};
    BITMAPINFOHEADER info = {0};
    file.bfType = 0x4d42;
    file.bfOffBits = sizeof(file) + sizeof(info);
    file.bfSize = file.bfOffBits + sizeof(s_pixels);
    info.biSize = sizeof(info);
    info.biWidth = WIDTH;
    info.biHeight = -HEIGHT;
    info.biPlanes = 1;
    info.biBitCount = 32;
    info.biCompression = BI_RGB;
    info.biSizeImage = sizeof(s_pixels);
    FILE *output = _wfopen(path, L"wb");
    if (output == NULL)
        return false;
    bool ok = fwrite(&file, sizeof(file), 1, output) == 1 &&
              fwrite(&info, sizeof(info), 1, output) == 1 &&
              fwrite(VisiblePixels(), sizeof(s_pixels), 1, output) == 1;
    return fclose(output) == 0 && ok;
}

/** @brief 将捕获帧存放到指定目录。@param dir 目录。@param name 文件名。@return 保存结果。 */
static bool Capture(const wchar_t *dir, const wchar_t *name)
{
    wchar_t path[MAX_PATH];
    if (swprintf(path, MAX_PATH, L"%ls\\%ls", dir, name) < 0)
        return false;
    lv_refr_now(NULL);
    return SaveBitmap(path);
}

/** @brief 通过 LVGL 输入接口注入一次点击。@param x 横坐标。@param y 纵坐标。 */
static void Click(int32_t x, int32_t y)
{
    s_point = (lv_point_t){x, y};
    s_pressed = true;
    lv_indev_read(s_pointer);
    s_pressed = false;
    lv_indev_read(s_pointer);
    Step();
}

/** @brief 以可复现的时间和坐标提交预览手势。@param x X 像素。@param y Y 像素。
 *  @param down 触点状态。@param ms 测试时间戳。 */
static void Touch(int32_t x, int32_t y, bool down, uint32_t ms)
{
    s_point = (lv_point_t){x, y};
    s_pressed = down;
    StepGesture(ms);
}

/** @brief 验证应用选取、返回菜单及长按手势。@param dir 截图目录。
 *  @return 进程状态码。 */
static int CheckPreview(const wchar_t *dir)
{
    if (!Capture(dir, L"boot-menu.bmp"))
        return 2;
    Click(680, 154);
    if (s_job == NULL || s_job->id != 1U)
        return 3;
    s_job_started -= 1100U;
    Step();
    if (!Capture(dir, L"boot-loading.bmp"))
        return 3;
    s_job_started -= 1000U;
    Step();
    if (!s_in_app || s_installed->id != 1U || s_return_menu.phase == BOOT_RETURN_OPEN ||
        !Capture(dir, L"radial-hidden.bmp"))
        return 4;

    Touch(395, 249, true, 1000);
    Touch(395, 249, true, 1499);
    if (s_return_menu.phase == BOOT_RETURN_OPEN)
        return 5;
    Touch(395, 249, true, 1500);
    if (s_return_menu.phase != BOOT_RETURN_OPEN || s_return_menu.highlight != BOOT_RETURN_NONE ||
        !Capture(dir, L"radial-open.bmp"))
        return 6;
    Touch(395, 196, true, 1530);
    if (s_return_menu.highlight != BOOT_RETURN_MENU || !Capture(dir, L"radial-return.bmp"))
        return 7;
    Touch(395, 196, false, 1550);
    if (s_in_app || !Capture(dir, L"boot-loaded.bmp"))
        return 8;
    Click(680, 200);
    if (s_job == NULL || s_job->id != 2U)
        return 9;
    s_job_started -= 2000U;
    Step();
    Touch(784, 465, true, 2200);
    Touch(784, 465, true, 2700);
    if (s_return_menu.phase != BOOT_RETURN_OPEN || s_return_menu.highlight != BOOT_RETURN_NONE ||
        s_return_menu.left != WIDTH - BOOT_RETURN_SIZE || s_return_menu.top != HEIGHT - BOOT_RETURN_SIZE ||
        !Capture(dir, L"radial-edge.bmp"))
        return 10;
    Touch(703, 439, true, 2720);
    if (s_return_menu.highlight != BOOT_RETURN_CONTINUE)
        return 11;
    Touch(703, 439, false, 2740);
    if (!s_in_app || s_return_menu.phase == BOOT_RETURN_OPEN)
        return 12;

    Touch(395, 249, true, 3300);
    Touch(425, 249, true, 3430);
    Touch(425, 249, true, 3900);
    if (s_return_menu.phase == BOOT_RETURN_OPEN)
        return 13;
    Touch(425, 249, false, 3920);
    Touch(395, 249, true, 4300);
    Touch(395, 249, true, 4800);
    Touch(395, 196, true, 4820);
    Touch(395, 196, false, 4840);
    if (s_in_app)
        return 14;
    lv_refr_now(NULL);
    Click(680, 329);
    if (!s_in_mic_test || !Capture(dir, L"mic-test.bmp"))
        return 15;
    Click(130, 429);
    return s_in_mic_test ? 16 : 0;
}

/** @brief 运行实际识别服务驱动的语音界面。@param dir 截图目录。@return 验证进程状态。 */
static int CheckVoice(const wchar_t *dir)
{
    lv_refr_now(NULL);
    Click(680, 265);
    if (s_job == NULL || s_job->id != BOOT_VOICE_ID)
        return 20;
    s_job_started -= 600U;
    Step();
    if (!s_in_app || !Capture(dir, L"voice-idle.bmp"))
        return 21;

    s_point = (lv_point_t){400, 403};
    s_pressed = true;
    lv_indev_read(s_pointer);
    uint32_t start = Tick();
    while (Tick() - start < 5900U && s_voice.state == APP_VOICE_RECORDING)
    {
        Step();
        lv_timer_handler();
        Sleep(8);
    }
    if (s_voice.state != APP_VOICE_RECORDING || !*lv_label_get_text(s_voice.output) ||
        !Capture(dir, L"voice-listening.bmp"))
        return 22;

    s_pressed = false;
    lv_indev_read(s_pointer);
    start = Tick();
    while (Tick() - start < 12000U && s_voice.state == APP_VOICE_REVIEW)
    {
        Step();
        lv_timer_handler();
        Sleep(8);
    }
    if (s_voice.state != APP_VOICE_FINAL || !strstr(lv_label_get_text(s_voice.output), "早上9点至下午5点") ||
        !Capture(dir, L"voice-result.bmp"))
        return 23;
    Click(54, 46);
    return s_in_app ? 24 : 0;
}

/** @brief 接收窗口绘制及鼠标输入。@param window 窗口。@param message 消息号。
 *  @param wparam 消息参数。@param lparam 消息参数。@return Win32 处理结果。 */
static LRESULT CALLBACK WindowProc(HWND window, UINT message, WPARAM wparam, LPARAM lparam)
{
    switch (message)
    {
    case WM_LBUTTONDOWN:
        s_pressed = true;
        SetCapture(window);
        break;
    case WM_LBUTTONUP:
        s_pressed = false;
        ReleaseCapture();
        break;
    case WM_CAPTURECHANGED:
        s_pressed = false;
        return 0;
    case WM_MOUSEMOVE:
        break;
    case WM_PAINT:
    {
        PAINTSTRUCT paint;
        HDC dc = BeginPaint(window, &paint);
        BITMAPINFO bitmap = {0};
        bitmap.bmiHeader.biSize = sizeof(bitmap.bmiHeader);
        bitmap.bmiHeader.biWidth = WIDTH;
        bitmap.bmiHeader.biHeight = -HEIGHT;
        bitmap.bmiHeader.biPlanes = 1;
        bitmap.bmiHeader.biBitCount = 32;
        StretchDIBits(dc, 0, 0, WIDTH, HEIGHT, 0, 0, WIDTH, HEIGHT,
                      VisiblePixels(), &bitmap, DIB_RGB_COLORS, SRCCOPY);
        EndPaint(window, &paint);
        return 0;
    }
    case WM_DESTROY:
        if (s_in_app && s_installed->id == BOOT_VOICE_ID)
            AppVoice_Close(&s_voice);
        PostQuitMessage(0);
        return 0;
    default:
        return DefWindowProcW(window, message, wparam, lparam);
    }
    s_point.x = (int16_t)LOWORD(lparam);
    s_point.y = (int16_t)HIWORD(lparam);
    if (s_pointer != NULL)
        lv_indev_read(s_pointer);
    return 0;
}

/** @brief 启动桌面预览或捕获交互截图。@param argc 参数数。@param argv 参数。
 *  @return 进程状态码。 */
int main(int argc, char **argv)
{
    for (uint32_t i = 0U; i < 256U; ++i)
        s_palette[i] = BootColor_Rgb((uint8_t)i);
    LoadVideoScene();
    lv_init();
    lv_tick_set_cb(Tick);
    lv_display_t *display = lv_display_create(WIDTH, HEIGHT);
    lv_display_set_color_format(display, LV_COLOR_FORMAT_RGB565);
    lv_display_set_buffers(display, s_draw, NULL, sizeof(s_draw), LV_DISPLAY_RENDER_MODE_PARTIAL);
    lv_display_set_flush_cb(display, Flush);
    s_pointer = lv_indev_create();
    lv_indev_set_type(s_pointer, LV_INDEV_TYPE_POINTER);
    lv_indev_set_read_cb(s_pointer, Input);
    const bool voice_capture = argc >= 3 && strcmp(argv[1], "--capture-voice") == 0;
    unsigned long port = voice_capture && argc == 4 ? strtoul(argv[3], NULL, 10) : VOICE_PORT;
    if (port == 0U || port > UINT16_MAX)
        return 1;
    s_voice_device = PortVoicePreview_Bind((uint16_t)port);
    ShowMenu();
    if (voice_capture || (argc == 3 && strcmp(argv[1], "--capture") == 0))
    {
        wchar_t path[MAX_PATH];
        if (MultiByteToWideChar(CP_ACP, 0, argv[2], -1, path, MAX_PATH) == 0)
            return 1;
        return voice_capture ? CheckVoice(path) : CheckPreview(path);
    }

    SetProcessDPIAware();
    HINSTANCE instance = GetModuleHandleW(NULL);
    const wchar_t class_name[] = L"VideoBootPreview";
    WNDCLASSW cls = {0};
    cls.hInstance = instance;
    cls.lpfnWndProc = WindowProc;
    cls.hCursor = LoadCursorW(NULL, IDC_ARROW);
    cls.lpszClassName = class_name;
    if (!RegisterClassW(&cls))
        return 1;
    DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX;
    RECT size = {0, 0, WIDTH, HEIGHT};
    AdjustWindowRect(&size, style, FALSE);
    s_window = CreateWindowW(class_name, L"程序启动器 · LVGL 本地预览", style, CW_USEDEFAULT, CW_USEDEFAULT,
                            size.right - size.left, size.bottom - size.top, NULL, NULL, instance, NULL);
    if (s_window == NULL)
        return 1;
    ShowWindow(s_window, SW_SHOWNORMAL);

    for (;;)
    {
        MSG message;
        while (PeekMessageW(&message, NULL, 0, 0, PM_REMOVE))
        {
            if (message.message == WM_QUIT)
                return 0;
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
        Step();
        lv_timer_handler();
        Sleep(8);
    }
}
