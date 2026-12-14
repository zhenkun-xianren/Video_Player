
cmake_minimum_required(VERSION 3.16)
project(VideoBootPreview LANGUAGES C)
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(ROOT "${CMAKE_CURRENT_LIST_DIR}/../..")
set(LVGL "${ROOT}/Middleware/lvgl")
file(GLOB_RECURSE lvgl_sources CONFIGURE_DEPENDS "${LVGL}/src/*.c")
list(FILTER lvgl_sources EXCLUDE REGEX "/(drivers|libs|draw/(dma2d|eve|nanovg|opengles|p2d|renesas|sdl|vg_lite))/")
add_executable(VideoBootPreview WIN32
    preview_main.c
    port_voice_preview.c
    "${ROOT}/APP/src/app_voice.c"
    "${ROOT}/APP/src/voice_font_20.c"
    "${ROOT}/APP/src/boot_menu.c"
    "${ROOT}/APP/src/boot_return.c"
    "${ROOT}/APP/src/boot_palette.c"
    "${ROOT}/APP/src/boot_font_20.c"
    "${ROOT}/APP/src/boot_font_32.c"
    "${ROOT}/Device/src/boot_image.c"
    "${ROOT}/Device/src/voice_wire.c"
    "${ROOT}/Device/src/dev_voice.c"
    "${ROOT}/Device/shared/dev_device/dev_device.c"
    ${lvgl_sources})
target_include_directories(VideoBootPreview PRIVATE
    "${LVGL}" "${LVGL}/include" "${ROOT}/APP/inc" "${ROOT}/Device/inc" "${ROOT}/Inc"
    "${ROOT}/Device/shared/dev_device")
target_compile_definitions(VideoBootPreview PRIVATE LV_CONF_PATH=\"lv_conf_boot.h\" UNICODE _UNICODE)
target_link_libraries(VideoBootPreview PRIVATE gdi32 user32 ws2_32)
if(MINGW)
    target_link_options(VideoBootPreview PRIVATE -static)
endif()
