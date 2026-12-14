/**
 * @file lv_draw_sw_letter.c
 *
 */

/*********************
 *      INCLUDES
 *********************/
#include "blend/lv_draw_sw_blend_private.h"
#include "../lv_draw_label_private.h"
#include "../../draw/lv_draw_private.h"
#include "../../font/lv_font_private.h"
#include "lv_draw_sw.h"
#include "lvgl_lcd_tuning.h"
#if LVGL_LONG_GLYPH_CACHE
#include "bsp_sdram.h"
#include "../../misc/lv_area_private.h"
#include "../../misc/lv_text_private.h"
#if LV_USE_DEMO_BENCHMARK && LV_DEMO_BENCHMARK_ALIGNED_FONTS
#include "benchmark/lv_demo_benchmark.h"
#endif
#endif

#if LV_USE_FREETYPE && LV_USE_VECTOR_GRAPHIC && LV_USE_THORVG

    #include "../../font/freetype/lv_freetype_private.h"
    #include "../lv_draw_vector_private.h"

#endif

#if LV_USE_DRAW_SW

#include "../../core/lv_refr_private.h"

/*********************
 *      DEFINES
 *********************/

/**********************
 *      TYPEDEFS
 **********************/
#if LV_USE_FREETYPE && LV_USE_VECTOR_GRAPHIC && LV_USE_THORVG

#endif /* LV_USE_FREETYPE && LV_USE_VECTOR_GRAPHIC && LV_USE_THORVG */

/**********************
 *  STATIC PROTOTYPES
 **********************/

static void /* LV_ATTRIBUTE_FAST_MEM */ draw_letter_cb(lv_draw_task_t * t, lv_draw_glyph_dsc_t * glyph_draw_dsc,
                                                       lv_draw_fill_dsc_t * fill_draw_dsc, const lv_area_t * fill_area);

#if LV_USE_FREETYPE && LV_USE_VECTOR_GRAPHIC && LV_USE_THORVG

    static void freetype_outline_event_cb(lv_event_t * e);
    static void draw_letter_outline(lv_draw_task_t * t, lv_draw_glyph_dsc_t * dsc);

#endif

/**********************
 *  STATIC VARIABLES
 **********************/

/**********************
 *  GLOBAL VARIABLES
 **********************/

/**********************
 *      MACROS
 **********************/

/**********************
 *   GLOBAL FUNCTIONS
 **********************/

void lv_draw_sw_letter(lv_draw_task_t * t, const lv_draw_letter_dsc_t * dsc, const lv_area_t * coords)
{
    if(dsc->opa <= LV_OPA_MIN)
        return;

    LV_PROFILER_DRAW_BEGIN;

    lv_draw_glyph_dsc_t glyph_dsc;
    lv_draw_glyph_dsc_init(&glyph_dsc);
    glyph_dsc.opa = dsc->opa;
    glyph_dsc.bg_coords = NULL;
    glyph_dsc.color = dsc->color;
    glyph_dsc.rotation = dsc->rotation;
    glyph_dsc.pivot = dsc->pivot;

    lv_draw_unit_draw_letter_internal(t, &glyph_dsc, &(lv_point_t) {
        .x = coords->x1, .y = coords->y1
    },
    dsc->font, dsc->unicode, draw_letter_cb);

    if(glyph_dsc._draw_buf) {
        lv_draw_buf_destroy(glyph_dsc._draw_buf);
        glyph_dsc._draw_buf = NULL;
    }

    LV_PROFILER_DRAW_END;
}

#if LVGL_LONG_GLYPH_CACHE && !LV_USE_BIDI && !LV_DRAW_TRANSFORM_USE_MATRIX && LV_USE_OS == LV_OS_NONE && LV_DRAW_SW_DRAW_UNIT_CNT == 1
#define LONG_GLYPH_CACHE_ENABLED 1
#define LONG_GLYPH_TEXT_BYTES 4096U
#define LONG_GLYPH_PER_BLOCK 32U
#define LONG_GLYPH_BLOCKS (LONG_GLYPH_TEXT_BYTES / LONG_GLYPH_PER_BLOCK)

typedef struct {
    const lv_opa_t * bitmap;
    int16_t x;
    int16_t y;
    uint8_t width;
    uint8_t height;
    uint16_t stride;
} long_glyph_t;

typedef struct {
    int16_t first_y;
    int16_t last_y;
} glyph_block_t;

typedef struct {
    const lv_font_t * font;
    lv_area_t bounds;
    int32_t letter_space;
    int32_t line_space;
    lv_text_align_t align;
    lv_text_flag_t flags;
    uint16_t count;
    bool valid;
    bool collecting;
    glyph_block_t blocks[LONG_GLYPH_BLOCKS];
    char text[LONG_GLYPH_TEXT_BYTES];
} long_glyph_layout_t;

_Static_assert(sizeof(long_glyph_t) * LONG_GLYPH_TEXT_BYTES <= LVGL_LONG_GLYPH_BYTES,
               "Glyph commands exceed the cache region");
_Static_assert(LVGL_ARC_MASK_BYTES + LVGL_LONG_GLYPH_BYTES <= LVGL_ARC_CACHE_BYTES,
               "Drawing caches exceed the SDRAM reservation");
static long_glyph_layout_t long_glyph_layout;
static long_glyph_t * const long_glyphs = (long_glyph_t *)(uintptr_t)LVGL_LONG_GLYPH_ADDRESS;
volatile uint32_t g_lvgl_long_glyph_hits;
volatile uint32_t g_lvgl_long_glyph_collects;
volatile uint32_t g_lvgl_long_glyph_reject;

static bool immutable_bitmap_font(const lv_font_t * font)
{
    const uintptr_t address = (uintptr_t)font;
    bool readonly = address >= 0x08000000UL && address < 0x08200000UL;
#if LV_USE_DEMO_BENCHMARK && LV_DEMO_BENCHMARK_ALIGNED_FONTS
    /* The benchmark linker copies these const assets into DTCM. */
    readonly = readonly || font == &lv_font_benchmark_montserrat_14_aligned ||
               font == &lv_font_benchmark_montserrat_20_aligned;
#endif
    return readonly && lv_font_has_static_bitmap_internal(font);
}

static void collect_long_glyph(lv_draw_task_t * task, lv_draw_glyph_dsc_t * glyph,
                               lv_draw_fill_dsc_t * fill, const lv_area_t * fill_area)
{
    LV_UNUSED(task);
    LV_UNUSED(fill_area);
    long_glyph_layout_t * layout = &long_glyph_layout;
    if(!layout->collecting) return;
    if(fill || glyph == NULL) {
        g_lvgl_long_glyph_reject = 1U;
        layout->collecting = false;
        return;
    }
    if(glyph->format != LV_FONT_GLYPH_FORMAT_A8 || !immutable_bitmap_font(glyph->g->resolved_font)) {
        g_lvgl_long_glyph_reject = 2U + ((uint32_t)glyph->format << 8);
        layout->collecting = false;
        return;
    }
    const int32_t x = glyph->letter_coords->x1 - layout->bounds.x1;
    const int32_t y = glyph->letter_coords->y1 - layout->bounds.y1;
    if(x < INT16_MIN || y < INT16_MIN || x + glyph->g->box_w > INT16_MAX ||
       y + glyph->g->box_h > INT16_MAX || glyph->g->box_w > UINT8_MAX || glyph->g->box_h > UINT8_MAX ||
       layout->count == LONG_GLYPH_TEXT_BYTES) {
        g_lvgl_long_glyph_reject = 3U;
        layout->collecting = false;
        return;
    }

    glyph->g->req_raw_bitmap = 1;
    const lv_opa_t * bitmap = lv_font_get_glyph_static_bitmap_internal(glyph->g);
    if(bitmap == NULL || glyph->g->stride < glyph->g->box_w || glyph->g->stride > UINT16_MAX) {
        g_lvgl_long_glyph_reject = 4U;
        layout->collecting = false;
        return;
    }

    glyph_block_t * block = &layout->blocks[layout->count / LONG_GLYPH_PER_BLOCK];
    long_glyph_t * entry = &long_glyphs[layout->count];
    entry->bitmap = bitmap;
    entry->x = (int16_t)x;
    entry->y = (int16_t)y;
    entry->width = (uint8_t)glyph->g->box_w;
    entry->height = (uint8_t)glyph->g->box_h;
    entry->stride = glyph->g->stride;
    const int16_t last_y = entry->y + entry->height - 1;
    if(layout->count % LONG_GLYPH_PER_BLOCK == 0U) {
        block->first_y = entry->y;
        block->last_y = last_y;
    }
    else {
        block->first_y = LV_MIN(block->first_y, entry->y);
        block->last_y = LV_MAX(block->last_y, last_y);
    }
    ++layout->count;
}

static inline void blend_long_glyph_pixel(uint16_t * dest, uint32_t alpha,
                                          uint16_t background, const uint16_t mixed[33], uint32_t foreground)
{
    if(alpha == 0U) return;
    const uint32_t weight = (alpha + 4U) >> 3;
    if(weight == 32U || *dest == background) *dest = mixed[weight];
    else LV_COLOR_MIX_16_TO_16_PREPARED(*dest, foreground, *dest, alpha);
}

static void draw_long_glyphs(lv_draw_task_t * task, const lv_draw_label_dsc_t * dsc,
                             const lv_area_t * coords, lv_area_t clip)
{
    lv_layer_t * layer = task->target_layer;
    uint8_t * target = lv_draw_layer_go_to_xy(layer, clip.x1 - layer->buf_area.x1, clip.y1 - layer->buf_area.y1);
    const uint32_t pitch = layer->draw_buf->header.stride;
    lv_area_move(&clip, -coords->x1, -coords->y1);
    const uint16_t color = lv_color_to_u16(dsc->color);
    const uint32_t foreground = LV_COLOR_MIX_16_PREPARE(color);
    const uint16_t background = *(const uint16_t *)target;
    uint16_t mixed[33];
    for(uint32_t i = 0; i < 32; ++i) {
        LV_COLOR_MIX_16_TO_16_PREPARED(mixed[i], foreground, background, i * 8U);
    }
    mixed[32] = color;

    const uint32_t count = long_glyph_layout.count;
    for(uint32_t begin = 0; begin < count; begin += LONG_GLYPH_PER_BLOCK) {
        const glyph_block_t * group = &long_glyph_layout.blocks[begin / LONG_GLYPH_PER_BLOCK];
        if(clip.y2 < group->first_y || clip.y1 > group->last_y) continue;
        const uint32_t end = LV_MIN(count, begin + LONG_GLYPH_PER_BLOCK);
        for(uint32_t index = begin; index < end; index++) {
            const long_glyph_t * glyph = &long_glyphs[index];
            const int32_t x1 = LV_MAX(clip.x1, glyph->x);
            const int32_t y1 = LV_MAX(clip.y1, glyph->y);
            const int32_t x2 = LV_MIN(clip.x2, glyph->x + glyph->width - 1);
            const int32_t y2 = LV_MIN(clip.y2, glyph->y + glyph->height - 1);
            const int32_t width = x2 - x1 + 1;
            if(width <= 0 || y1 > y2) continue;

            uint8_t * output = target + (y1 - clip.y1) * pitch + (x1 - clip.x1) * 2U;
            const lv_opa_t * mask = glyph->bitmap + (y1 - glyph->y) * glyph->stride + x1 - glyph->x;
            for(int32_t y = y1; y <= y2; y++, output += pitch, mask += glyph->stride) {
                uint16_t * dest = (uint16_t *)output;
                int32_t x = 0;
                for(; x + 4 <= width; x += 4) {
                    uint32_t alpha;
                    __builtin_memcpy(&alpha, mask + x, sizeof(alpha));
                    if(alpha == 0U) continue;
                    blend_long_glyph_pixel(dest + x, alpha & 255U, background, mixed, foreground);
                    blend_long_glyph_pixel(dest + x + 1, (alpha >> 8) & 255U, background, mixed, foreground);
                    blend_long_glyph_pixel(dest + x + 2, (alpha >> 16) & 255U, background, mixed, foreground);
                    blend_long_glyph_pixel(dest + x + 3, alpha >> 24, background, mixed, foreground);
                }
                for(; x < width; x++) {
                    blend_long_glyph_pixel(dest + x, mask[x], background, mixed, foreground);
                }
            }
        }
    }
}

static bool try_long_glyph_cache(lv_draw_task_t * task, const lv_draw_label_dsc_t * dsc, const lv_area_t * coords)
{
    const int32_t height = lv_area_get_height(coords);
    const int32_t width = lv_area_get_width(coords);
    if(height < 300 || height > 4096 || width <= 0 || width > 4096 ||
       dsc->opa < LV_OPA_MAX || dsc->rotation != 0 || dsc->decor != LV_TEXT_DECOR_NONE ||
       dsc->ofs_x != 0 || dsc->ofs_y != 0 || (dsc->flag & (LV_TEXT_FLAG_EXPAND | LV_TEXT_FLAG_RECOLOR)) != 0 ||
       dsc->sel_start != LV_DRAW_LABEL_NO_TXT_SEL || dsc->sel_end != LV_DRAW_LABEL_NO_TXT_SEL ||
       dsc->text_length != LV_TEXT_LEN_MAX || !immutable_bitmap_font(dsc->font) ||
       task->target_layer->color_format != LV_COLOR_FORMAT_RGB565 ||
       lv_draw_sw_get_blend_handler(LV_COLOR_FORMAT_RGB565)) {
        return false;
    }

    if(!lv_area_is_on(coords, &task->clip_area)) return true;
    const size_t length = lv_strnlen(dsc->text, LONG_GLYPH_TEXT_BYTES);
    if(length < 256 || length == LONG_GLYPH_TEXT_BYTES) return false;

    long_glyph_layout_t * layout = &long_glyph_layout;
    if(layout->font != dsc->font || lv_area_get_width(&layout->bounds) != width ||
       lv_area_get_height(&layout->bounds) != height || layout->letter_space != dsc->letter_space ||
       layout->line_space != dsc->line_space || layout->align != dsc->align || layout->flags != dsc->flag ||
       lv_memcmp(layout->text, dsc->text, length + 1U) != 0) {
        layout->font = dsc->font;
        layout->bounds = *coords;
        layout->letter_space = dsc->letter_space;
        layout->line_space = dsc->line_space;
        layout->align = dsc->align;
        layout->flags = dsc->flag;
        layout->count = 0;
        layout->collecting = true;
        lv_memcpy(layout->text, dsc->text, length + 1U);

        lv_draw_task_t cache_task = *task;
        lv_draw_label_dsc_t label = *dsc;
        label.hint = NULL;
        cache_task.clip_area = *coords;
        lv_area_increase(&cache_task.clip_area, 256, 256);
        cache_task.draw_dsc = &label;
        lv_draw_label_iterate_characters(&cache_task, &label, coords, collect_long_glyph);
        layout->valid = layout->collecting;
        layout->collecting = false;
        g_lvgl_long_glyph_collects = (layout->valid ? 0U : 0x80000000U) | layout->count;
    }
    if(!layout->valid) return false;

    draw_long_glyphs(task, dsc, coords, task->clip_area);
    ++g_lvgl_long_glyph_hits;
    return true;
}
#endif

void lv_draw_sw_label(lv_draw_task_t * t, const lv_draw_label_dsc_t * dsc, const lv_area_t * coords)
{
    if(dsc->opa <= LV_OPA_MIN) return;

    LV_PROFILER_DRAW_BEGIN;

#if LV_USE_FREETYPE && LV_USE_VECTOR_GRAPHIC && LV_USE_THORVG
    static bool is_init = false;
    if(!is_init) {
        lv_freetype_outline_add_event(freetype_outline_event_cb, LV_EVENT_ALL, t);
        is_init = true;
    }
#endif

#if LONG_GLYPH_CACHE_ENABLED
    if(!try_long_glyph_cache(t, dsc, coords))
#endif
        lv_draw_label_iterate_characters(t, dsc, coords, draw_letter_cb);
    LV_PROFILER_DRAW_END;
}

/**********************
 *   STATIC FUNCTIONS
 **********************/

#if LVGL_FAST_GLYPHS
#define GLYPH_CACHE_SLOTS 64U
#define GLYPH_CACHE_BYTES 256U
typedef struct {
    const lv_font_t * font;
    uint32_t glyph;
    uint32_t stride;
    uint8_t bitmap[GLYPH_CACHE_BYTES];
} glyph_mask_cache_t;

__attribute__((section(".bss.lvgl_glyph_cache")))
static glyph_mask_cache_t glyph_cache[GLYPH_CACHE_SLOTS];

static glyph_mask_cache_t * glyph_cache_slot(const lv_font_glyph_dsc_t * glyph)
{
    const lv_font_t * font = glyph->resolved_font;
    const uintptr_t address = (uintptr_t)font;
    if(address < 0x08000000U || address >= 0x08200000U ||
       glyph->format != LV_FONT_GLYPH_FORMAT_A4 || !lv_font_has_static_bitmap_internal(font)) {
        return NULL;
    }
    const uint32_t hash = glyph->gid.index ^ (uint32_t)(address >> 5U) ^ (uint32_t)(address >> 13U);
    return &glyph_cache[hash % GLYPH_CACHE_SLOTS];
}
#endif

static void LV_ATTRIBUTE_FAST_MEM draw_letter_cb(lv_draw_task_t * t, lv_draw_glyph_dsc_t * glyph_draw_dsc,
                                                 lv_draw_fill_dsc_t * fill_draw_dsc, const lv_area_t * fill_area)
{
    if(glyph_draw_dsc) {
        switch(glyph_draw_dsc->format) {
            case LV_FONT_GLYPH_FORMAT_NONE: {
#if LV_USE_FONT_PLACEHOLDER
                    if(glyph_draw_dsc->bg_coords == NULL) break;
                    /* Draw a placeholder rectangle*/
                    lv_draw_border_dsc_t border_draw_dsc;
                    lv_draw_border_dsc_init(&border_draw_dsc);
                    border_draw_dsc.opa = glyph_draw_dsc->opa;
                    border_draw_dsc.color = glyph_draw_dsc->color;
                    border_draw_dsc.width = 1;
                    lv_draw_sw_border(t, &border_draw_dsc, glyph_draw_dsc->bg_coords);
#endif
                }
                break;
            case LV_FONT_GLYPH_FORMAT_A1:
            case LV_FONT_GLYPH_FORMAT_A2:
            case LV_FONT_GLYPH_FORMAT_A3:
            case LV_FONT_GLYPH_FORMAT_A4:
            case LV_FONT_GLYPH_FORMAT_A8:
            case LV_FONT_GLYPH_FORMAT_IMAGE: {
                    if(glyph_draw_dsc->rotation % 3600 == 0 && glyph_draw_dsc->format != LV_FONT_GLYPH_FORMAT_IMAGE) {
                        lv_area_t mask_area = *glyph_draw_dsc->letter_coords;

                        if(lv_font_has_static_bitmap_internal(glyph_draw_dsc->g->resolved_font) &&
                           glyph_draw_dsc->g->format == LV_FONT_GLYPH_FORMAT_A8) {
                            glyph_draw_dsc->g->req_raw_bitmap = 1;
                            const void * bitmap = lv_font_get_glyph_static_bitmap_internal(glyph_draw_dsc->g);
                            lv_draw_sw_blend_dsc_t blend_dsc;
                            lv_memzero(&blend_dsc, sizeof(blend_dsc));
                            blend_dsc.color = glyph_draw_dsc->color;
                            blend_dsc.opa = glyph_draw_dsc->opa;
                            blend_dsc.mask_buf = bitmap;
                            blend_dsc.mask_area = &mask_area;
                            blend_dsc.mask_stride = glyph_draw_dsc->g->stride;
                            blend_dsc.blend_area = glyph_draw_dsc->letter_coords;
                            blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;
                            lv_draw_sw_blend(t, &blend_dsc);
                        }
                        else {
                            const uint8_t * mask;
                            uint32_t stride;
#if LVGL_FAST_GLYPHS
                            const lv_font_glyph_dsc_t * glyph = glyph_draw_dsc->g;
                            glyph_mask_cache_t * slot = glyph_cache_slot(glyph);
                            if(slot && slot->font == glyph->resolved_font && slot->glyph == glyph->gid.index) {
                                mask = slot->bitmap;
                                stride = slot->stride;
                            }
                            else
#endif
                            {
                                glyph_draw_dsc->glyph_data = lv_font_get_glyph_bitmap_internal(glyph_draw_dsc->g, glyph_draw_dsc->_draw_buf);
                                if(glyph_draw_dsc->glyph_data == NULL) {
                                    LV_LOG_WARN("Couldn't get the bitmap of a glyph");
                                    break;
                                }
                                const lv_draw_buf_t * draw_buf = glyph_draw_dsc->glyph_data;
                                mask = draw_buf->data;
                                stride = draw_buf->header.stride;
#if LVGL_FAST_GLYPHS
                                const uint32_t bytes = stride * glyph->box_h;
                                if(slot && bytes <= sizeof(slot->bitmap)) {
                                    lv_memcpy(slot->bitmap, mask, bytes);
                                    slot->stride = stride;
                                    slot->glyph = glyph->gid.index;
                                    slot->font = glyph->resolved_font;
                                }
#endif
                            }

                            mask_area.x2 = mask_area.x1 + lv_draw_buf_width_to_stride(lv_area_get_width(&mask_area), LV_COLOR_FORMAT_A8) - 1;
                            lv_draw_sw_blend_dsc_t blend_dsc;
                            lv_memzero(&blend_dsc, sizeof(blend_dsc));
                            blend_dsc.color = glyph_draw_dsc->color;
                            blend_dsc.opa = glyph_draw_dsc->opa;
                            blend_dsc.mask_buf = mask;
                            blend_dsc.mask_area = &mask_area;
                            blend_dsc.mask_stride = stride;
                            blend_dsc.blend_area = glyph_draw_dsc->letter_coords;
                            blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;
                            lv_draw_sw_blend(t, &blend_dsc);
                        }
                    }
                    else {
                        glyph_draw_dsc->glyph_data = lv_font_get_glyph_bitmap_internal(glyph_draw_dsc->g, glyph_draw_dsc->_draw_buf);
                        lv_draw_image_dsc_t img_dsc;
                        lv_draw_image_dsc_init(&img_dsc);
                        img_dsc.rotation = glyph_draw_dsc->rotation;
                        img_dsc.scale_x = LV_SCALE_NONE;
                        img_dsc.scale_y = LV_SCALE_NONE;
                        img_dsc.opa = glyph_draw_dsc->opa;
                        img_dsc.src = glyph_draw_dsc->glyph_data;
                        img_dsc.recolor = glyph_draw_dsc->color;
                        img_dsc.pivot = (lv_point_t) {
                            .x = glyph_draw_dsc->pivot.x - glyph_draw_dsc->g->ofs_x,
                            .y = glyph_draw_dsc->g->box_h + glyph_draw_dsc->g->ofs_y
                        };
                        lv_draw_sw_image(t, &img_dsc, glyph_draw_dsc->letter_coords);
                    }
                    break;
                }
                break;
#if LV_USE_FREETYPE && LV_USE_VECTOR_GRAPHIC && LV_USE_THORVG
            case LV_FONT_GLYPH_FORMAT_VECTOR: {
                    draw_letter_outline(t, glyph_draw_dsc);
                }
                break;
#endif
            default:
                break;
        }
    }

    if(fill_draw_dsc && fill_area) {
        lv_draw_sw_fill(t, fill_draw_dsc, fill_area);
    }
}

#if LV_USE_FREETYPE && LV_USE_VECTOR_GRAPHIC && LV_USE_THORVG


/*
 * Renders the vectors paths representing a glyph with ThorVG
 * the result is then blended into the draw buffer
 */
static void draw_letter_outline(lv_draw_task_t * t, lv_draw_glyph_dsc_t * glyph_dsc)
{

    lv_draw_vector_dsc_t * vector_dsc;
    lv_draw_buf_t * draw_buf;
    lv_matrix_t matrix;
    lv_layer_t layer;

    lv_vector_path_t * paths = (lv_vector_path_t *) glyph_dsc->glyph_data;
    LV_ASSERT_NULL(paths);

    int32_t w;
    int32_t h;
    uint32_t stride;
    lv_area_t buf_area;

    float scale = 1.0f;
#if LV_USE_FREETYPE
    if(lv_freetype_is_outline_font(glyph_dsc->g->resolved_font)) {
        scale = LV_FREETYPE_F26DOT6_TO_FLOAT(lv_freetype_outline_get_scale(glyph_dsc->g->resolved_font));
    }
#endif
    w = (int32_t)((float) glyph_dsc->g->box_w + glyph_dsc->outline_stroke_width * 2 * scale);
    h = (int32_t)((float) glyph_dsc->g->box_h + glyph_dsc->outline_stroke_width * 2 * scale);
    buf_area.x1 = 0;
    buf_area.y1 = 0;
    lv_area_set_width(&buf_area, w);
    lv_area_set_height(&buf_area, h);

    stride = lv_draw_buf_width_to_stride(w, LV_COLOR_FORMAT_ARGB8888);
    draw_buf = lv_draw_buf_create(w, h, LV_COLOR_FORMAT_ARGB8888, stride);
    lv_draw_buf_clear(draw_buf, NULL);

    lv_memzero(&layer, sizeof(lv_layer_t));
    layer.draw_buf = draw_buf;
    layer.color_format = LV_COLOR_FORMAT_ARGB8888;
    layer.buf_area = buf_area;
    layer.phy_clip_area = buf_area;
    layer._clip_area = buf_area;

    lv_memzero(&matrix, sizeof(lv_matrix_t));

    lv_matrix_identity(&matrix);

    vector_dsc = lv_draw_vector_dsc_create(&layer);

    int32_t offset_x;
    int32_t offset_y;

    offset_x = (int32_t)((float) glyph_dsc->g->ofs_x - glyph_dsc->outline_stroke_width * scale);
    offset_y = (int32_t)((float) glyph_dsc->g->ofs_y - glyph_dsc->outline_stroke_width * scale);

    /*Invert Y-Axis - Freetype's origin point is in the bottom left corner*/
    lv_matrix_scale(&matrix, 1, -1);
    lv_matrix_translate(&matrix, -offset_x, -h - offset_y);
    lv_matrix_scale(&matrix, scale, scale);
    lv_draw_vector_dsc_set_transform(vector_dsc, &matrix);


    /*Set attributes color, line width etc*/
    if(glyph_dsc->outline_stroke_width > 0) {
        lv_draw_vector_dsc_set_stroke_color(vector_dsc, glyph_dsc->outline_stroke_color);
        lv_draw_vector_dsc_set_stroke_opa(vector_dsc, glyph_dsc->outline_stroke_opa);
        lv_draw_vector_dsc_set_stroke_width(vector_dsc, glyph_dsc->outline_stroke_width);
        lv_draw_vector_dsc_add_path(vector_dsc, paths);
        lv_draw_vector_dsc_set_stroke_opa(vector_dsc, 0);
        lv_draw_vector_dsc_set_stroke_width(vector_dsc, 0);
    }

    lv_draw_vector_dsc_set_fill_color(vector_dsc, glyph_dsc->color);
    lv_draw_vector_dsc_set_fill_opa(vector_dsc, glyph_dsc->opa);
    lv_draw_vector_dsc_add_path(vector_dsc, paths);

    lv_area_t old_area;
    lv_area_t letter_coords;

    /*Render vector path(s) - set the clip area so that it matches
     *the size of the temporary buffer used to render the glyph path(s)*/
    lv_memcpy(&old_area, &t->clip_area, sizeof(lv_area_t));
    lv_memcpy(&t->clip_area, &buf_area, sizeof(lv_area_t));

    /*Can't call lv_draw_vector() as it would create a new draw task while
     *the main thread also can create draw tasks. So create a dummy draw task
     *manually to draw the outline*/
    if(vector_dsc->task_list) {
        vector_dsc->base.layer = vector_dsc->base.layer;
        lv_draw_task_t dummy_t;
        lv_memzero(&dummy_t, sizeof(lv_draw_task_t));
        dummy_t.area = vector_dsc->base.layer->_clip_area;
        dummy_t._real_area = vector_dsc->base.layer->_clip_area;
        dummy_t.clip_area = vector_dsc->base.layer->_clip_area;
        dummy_t.target_layer = vector_dsc->base.layer;
        dummy_t.type = LV_DRAW_TASK_TYPE_VECTOR;
        dummy_t.opa = LV_OPA_COVER;
        dummy_t.draw_dsc = vector_dsc;
        lv_draw_sw_vector(&dummy_t, dummy_t.draw_dsc);
    }

    /*Restore previous draw area of the entire text label*/
    lv_memcpy(&t->clip_area, &old_area, sizeof(lv_area_t));

    lv_memcpy(&letter_coords, glyph_dsc->letter_coords, sizeof(lv_area_t));
    lv_area_set_width(&letter_coords, w);
    lv_area_set_height(&letter_coords, h);

    lv_draw_image_dsc_t img_dsc;

    lv_draw_image_dsc_init(&img_dsc);
    img_dsc.src = draw_buf;
    lv_draw_sw_image(t, &img_dsc, &letter_coords);

    lv_draw_vector_dsc_delete(vector_dsc);
    lv_draw_buf_destroy(draw_buf);

}

/* Build the inside and outside vector paths for a glyph based
 * on the received outline events emitted by lv_freetype_outline.c */
static void freetype_outline_event_cb(lv_event_t * e)
{
    lv_freetype_outline_event_param_t * param = lv_event_get_param(e);

    switch(lv_event_get_code(e)) {
        case LV_EVENT_CREATE: {
                /*Create the inside path*/
                param->outline = lv_vector_path_create(LV_VECTOR_PATH_QUALITY_HIGH);
                break;
            }

        case LV_EVENT_DELETE: {
                lv_vector_path_clear(param->outline);
                lv_vector_path_delete(param->outline);
                break;
            }

        case LV_EVENT_INSERT: {
                lv_fpoint_t pnt;
                lv_fpoint_t ctrl_pnt1;
                lv_fpoint_t ctrl_pnt2;
                lv_vector_path_t * path = param->outline;

                switch(param->type) {
                    case LV_FREETYPE_OUTLINE_MOVE_TO:
                        pnt.x = LV_FREETYPE_F26DOT6_TO_FLOAT(param->to.x);
                        pnt.y = LV_FREETYPE_F26DOT6_TO_FLOAT(param->to.y);
                        lv_vector_path_move_to(path, &pnt);
                        break;

                    case LV_FREETYPE_OUTLINE_LINE_TO:
                        pnt.x = LV_FREETYPE_F26DOT6_TO_FLOAT(param->to.x);
                        pnt.y = LV_FREETYPE_F26DOT6_TO_FLOAT(param->to.y);
                        lv_vector_path_line_to(path, &pnt);
                        break;

                    case LV_FREETYPE_OUTLINE_CUBIC_TO:
                        pnt.x = LV_FREETYPE_F26DOT6_TO_FLOAT(param->to.x);
                        pnt.y = LV_FREETYPE_F26DOT6_TO_FLOAT(param->to.y);
                        ctrl_pnt1.x = LV_FREETYPE_F26DOT6_TO_FLOAT(param->control1.x);
                        ctrl_pnt1.y = LV_FREETYPE_F26DOT6_TO_FLOAT(param->control1.y);
                        ctrl_pnt2.x = LV_FREETYPE_F26DOT6_TO_FLOAT(param->control2.x);
                        ctrl_pnt2.y = LV_FREETYPE_F26DOT6_TO_FLOAT(param->control2.y);
                        lv_vector_path_cubic_to(path, &ctrl_pnt1, &ctrl_pnt2, &pnt);
                        break;

                    case LV_FREETYPE_OUTLINE_CONIC_TO:
                        pnt.x = LV_FREETYPE_F26DOT6_TO_FLOAT(param->to.x);
                        pnt.y = LV_FREETYPE_F26DOT6_TO_FLOAT(param->to.y);
                        ctrl_pnt1.x = LV_FREETYPE_F26DOT6_TO_FLOAT(param->control1.x);
                        ctrl_pnt1.y = LV_FREETYPE_F26DOT6_TO_FLOAT(param->control1.y);
                        lv_vector_path_quad_to(path, &ctrl_pnt1, &pnt);
                        break;
                    case LV_FREETYPE_OUTLINE_END:
                        /* It's not necessary to close the path */
                        break;
                }
                break;
            }
        default:
            LV_LOG_WARN("Invalid event code");
    }
}

#endif /* LV_USE_FREETYPE && LV_USE_VECTOR_GRAPHIC */

#endif /*LV_USE_DRAW_SW*/
