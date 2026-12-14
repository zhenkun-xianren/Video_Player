#ifndef LVGL_WIDGETS_TRACE_H
#define LVGL_WIDGETS_TRACE_H

#ifndef LVGL_WIDGETS_TRACE
#define LVGL_WIDGETS_TRACE 0
#endif

#if LVGL_WIDGETS_TRACE
#include <stddef.h>
#include <stdint.h>

#define LVW_BUCKET_MS 250U
#define LVW_BUCKETS 84U
#define LVW_PARTS 24U

enum
{
    LVW_HANDLER, LVW_REFRESH, LVW_LAYOUT, LVW_QUEUE,
    LVW_SYNC, LVW_DMA_WAIT, LVW_TOUCH, LVW_RASTER, LVW_TASK_BASE
};

typedef struct
{
    uint32_t frames;
    uint32_t prepare_us;
    uint32_t max_gap_us;
    uint32_t tab;
    int32_t scroll_y;
    uint32_t cycles[LVW_PARTS];
    uint32_t hits[LVW_PARTS];
} LvWidgetsSlice;

extern LvWidgetsSlice *g_lvgl_widgets_bucket;
uint32_t LvWidgets_Cycles(void);

#define LVW_BEGIN(span) \
    LvWidgetsSlice *const span##_bucket = g_lvgl_widgets_bucket; \
    const uint32_t span##_start = span##_bucket != NULL ? LvWidgets_Cycles() : 0U
#define LVW_END(span, part) do { \
    if (span##_bucket != NULL) { \
        span##_bucket->cycles[(part)] += LvWidgets_Cycles() - span##_start; \
        ++span##_bucket->hits[(part)]; \
    } \
} while (0)
#else
#define LVW_BEGIN(span) ((void)0)
#define LVW_END(span, part) ((void)0)
#endif

#endif
