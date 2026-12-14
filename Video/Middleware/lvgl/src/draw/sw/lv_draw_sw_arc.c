/**
 * @file lv_draw_sw_arc.c
 *
 */

/*********************
 *      INCLUDES
 *********************/
#include "../lv_draw_private.h"
#include "lvgl_lcd_tuning.h"
#if LVGL_ARC_MASK_CACHE
#include "bsp_sdram.h"
#endif

#if LV_USE_DRAW_SW
#if LV_DRAW_SW_COMPLEX

#include "../../misc/lv_area_private.h"
#include "lv_draw_sw_mask_private.h"
#include "blend/lv_draw_sw_blend_private.h"
#include "../../image/lv_image_decoder_private.h"
#include "lv_draw_sw.h"


static void add_circle(const lv_opa_t * circle_mask, const lv_area_t * blend_area, const lv_area_t * circle_area,
                       lv_opa_t * mask_buf,  int32_t width);
static void get_rounded_area(int16_t angle, int32_t radius, uint8_t thickness, lv_area_t * res_area);

#if LVGL_ARC_BATCH && LV_USE_OS == LV_OS_NONE && LV_DRAW_SW_DRAW_UNIT_CNT == 1
#define ARC_BATCH_ENABLED 1
#define ARC_BATCH_MASK_BYTES (24U * 1024U)
__attribute__((aligned(32), section(".bss.lvgl_arc_mask")))
static union {
    lv_opa_t mask[ARC_BATCH_MASK_BYTES];
    uint32_t runs[ARC_BATCH_MASK_BYTES / sizeof(uint32_t)];
} arc_batch_buffer;

#define CAP_MASK_SLOTS 4U
#define CAP_MASK_WIDTH 32U
__attribute__((aligned(32), section(".bss.lvgl_arc_mask")))
static lv_opa_t cap_masks[CAP_MASK_SLOTS][CAP_MASK_WIDTH * CAP_MASK_WIDTH];
static uint8_t cap_width[CAP_MASK_SLOTS];

#endif

static inline lv_opa_t * allocate_circle_mask(const lv_draw_arc_dsc_t * dsc, int32_t start_angle, int32_t  end_angle,
                                              uint32_t width, lv_area_t * out_round_area_1, lv_area_t * out_round_area_2,
                                              bool * owned);

/*********************
 *      DEFINES
 *********************/

/**********************
 *      TYPEDEFS
 **********************/

/**********************
 *  STATIC PROTOTYPES
 **********************/

/**********************
 *  STATIC VARIABLES
 **********************/

/**********************
 *      MACROS
 **********************/

/**********************
 *   GLOBAL FUNCTIONS
 **********************/

static lv_draw_sw_mask_res_t apply_arc_row(void *masks[], lv_opa_t *buffer,
                                           const lv_area_t *row, int32_t row_width,
                                           const lv_opa_t *circle, const lv_area_t *round1,
                                           const lv_area_t *round2, int32_t stroke_width)
{
    lv_draw_sw_mask_res_t res = lv_draw_sw_mask_apply(masks, buffer, row->x1, row->y1, row_width);
    if(circle != NULL) {
        if(row->y1 >= round1->y1 && row->y1 <= round1->y2) {
            if(res == LV_DRAW_SW_MASK_RES_TRANSP) {
                lv_memzero(buffer, row_width);
                res = LV_DRAW_SW_MASK_RES_CHANGED;
            }
            add_circle(circle, row, round1, buffer, stroke_width);
        }
        if(row->y1 >= round2->y1 && row->y1 <= round2->y2) {
            if(res == LV_DRAW_SW_MASK_RES_TRANSP) {
                lv_memzero(buffer, row_width);
                res = LV_DRAW_SW_MASK_RES_CHANGED;
            }
            add_circle(circle, row, round2, buffer, stroke_width);
        }
    }
    return res;
}

#if ARC_BATCH_ENABLED && LVGL_ARC_MASK_CACHE
#define ARC_CACHE_SLOTS 24U
#define ARC_CACHE_SLOT_BYTES (32U * 1024U)
#define ARC_CACHE_MAX_ROWS 512U
#define ARC_CACHE_MIN_PIXELS 4096U
#define ARC_RUN_COORD_BITS 10U
#define ARC_RUN_COORD_MAX ((1U << ARC_RUN_COORD_BITS) - 1U)
#define ARC_RUN_ALPHA_SHIFT (2U * ARC_RUN_COORD_BITS)

typedef struct {
    uint32_t rows[ARC_CACHE_MAX_ROWS];
    uint32_t runs[ARC_CACHE_SLOT_BYTES / sizeof(uint32_t) - ARC_CACHE_MAX_ROWS];
} arc_run_buffer_t;

_Static_assert(sizeof(arc_run_buffer_t) == ARC_CACHE_SLOT_BYTES, "Arc slot size mismatch");
_Static_assert(ARC_CACHE_SLOTS * ARC_CACHE_SLOT_BYTES <= LVGL_ARC_MASK_BYTES, "ARC cache exceeds SDRAM reservation");

typedef struct {
    lv_value_precise_t start;
    lv_value_precise_t end;
    uint16_t radius;
    uint16_t width;
    int32_t clip_left;
    uint32_t clip_width;
    bool rounded;
    bool overflow;
    uint16_t next_run;
    uint32_t use;
    uint32_t ready[ARC_CACHE_MAX_ROWS / 32U];
} arc_mask_entry_t;

static arc_mask_entry_t arc_masks[ARC_CACHE_SLOTS];
static uint32_t arc_cache_use;
volatile uint32_t g_lvgl_arc_cache_rejects;

static arc_mask_entry_t *arc_find_mask(const lv_draw_arc_dsc_t *dsc, int32_t left, uint32_t width)
{
    const uint32_t now = ++arc_cache_use;
    arc_mask_entry_t *oldest = &arc_masks[0];
    for(uint32_t i = 0U; i < ARC_CACHE_SLOTS; ++i) {
        arc_mask_entry_t *one = &arc_masks[i];
        if(one->use != 0U && one->radius == dsc->radius && one->width == dsc->width &&
           one->start == dsc->start_angle && one->end == dsc->end_angle && one->rounded == dsc->rounded &&
           one->clip_left == left && one->clip_width == width) {
            one->use = now;
            return one;
        }
        if(one->use == 0U || (oldest->use != 0U && now - one->use > now - oldest->use)) oldest = one;
    }

    oldest->start = dsc->start_angle;
    oldest->end = dsc->end_angle;
    oldest->radius = dsc->radius;
    oldest->width = dsc->width;
    oldest->rounded = dsc->rounded;
    oldest->clip_left = left;
    oldest->clip_width = width;
    oldest->use = now;
    oldest->next_run = 0U;
    oldest->overflow = false;
    lv_memzero(oldest->ready, sizeof(oldest->ready));
    return oldest;
}

static bool arc_mask_row_ready(const arc_mask_entry_t *entry, uint32_t y)
{
    return (entry->ready[y / 32U] & (1U << (y % 32U))) != 0U;
}

/* Retain only runs that affect a pixel. Internal gaps and the outside of
   the annulus use no bandwidth when blending cached rows. */
static bool store_arc_runs(arc_run_buffer_t * buffer, arc_mask_entry_t * entry, uint32_t y,
                           const lv_opa_t * mask, uint32_t width)
{
    const uint32_t first = entry->next_run;
    uint32_t next = first;
    uint32_t x = 0U;
    while(x < width) {
        const uint32_t start = x;
        const uint32_t alpha = mask[x++];
        const uint32_t repeated = alpha * 0x01010101U;
        for(; x < width && (x & 3U) != 0U && mask[x] == alpha; x++) {}
        if((x & 3U) == 0U) {
            while(x + 4U <= width && ((const lv_draw_sw_word_t *)(mask + x))->u32 == repeated) x += 4U;
        }
        while(x < width && mask[x] == alpha) ++x;
        if(alpha < 4U) continue;
        if(next >= sizeof(buffer->runs) / sizeof(buffer->runs[0])) return false;
        /* RGB565 mixing rounds coverage to units of 1/32. */
        const uint32_t mix = alpha >= LV_OPA_MAX ? 32U : (alpha + 4U) >> 3;
        buffer->runs[next++] = start | ((x - start) << ARC_RUN_COORD_BITS) | (mix << ARC_RUN_ALPHA_SHIFT);
    }

    buffer->rows[y] = first | ((next - first) << 16);
    entry->next_run = (uint16_t)next;
    return true;
}

static inline void blend_arc_span(uint16_t * dest, uint32_t width, uint16_t color,
                                  uint32_t foreground, uint32_t mix)
{
    if(mix == 32U) {
        if(((uintptr_t)dest & 3U) != 0U) {
            *dest++ = color;
            --width;
        }
        const uint32_t fill = color | ((uint32_t)color << 16);
        lv_draw_sw_word_t * words = (lv_draw_sw_word_t *)dest;
        while(width >= 8U) {
            words[0].u32 = fill;
            words[1].u32 = fill;
            words[2].u32 = fill;
            words[3].u32 = fill;
            words += 4;
            width -= 8U;
        }
        while(width >= 2U) {
            (words++)->u32 = fill;
            width -= 2U;
        }
        if(width) *(uint16_t *)words = color;
    }
    else {
        uint16_t * const end = dest + width;
        while(dest < end) {
            const uint32_t background = LV_COLOR_MIX_16_PREPARE(*dest);
            const uint32_t blended = ((((foreground - background) * mix) >> 5) + background) & 0x07E0F81FU;
            *dest++ = (uint16_t)(blended | (blended >> 16));
        }
    }
}

/* Return the first row that could not be replayed. Never paint an invalid row. */
static uint32_t blend_cached_arc(lv_draw_task_t * task, const lv_draw_arc_dsc_t * dsc, const lv_area_t * area,
                                 const arc_run_buffer_t * buffer, uint32_t used, uint32_t first, uint32_t last)
{
    const uint32_t capacity = sizeof(buffer->runs) / sizeof(buffer->runs[0]);
    if(used > capacity) return first;

    lv_layer_t * layer = task->target_layer;
    uint8_t * const first_row = lv_draw_layer_go_to_xy(layer, area->x1 - layer->buf_area.x1,
                                                       area->y1 - layer->buf_area.y1);
    const uint32_t stride = layer->draw_buf->header.stride;
    const uint32_t row_width = (uint32_t)lv_area_get_width(area);
    const uint16_t color = lv_color_to_u16(dsc->color);
    const uint32_t foreground = LV_COLOR_MIX_16_PREPARE(color);

    for(uint32_t y = first; y <= last; y++) {
        const uint32_t index = buffer->rows[y];
        const uint32_t offset = index & 0xFFFFU;
        const uint32_t count = index >> 16;
        if(offset > used || count > used - offset || count > row_width) return y;
        if(count == 0U) continue;

        /* Check one copy of the SDRAM data before writing any pixels in this row. */
        uint32_t * const runs = arc_batch_buffer.runs;
        const uint32_t * const stored = buffer->runs + offset;
        uint32_t previous_end = 0U;
        for(uint32_t i = 0; i < count; i++) {
            const uint32_t bits = stored[i];
            const uint32_t x = bits & ARC_RUN_COORD_MAX;
            const uint32_t width = (bits >> ARC_RUN_COORD_BITS) & ARC_RUN_COORD_MAX;
            const uint32_t mix = bits >> ARC_RUN_ALPHA_SHIFT;
            if(x < previous_end || width == 0U || x + width > row_width || mix == 0U || mix > 32U) return y;
            previous_end = x + width;
            runs[i] = bits;
        }

        uint16_t * const row = (uint16_t *)(first_row + (y - first) * stride);
        for(uint32_t i = 0; i < count; i++) {
            const uint32_t bits = runs[i];
            const uint32_t x = bits & ARC_RUN_COORD_MAX;
            const uint32_t width = (bits >> ARC_RUN_COORD_BITS) & ARC_RUN_COORD_MAX;
            blend_arc_span(row + x, width, color, foreground, bits >> ARC_RUN_ALPHA_SHIFT);
        }
    }
    return last + 1U;
}

static void discard_arc_cache(arc_mask_entry_t * entry, lv_draw_task_t * fallback, const lv_draw_task_t * task,
                              lv_area_t * area, uint32_t first, uint32_t failed)
{
    entry->use = 0U;
    ++g_lvgl_arc_cache_rejects;
    area->y1 += (int32_t)(failed - first);
    *fallback = *task;
    fallback->clip_area.y1 = area->y1;
}
#endif

static void draw_full_ring(lv_draw_task_t * task, const lv_draw_arc_dsc_t * dsc,
                           const lv_area_t * area, int32_t width)
{
    lv_draw_border_dsc_t border;
    lv_draw_border_dsc_init(&border);
    border.opa = dsc->opa;
    border.color = dsc->color;
    border.width = width;
    border.radius = LV_RADIUS_CIRCLE;
    border.side = LV_BORDER_SIDE_FULL;
    lv_draw_sw_border(task, &border, area);
}

void lv_draw_sw_arc(lv_draw_task_t * t, const lv_draw_arc_dsc_t * dsc, const lv_area_t * coords)
{
#if LV_DRAW_SW_COMPLEX
    if(dsc->opa <= LV_OPA_MIN) return;
    if(dsc->width == 0) return;
    if(dsc->start_angle == dsc->end_angle) return;

    int32_t width = dsc->width;
    if(width > dsc->radius) width = dsc->radius;

    lv_area_t area_out = *coords;
    lv_area_t clipped_area;
    if(!lv_area_intersect(&clipped_area, &area_out, &t->clip_area)) return;

    const bool full_ring = dsc->img_src == NULL &&
                           (dsc->start_angle + 360 == dsc->end_angle ||
                            dsc->start_angle == dsc->end_angle + 360);
    const bool rounded = dsc->rounded && !full_ring;

    lv_area_t area_in;
    area_in = area_out;
    area_in.x1 += dsc->width;
    area_in.y1 += dsc->width;
    area_in.x2 -= dsc->width;
    area_in.y2 -= dsc->width;

    /*Optimization: Minimize clipped area*/
    lv_area_t arc_area = area_out;
    if(!full_ring) {
        lv_draw_arc_get_area(dsc->center.x, dsc->center.y, dsc->radius, dsc->start_angle, dsc->end_angle,
                             width, rounded, &arc_area);
        if(!lv_area_intersect(&clipped_area, &clipped_area, &arc_area)) return;
    }

#if ARC_BATCH_ENABLED && LVGL_ARC_MASK_CACHE
    lv_draw_task_t fallback_task;
    arc_mask_entry_t *cached = NULL;
    arc_run_buffer_t * cached_mask = NULL;
    lv_area_t cached_area;
    uint32_t cached_width = 0U;
    uint32_t first_row = 0U;
    uint32_t last_row = 0U;
    if(dsc->img_src == NULL && dsc->opa >= LV_OPA_MAX && t->target_layer->color_format == LV_COLOR_FORMAT_RGB565 &&
       !lv_draw_sw_get_blend_handler(LV_COLOR_FORMAT_RGB565) && lv_area_intersect(&cached_area, &area_out, &arc_area)) {
        /* The line mask recurrence starts at the clipped X coordinate. */
        cached_area.x1 = clipped_area.x1;
        cached_area.x2 = clipped_area.x2;
        cached_width = (uint32_t)lv_area_get_width(&cached_area);
        const uint32_t cached_height = (uint32_t)lv_area_get_height(&cached_area);
        if(cached_height <= ARC_CACHE_MAX_ROWS && cached_width <= ARC_RUN_COORD_MAX &&
           cached_height * cached_width >= ARC_CACHE_MIN_PIXELS) {
            cached = arc_find_mask(dsc, cached_area.x1 - dsc->center.x, cached_width);
            if(cached->overflow) cached = NULL;
        }
        if(cached) {
            cached_mask = (arc_run_buffer_t *)(uintptr_t)LVGL_ARC_CACHE_ADDRESS + (cached - arc_masks);
            first_row = (uint32_t)(clipped_area.y1 - cached_area.y1);
            last_row = (uint32_t)(clipped_area.y2 - cached_area.y1);
            uint32_t row = first_row;
            while(row <= last_row && arc_mask_row_ready(cached, row)) ++row;
            if(row > last_row) {
                const uint32_t failed = blend_cached_arc(t, dsc, &clipped_area, cached_mask, cached->next_run,
                                                         first_row, last_row);
                if(failed > last_row) return;
                discard_arc_cache(cached, &fallback_task, t, &clipped_area, first_row, failed);
                t = &fallback_task;
                cached = NULL;
            }
        }
    }
#endif

    if(full_ring
#if ARC_BATCH_ENABLED && LVGL_ARC_MASK_CACHE
       && cached == NULL
#endif
      ) {
        draw_full_ring(t, dsc, &area_out, width);
        return;
    }

    int32_t start_angle = (int32_t)dsc->start_angle;
    int32_t end_angle = (int32_t)dsc->end_angle;
    while(start_angle >= 360) start_angle -= 360;
    while(end_angle >= 360) end_angle -= 360;

    void * mask_list[4] = {0};
    /*Create an angle mask*/
    lv_draw_sw_mask_angle_param_t mask_angle_param;
    if(!full_ring) {
        lv_draw_sw_mask_angle_init(&mask_angle_param, dsc->center.x, dsc->center.y, start_angle, end_angle);
        mask_list[0] = &mask_angle_param;
    }

    /*Create an outer mask*/
    lv_draw_sw_mask_radius_param_t mask_out_param;
    lv_result_t res = lv_draw_sw_mask_radius_init(&mask_out_param, &area_out, LV_RADIUS_CIRCLE, false);
    mask_list[1] = &mask_out_param;
    if(res != LV_RESULT_OK) {
        LV_LOG_WARN("Couldn't create outer arc mask");
        goto outer_arc_mask_fail;
    }

    /*Create inner the mask*/
    lv_draw_sw_mask_radius_param_t mask_in_param;
    bool mask_in_param_valid = false;
    if(lv_area_get_width(&area_in) > 0 && lv_area_get_height(&area_in) > 0) {
        res = lv_draw_sw_mask_radius_init(&mask_in_param, &area_in, LV_RADIUS_CIRCLE, true);
        if(res != LV_RESULT_OK) {
            LV_LOG_WARN("Couldn't create inner arc mask");
            goto inner_arc_mask_fail;
        }
        mask_list[2] = &mask_in_param;
        mask_in_param_valid = true;
    }
    if(full_ring) {
        /* Match the software border's inner-then-outer mask order. */
        mask_list[0] = mask_in_param_valid ? &mask_in_param : &mask_out_param;
        mask_list[1] = mask_in_param_valid ? &mask_out_param : NULL;
        mask_list[2] = NULL;
    }

    int32_t blend_h = lv_area_get_height(&clipped_area);
    int32_t blend_w = lv_area_get_width(&clipped_area);
    int32_t h;
    lv_opa_t * mask_buf;
#if ARC_BATCH_ENABLED
    const uint32_t mask_stride = LV_ALIGN_UP((uint32_t)blend_w, 4);
    const uint32_t batch_capacity = ARC_BATCH_MASK_BYTES / mask_stride;
    const bool use_batch = dsc->img_src == NULL && dsc->opa >= LV_OPA_MAX &&
                           t->target_layer->color_format == LV_COLOR_FORMAT_RGB565 &&
                           blend_h >= 4 && batch_capacity >= 4U;
    uint32_t batch_rows = 0U;
    uint32_t batch_size = 0U;
    if(use_batch) mask_buf = arc_batch_buffer.mask;
    else
#endif
        mask_buf = lv_malloc(blend_w);
    if(!mask_buf) {
        LV_LOG_WARN("Couldn't allocate arc mask buffer");
        goto mask_buf_alloc_fail;
    }

    lv_area_t blend_area = clipped_area;
    lv_area_t img_area;
    lv_draw_sw_blend_dsc_t blend_dsc = {0};
    blend_dsc.mask_buf = mask_buf;
    blend_dsc.opa = dsc->opa;
    blend_dsc.blend_area = &blend_area;
    blend_dsc.mask_area = &blend_area;

    const uint8_t * img_mask = NULL;
    lv_image_decoder_dsc_t decoder_dsc;
    if(dsc->img_src == NULL) {
        blend_dsc.color = dsc->color;
    }
    else {
        res = lv_image_decoder_open(&decoder_dsc, dsc->img_src, NULL);
        if(res == LV_RESULT_INVALID || decoder_dsc.decoded == NULL) {
            LV_LOG_WARN("Can't decode the background image");
            blend_dsc.color = dsc->color;
        }
        else {
            img_area.x1 = 0;
            img_area.y1 = 0;
            img_area.x2 = decoder_dsc.decoded->header.w - 1;
            img_area.y2 = decoder_dsc.decoded->header.h - 1;
            int32_t ofs = decoder_dsc.decoded->header.w / 2;
            lv_area_move(&img_area, dsc->center.x - ofs, dsc->center.y - ofs);
            blend_dsc.src_area = &img_area;
            blend_dsc.src_buf = decoder_dsc.decoded->data;
            blend_dsc.src_stride = decoder_dsc.decoded->header.stride;
            blend_dsc.src_color_format = decoder_dsc.decoded->header.cf;
            if(blend_dsc.src_color_format == LV_COLOR_FORMAT_RGB565A8) {
                blend_dsc.src_color_format = LV_COLOR_FORMAT_RGB565;
                img_mask = (uint8_t *)blend_dsc.src_buf + blend_dsc.src_stride * lv_area_get_height(blend_dsc.src_area);
            }
        }
    }

    lv_area_t round_area_1;
    lv_area_t round_area_2;
    lv_opa_t * circle_mask = NULL;
    bool circle_owned = false;
    if(rounded) {
        circle_mask = allocate_circle_mask(dsc, start_angle, end_angle, width, &round_area_1, &round_area_2,
                                           &circle_owned);
        if(!circle_mask) {
            LV_LOG_WARN("Failed to allocate circle mask. Arc will look degraded");
        }
    }

#if ARC_BATCH_ENABLED && LVGL_ARC_MASK_CACHE
    if(cached != NULL && (!rounded || circle_mask != NULL)) {
        lv_area_t row = cached_area;
        for(uint32_t index = first_row; index <= last_row; ++index) {
            if(arc_mask_row_ready(cached, index)) continue;
            uint32_t mask_row = index;
            row.y1 = cached_area.y1 + (int32_t)index;
            if(full_ring && row.y1 >= dsc->center.y) {
                row.y1 = area_out.y2 - (row.y1 - area_out.y1);
                mask_row = (uint32_t)(row.y1 - cached_area.y1);
            }
            if(!arc_mask_row_ready(cached, mask_row)) {
                row.y2 = row.y1;
                lv_memset(arc_batch_buffer.mask, 0xff, cached_width);
                if(apply_arc_row(mask_list, arc_batch_buffer.mask, &row, (int32_t)cached_width, circle_mask,
                                 &round_area_1, &round_area_2, width) == LV_DRAW_SW_MASK_RES_TRANSP) {
                    cached_mask->rows[mask_row] = 0U;
                }
                else if(!store_arc_runs(cached_mask, cached, mask_row, arc_batch_buffer.mask, cached_width)) {
                    cached->overflow = true;
                    break;
                }
                cached->ready[mask_row / 32U] |= 1U << (mask_row % 32U);
            }
            if(mask_row != index) {
                cached_mask->rows[index] = cached_mask->rows[mask_row];
                cached->ready[index / 32U] |= 1U << (index % 32U);
            }
        }
        if(!cached->overflow) {
            const uint32_t failed = blend_cached_arc(t, dsc, &clipped_area, cached_mask, cached->next_run,
                                                     first_row, last_row);
            if(failed > last_row) goto release_arc_masks;
            discard_arc_cache(cached, &fallback_task, t, &clipped_area, first_row, failed);
            t = &fallback_task;
            blend_area.y1 = clipped_area.y1;
            blend_area.y2 = clipped_area.y2;
            blend_h = lv_area_get_height(&clipped_area);
        }
        if(full_ring) {
            draw_full_ring(t, dsc, &area_out, width);
            goto release_arc_masks;
        }
    }
#endif

    blend_area.y2 = blend_area.y1;
    for(h = 0; h < blend_h; h++) {
#if ARC_BATCH_ENABLED
        if(use_batch) {
            if(batch_rows == 0U) {
                batch_size = LV_MIN(batch_capacity, (uint32_t)(blend_h - h));
                lv_memset(arc_batch_buffer.mask, 0xff, batch_size * mask_stride);
            }
            mask_buf = arc_batch_buffer.mask + batch_rows * mask_stride;
        }
        else
#endif
            lv_memset(mask_buf, 0xff, blend_w);
        blend_dsc.mask_res = apply_arc_row(mask_list, mask_buf, &blend_area, blend_w, circle_mask,
                                                &round_area_1, &round_area_2, width);

        /*If it was an RGB565A8 image use consider its A8 part on the mask*/
        if(img_mask && blend_dsc.mask_res != LV_DRAW_SW_MASK_RES_TRANSP) {
            const uint8_t * img_mask_tmp = img_mask;
            img_mask_tmp += blend_dsc.src_stride / 2 * (blend_area.y1 - blend_dsc.src_area->y1);
            img_mask_tmp += blend_area.x1 - blend_dsc.src_area->x1;

            int32_t i;
            for(i = 0; i < blend_w; i++) {
                mask_buf[i] = LV_OPA_MIX2(mask_buf[i], img_mask_tmp[i]);
            }
            if(blend_dsc.mask_res == LV_DRAW_SW_MASK_RES_FULL_COVER) {
                blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;
            }
        }

#if ARC_BATCH_ENABLED
        if(use_batch) {
            if(blend_dsc.mask_res == LV_DRAW_SW_MASK_RES_TRANSP) lv_memzero(mask_buf, blend_w);
            if(++batch_rows == batch_size) {
                lv_area_t block = blend_area;
                block.y1 -= (int32_t)batch_rows - 1;
                blend_dsc.mask_buf = arc_batch_buffer.mask;
                blend_dsc.mask_stride = mask_stride;
                blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;
                blend_dsc.mask_area = &block;
                blend_dsc.blend_area = &block;
                lv_draw_sw_blend(t, &blend_dsc);
                batch_rows = 0U;
            }
        }
        else
#endif
            lv_draw_sw_blend(t, &blend_dsc);

        blend_area.y1 ++;
        blend_area.y2 ++;
    }

#if ARC_BATCH_ENABLED && LVGL_ARC_MASK_CACHE
release_arc_masks:
#endif
    if(!full_ring) lv_draw_sw_mask_free_param(&mask_angle_param);
    lv_draw_sw_mask_free_param(&mask_out_param);
    if(mask_in_param_valid) {
        lv_draw_sw_mask_free_param(&mask_in_param);
    }

#if ARC_BATCH_ENABLED
    if(!use_batch)
#endif
        lv_free(mask_buf);
    if(dsc->img_src) lv_image_decoder_close(&decoder_dsc);
    if(circle_owned) lv_free(circle_mask);
    return;

mask_buf_alloc_fail:
    if(mask_in_param_valid) {
        lv_draw_sw_mask_free_param(&mask_in_param);
    }
inner_arc_mask_fail:
    lv_draw_sw_mask_free_param(&mask_out_param);
outer_arc_mask_fail:
    if(!full_ring) lv_draw_sw_mask_free_param(&mask_angle_param);

#else
    LV_LOG_WARN("Can't draw arc with LV_DRAW_SW_COMPLEX == 0");
    LV_UNUSED(center);
    LV_UNUSED(radius);
    LV_UNUSED(start_angle);
    LV_UNUSED(end_angle);
    LV_UNUSED(layer);
    LV_UNUSED(dsc);
#endif /*LV_DRAW_SW_COMPLEX*/
}

/**********************
 *   STATIC FUNCTIONS
 **********************/

static void add_circle(const lv_opa_t * circle_mask, const lv_area_t * blend_area, const lv_area_t * circle_area,
                       lv_opa_t * mask_buf,  int32_t width)
{
    lv_area_t circle_common_area;
    if(lv_area_intersect(&circle_common_area, circle_area, blend_area)) {
        const lv_opa_t * circle_mask_tmp = circle_mask + width * (circle_common_area.y1 - circle_area->y1);
        circle_mask_tmp += circle_common_area.x1 - circle_area->x1;

        lv_opa_t * mask_buf_tmp = mask_buf + circle_common_area.x1 - blend_area->x1;

        uint32_t x;
        uint32_t w = lv_area_get_width(&circle_common_area);
        for(x = 0; x < w; x++) {
            uint32_t res = mask_buf_tmp[x] + circle_mask_tmp[x];
            mask_buf_tmp[x] = res > 255 ? 255 : res;
        }
    }

}

static void get_rounded_area(int16_t angle, int32_t radius, uint8_t thickness, lv_area_t * res_area)
{
    int32_t thick_half = thickness / 2;
    uint8_t thick_corr = (thickness & 0x01) ? 0 : 1;

    int32_t cir_x;
    int32_t cir_y;

    cir_x = ((radius - thick_half) * lv_trigo_cos(angle)) >> (LV_TRIGO_SHIFT - 8);
    cir_y = ((radius - thick_half) * lv_trigo_sin(angle)) >> (LV_TRIGO_SHIFT - 8);

    /*The center of the pixel need to be calculated so apply 1/2 px offset*/
    if(cir_x > 0) {
        cir_x = (cir_x - 128) >> 8;
        res_area->x1 = cir_x - thick_half + thick_corr;
        res_area->x2 = cir_x + thick_half;
    }
    else {
        cir_x = (cir_x + 128) >> 8;
        res_area->x1 = cir_x - thick_half;
        res_area->x2 = cir_x + thick_half - thick_corr;
    }

    if(cir_y > 0) {
        cir_y = (cir_y - 128) >> 8;
        res_area->y1 = cir_y - thick_half + thick_corr;
        res_area->y2 = cir_y + thick_half;
    }
    else {
        cir_y = (cir_y + 128) >> 8;
        res_area->y1 = cir_y - thick_half;
        res_area->y2 = cir_y + thick_half - thick_corr;
    }
}

static inline lv_opa_t * allocate_circle_mask(const lv_draw_arc_dsc_t * dsc, int32_t start_angle, int32_t  end_angle,
                                              uint32_t width, lv_area_t * out_round_area_1, lv_area_t * out_round_area_2,
                                              bool * owned)
{
    get_rounded_area(start_angle, dsc->radius, width, out_round_area_1);
    lv_area_move(out_round_area_1, dsc->center.x, dsc->center.y);
    get_rounded_area(end_angle, dsc->radius, width, out_round_area_2);
    lv_area_move(out_round_area_2, dsc->center.x, dsc->center.y);

    lv_opa_t * circle_mask;
#if ARC_BATCH_ENABLED
    const uint32_t slot = width % CAP_MASK_SLOTS;
    if(width <= CAP_MASK_WIDTH) {
        circle_mask = cap_masks[slot];
        if(cap_width[slot] == width) return circle_mask;
        cap_width[slot] = 0;
    }
    else
#endif
    {
        circle_mask = lv_malloc(width * width);
        if(!circle_mask) return NULL;
        *owned = true;
    }
    lv_memset(circle_mask, 0xff, width * width);
    lv_area_t circle_area = {0, 0, width - 1, width - 1};
    lv_draw_sw_mask_radius_param_t circle_mask_param;
    lv_result_t result = lv_draw_sw_mask_radius_init(&circle_mask_param, &circle_area, width / 2, false);
    if(result != LV_RESULT_OK) {
        if(*owned) lv_free(circle_mask);
        *owned = false;
        return NULL;
    }
    void * circle_mask_list[2] = {&circle_mask_param, NULL};

    lv_opa_t * circle_mask_tmp = circle_mask;
    for(uint32_t h = 0; h < width; h++) {
        lv_draw_sw_mask_res_t res = lv_draw_sw_mask_apply(circle_mask_list, circle_mask_tmp, 0, h, width);
        if(res == LV_DRAW_SW_MASK_RES_TRANSP) {
            lv_memzero(circle_mask_tmp, width);
        }

        circle_mask_tmp += width;
    }
    lv_draw_sw_mask_free_param(&circle_mask_param);

#if ARC_BATCH_ENABLED
    if(!*owned) cap_width[slot] = (uint8_t)width;
#endif
    return circle_mask;
}

#else /*LV_DRAW_SW_COMPLEX*/

void lv_draw_sw_arc(lv_draw_task_t * t, const lv_draw_arc_dsc_t * dsc, const lv_area_t * coords)
{
    LV_UNUSED(t);
    LV_UNUSED(dsc);
    LV_UNUSED(coords);

    LV_LOG_WARN("LV_DRAW_SW_COMPLEX needs to be enabled");
}

#endif /*LV_DRAW_SW_COMPLEX*/
#endif /*LV_USE_DRAW_SW*/
