#ifndef LV_CONF_H
#define LV_CONF_H

#if defined(VIDEO_BOOTLOADER)
#include "lv_conf_boot.h"
#else
/* This target builds LVGL from source, without the LVGL CMSIS pack. */
#ifdef _RTE_
#undef _RTE_
#endif
/* Arm Compiler 6.9 uses the legacy compiler branch in LVGL TLSF. */
#if defined(__clang__) && defined(__ARMCC_VERSION)
#define __clz(value) ((value) == 0U ? 32 : __builtin_clz((unsigned int)(value)))
#endif

#define LV_COLOR_FORMAT_DEFAULT LV_COLOR_FORMAT_RGB565
#ifndef LV_MEM_SIZE
#define LV_MEM_SIZE (288U * 1024U)
#endif
#define LV_DRAW_LAYER_SIMPLE_BUF_SIZE (64U * 1024U)
#define LV_USE_CHECK_ARG 0
#define LV_DEF_REFR_PERIOD 1
#define LV_DRAW_BUF_STRIDE_ALIGN 4
#define LV_DRAW_BUF_ALIGN 32
#define LV_USE_OS LV_OS_NONE

/* 保留官方 Benchmark 的所有绘制场景和总结计数。 */
#define LV_USE_SYSMON 1
#define LV_USE_PERF_MONITOR 1
#define LV_USE_DEMO_BENCHMARK 1
#define LV_DEMO_BENCHMARK_ALIGNED_FONTS 1
#define LV_USE_DEMO_WIDGETS 1
#define LV_BUILD_DEMOS 1
#define LV_BUILD_EXAMPLES 0
#define LV_FONT_MONTSERRAT_14 1
#define LV_FONT_MONTSERRAT_16 1
#define LV_FONT_MONTSERRAT_18 1
#define LV_FONT_MONTSERRAT_20 1
#define LV_FONT_MONTSERRAT_24 1
#define LV_FONT_MONTSERRAT_26 1

#endif /* VIDEO_BOOTLOADER */
#endif
