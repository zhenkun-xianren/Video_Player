/**
 * @file lv_draw_sw_fill.c
 *
 */

/*********************
 *      INCLUDES
 *********************/
#include "../../misc/lv_area_private.h"
#include "lv_draw_sw_mask_private.h"
#include "../lv_draw_private.h"
#include "lv_draw_sw.h"
#include "lvgl_lcd_tuning.h"
#if LV_USE_DRAW_SW

#include "blend/lv_draw_sw_blend_private.h"
#include "lv_draw_sw_grad.h"
#include "../../misc/lv_text_ap.h"
#if LVGL_FRAME_PIPELINE && LVGL_DMA2D_RASTER && LV_USE_DRAW_SW && LV_USE_OS == LV_OS_NONE && LV_DRAW_SW_DRAW_UNIT_CNT == 1
#include "../../display/lv_display_private.h"
#include "bsp_lcd.h"
#include "bsp_video.h"
#endif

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

#if LVGL_ROUNDED_FILL_CACHE && LV_DRAW_SW_COMPLEX && LV_USE_OS == LV_OS_NONE && LV_DRAW_SW_DRAW_UNIT_CNT == 1
#define ROUND_FILL_CACHE_ENABLED 1
#define ROUND_FILL_SLOTS 4U
#define ROUND_FILL_MAX_RADIUS 32U
#define ROUND_FILL_MASK_BYTES (4U * ROUND_FILL_MAX_RADIUS * ROUND_FILL_MAX_RADIUS)

__attribute__((aligned(32), section(".bss.lvgl_round_fill_masks")))
static lv_opa_t round_fill_masks[ROUND_FILL_SLOTS][ROUND_FILL_MASK_BYTES];
static struct {
    uint32_t radius;
    uint32_t use;
} round_fill_entries[ROUND_FILL_SLOTS];
static uint32_t round_fill_use;

static const lv_opa_t * round_fill_mask(uint32_t radius)
{
    const uint32_t now = ++round_fill_use;
    uint32_t slot = 0;
    for(uint32_t i = 0; i < ROUND_FILL_SLOTS; i++) {
        if(round_fill_entries[i].radius == radius) {
            round_fill_entries[i].use = now;
            return round_fill_masks[i];
        }
        if(round_fill_entries[i].radius == 0 ||
           now - round_fill_entries[i].use > now - round_fill_entries[slot].use) slot = i;
    }

    const int32_t side = (int32_t)radius * 2;
    const lv_area_t square = {0, 0, side - 1, side - 1};
    lv_draw_sw_mask_radius_param_t param;
    if(lv_draw_sw_mask_radius_init(&param, &square, (int32_t)radius, false) != LV_RESULT_OK) return NULL;
    void * masks[] = {&param, NULL};
    lv_opa_t * const cached = round_fill_masks[slot];
    for(uint32_t y = 0; y < radius; y++) {
        lv_opa_t * row = cached + y * side;
        lv_memset(row, 255, side);
        if(lv_draw_sw_mask_apply(masks, row, 0, (int32_t)y, side) == LV_DRAW_SW_MASK_RES_TRANSP) {
            lv_memzero(row, side);
        }
        lv_memcpy(cached + (side - 1 - y) * side, row, side);
    }

    lv_draw_sw_mask_free_param(&param);
    round_fill_entries[slot].radius = radius;
    round_fill_entries[slot].use = now;
    return cached;
}

static bool draw_round_fill(lv_draw_task_t * task, const lv_area_t * coords, lv_color_t color, int32_t radius)
{
    const lv_opa_t * mask = round_fill_mask((uint32_t)radius);
    if(mask == NULL) return false;

    lv_area_t area = {coords->x1, coords->y1 + radius, coords->x2, coords->y2 - radius};
    lv_draw_sw_blend_dsc_t blend = {0};
    blend.color = color;
    blend.opa = LV_OPA_COVER;
    blend.blend_area = &area;
    lv_draw_sw_blend(task, &blend);

    area.x1 = coords->x1 + radius;
    area.x2 = coords->x2 - radius;
    if(area.x1 <= area.x2) {
        area.y1 = coords->y1;
        area.y2 = coords->y1 + radius - 1;
        lv_draw_sw_blend(task, &blend);
        area.y1 = coords->y2 - radius + 1;
        area.y2 = coords->y2;
        lv_draw_sw_blend(task, &blend);
    }

    /* Map the four corners to the corresponding quadrant of the same mask. */
    lv_area_t mask_area;
    blend.mask_area = &mask_area;
    blend.mask_buf = mask;
    blend.mask_stride = radius * 2;
    blend.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;
    for(uint32_t corner = 0; corner < 4; corner++) {
        const bool right = (corner & 1U) != 0;
        const bool bottom = (corner & 2U) != 0;
        area.x1 = right ? coords->x2 - radius + 1 : coords->x1;
        area.y1 = bottom ? coords->y2 - radius + 1 : coords->y1;
        area.x2 = area.x1 + radius - 1;
        area.y2 = area.y1 + radius - 1;
        if(lv_area_is_out(&area, &task->clip_area, 0)) continue;
        mask_area.x1 = area.x1 - (right ? radius : 0);
        mask_area.y1 = area.y1 - (bottom ? radius : 0);
        mask_area.x2 = mask_area.x1 + radius * 2 - 1;
        mask_area.y2 = mask_area.y1 + radius * 2 - 1;
        lv_draw_sw_blend(task, &blend);
    }
    return true;
}
#endif

#if LVGL_FRAME_PIPELINE && LVGL_DMA2D_RASTER && LV_USE_DRAW_SW && LV_USE_OS == LV_OS_NONE && LV_DRAW_SW_DRAW_UNIT_CNT == 1
bool lv_draw_sw_can_defer_strip_fill(const lv_draw_task_t * task)
{
    if(task->type != LV_DRAW_TASK_TYPE_FILL) return false;
    const lv_draw_fill_dsc_t * dsc = task->draw_dsc;
    if(dsc->radius != 0 || dsc->grad.dir != LV_GRAD_DIR_NONE || dsc->opa <= LV_OPA_MIN || dsc->opa >= LV_OPA_MAX) {
        return false;
    }

    const lv_layer_t * layer = task->target_layer;
    const lv_display_t * display = layer->display;
    const lv_area_t * strip = &layer->buf_area;
    return display != NULL && display->layer_head == layer && display->rotation == LV_DISPLAY_ROTATION_0 &&
           display->render_mode == LV_DISPLAY_RENDER_MODE_PARTIAL &&
           layer->color_format == LV_COLOR_FORMAT_RGB565 && layer->draw_buf != NULL &&
           layer->draw_buf->header.stride == BSP_LCD_WIDTH * 2U &&
           lv_area_get_width(strip) == BSP_LCD_WIDTH && lv_area_get_height(strip) >= 8 &&
           lv_area_is_in(strip, &task->area, 0) && lv_area_is_in(strip, &task->clip_area, 0) &&
           BspVideo_IsBlendStrip(layer->draw_buf->data) &&
           lv_draw_sw_get_blend_handler(LV_COLOR_FORMAT_RGB565) == NULL;
}
#endif

void lv_draw_sw_fill(lv_draw_task_t * t, lv_draw_fill_dsc_t * dsc, const lv_area_t * coords)
{
    if(dsc->opa <= LV_OPA_MIN) return;

    lv_area_t bg_coords;
    bg_coords = *coords;

    lv_area_t clipped_coords;
    if(!lv_area_intersect(&clipped_coords, &bg_coords, &t->clip_area)) return;

    lv_grad_dir_t grad_dir = dsc->grad.dir;
    lv_color_t bg_color    = grad_dir == LV_GRAD_DIR_NONE ? dsc->color : dsc->grad.stops[0].color;

    lv_draw_sw_blend_dsc_t blend_dsc = {0};
    blend_dsc.color = bg_color;

    /*Most simple case: just a plain rectangle*/
    if(dsc->radius == 0 && (grad_dir == LV_GRAD_DIR_NONE)) {
#if LVGL_FRAME_PIPELINE && LVGL_DMA2D_RASTER && LV_USE_DRAW_SW && LV_USE_OS == LV_OS_NONE && LV_DRAW_SW_DRAW_UNIT_CNT == 1
        const lv_layer_t * layer = t->target_layer;
        /* A later task must see the materialized fill. Defer only the final task. */
        if(t->next == NULL && layer->draw_task_head == t && layer->all_tasks_added &&
           coords == &t->area && dsc == t->draw_dsc && lv_draw_sw_can_defer_strip_fill(t) &&
           BspVideo_DeferStripBlend(layer->draw_buf->data, (uint16_t)lv_area_get_width(&layer->buf_area),
                                   (uint16_t)lv_area_get_height(&layer->buf_area),
                                   lv_color_to_u16(bg_color), dsc->opa)) {
            return;
        }
#endif
        blend_dsc.blend_area = &bg_coords;
        blend_dsc.opa = dsc->opa;
        lv_draw_sw_blend(t, &blend_dsc);
        return;
    }

    /*Complex case: there is gradient, mask, or radius*/
#if LV_DRAW_SW_COMPLEX == 0
    LV_LOG_WARN("Can't draw complex rectangle because LV_DRAW_SW_COMPLEX = 0");
#else
    lv_opa_t opa = dsc->opa >= LV_OPA_MAX ? LV_OPA_COVER : dsc->opa;

    /*Get the real radius. Can't be larger than the half of the shortest side */
    int32_t coords_bg_w = lv_area_get_width(&bg_coords);
    int32_t coords_bg_h = lv_area_get_height(&bg_coords);
    int32_t short_side = LV_MIN(coords_bg_w, coords_bg_h);
    int32_t rout = LV_MIN(dsc->radius, short_side >> 1);

#if ROUND_FILL_CACHE_ENABLED
    if(grad_dir == LV_GRAD_DIR_NONE && opa == LV_OPA_COVER && rout > 0 &&
       (uint32_t)rout <= ROUND_FILL_MAX_RADIUS && t->target_layer->color_format == LV_COLOR_FORMAT_RGB565 &&
       !lv_draw_sw_get_blend_handler(LV_COLOR_FORMAT_RGB565) && draw_round_fill(t, coords, bg_color, rout)) {
        return;
    }
#endif

    /*Add a radius mask if there is a radius*/
    int32_t clipped_w = lv_area_get_width(&clipped_coords);
    lv_opa_t * mask_buf = NULL;
    lv_draw_sw_mask_radius_param_t mask_rout_param;
    void * mask_list[2] = {NULL, NULL};
    if(rout > 0) {
        mask_buf = lv_malloc(clipped_w);
        lv_draw_sw_mask_radius_init(&mask_rout_param, &bg_coords, rout, false);
        mask_list[0] = &mask_rout_param;
    }

    int32_t h;

    lv_area_t blend_area;
    blend_area.x1 = clipped_coords.x1;
    blend_area.x2 = clipped_coords.x2;

    blend_dsc.mask_buf = mask_buf;
    blend_dsc.blend_area = &blend_area;
    blend_dsc.mask_area = &blend_area;
    blend_dsc.opa = LV_OPA_COVER;

    /*Get gradient if appropriate*/
    lv_draw_sw_grad_calc_t * grad = lv_draw_sw_grad_get(&dsc->grad, coords_bg_w, coords_bg_h);
    lv_opa_t * grad_opa_map = NULL;
    bool transp = false;
    if(grad && grad_dir >= LV_GRAD_DIR_HOR) {
        blend_dsc.src_area = &blend_area;
        blend_dsc.src_buf = grad->color_map + clipped_coords.x1 - bg_coords.x1;
        uint32_t s;
        for(s = 0; s < dsc->grad.stops_count; s++) {
            if(dsc->grad.stops[s].opa != LV_OPA_COVER) {
                transp = true;
                break;
            }
        }
        if(grad_dir == LV_GRAD_DIR_HOR) {
            if(transp) grad_opa_map = grad->opa_map + clipped_coords.x1 - bg_coords.x1;
        }
        blend_dsc.src_color_format = LV_COLOR_FORMAT_RGB888;
    }

#if LV_USE_DRAW_SW_COMPLEX_GRADIENTS

    /*Prepare complex gradient*/
    if(grad_dir >= LV_GRAD_DIR_LINEAR) {
        LV_ASSERT_NULL(grad);
        switch(grad_dir) {
            case LV_GRAD_DIR_LINEAR:
                lv_draw_sw_grad_linear_setup(&dsc->grad, coords);
                break;
            case LV_GRAD_DIR_RADIAL:
                lv_draw_sw_grad_radial_setup(&dsc->grad, coords);
                break;
            case LV_GRAD_DIR_CONICAL:
                lv_draw_sw_grad_conical_setup(&dsc->grad, coords);
                break;
            default:
                LV_LOG_WARN("Gradient type is not supported");
                return;
        }
        blend_dsc.src_area = &blend_area;
        /* For complex gradients we reuse the color map buffer for the pixel data */
        blend_dsc.src_buf = grad->color_map;
        grad_opa_map = grad->opa_map;
    }
#endif

    /* Draw the top of the rectangle line by line and mirror it to the bottom. */
    for(h = 0; h < rout; h++) {
        int32_t top_y = bg_coords.y1 + h;
        int32_t bottom_y = bg_coords.y2 - h;
        if(top_y < clipped_coords.y1 && bottom_y > clipped_coords.y2) continue;   /*This line is clipped now*/

        bool preblend = false;

        /* Initialize the mask to opa instead of 0xFF and blend with LV_OPA_COVER.
         * It saves calculating the final opa in lv_draw_sw_blend*/
        lv_memset(mask_buf, opa, clipped_w);
        blend_dsc.mask_res = lv_draw_sw_mask_apply(mask_list, mask_buf, blend_area.x1, top_y, clipped_w);
        if(blend_dsc.mask_res == LV_DRAW_SW_MASK_RES_FULL_COVER) blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;

        bool hor_grad_processed = false;
        if(top_y >= clipped_coords.y1) {
            blend_area.y1 = top_y;
            blend_area.y2 = top_y;

            switch(grad_dir) {
                case LV_GRAD_DIR_VER:
                    LV_ASSERT_NULL(grad);
                    blend_dsc.color = grad->color_map[top_y - bg_coords.y1];
                    blend_dsc.opa = grad->opa_map[top_y - bg_coords.y1];
                    break;
                case LV_GRAD_DIR_HOR:
                    hor_grad_processed = true;
                    preblend = grad_opa_map != NULL;
                    break;
#if LV_USE_DRAW_SW_COMPLEX_GRADIENTS
                case LV_GRAD_DIR_LINEAR:
                    lv_draw_sw_grad_linear_get_line(&dsc->grad, clipped_coords.x1 - bg_coords.x1, top_y - bg_coords.y1, coords_bg_w, grad);
                    preblend = true;
                    break;
                case LV_GRAD_DIR_RADIAL:
                    lv_draw_sw_grad_radial_get_line(&dsc->grad, clipped_coords.x1 - bg_coords.x1, top_y - bg_coords.y1, coords_bg_w, grad);
                    preblend = true;
                    break;
                case LV_GRAD_DIR_CONICAL:
                    lv_draw_sw_grad_conical_get_line(&dsc->grad, clipped_coords.x1 - bg_coords.x1, top_y - bg_coords.y1, coords_bg_w, grad);
                    preblend = true;
                    break;
#endif
                default:
                    break;
            }
            /* pre-blend the mask */
            if(preblend) {
                int32_t i;
                for(i = 0; i < clipped_w; i++) {
                    if(grad_opa_map[i] < LV_OPA_MAX) mask_buf[i] = (mask_buf[i] * grad_opa_map[i]) >> 8;
                }
                blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;
            }
            lv_draw_sw_blend(t, &blend_dsc);
        }

        if(bottom_y <= clipped_coords.y2) {
            blend_area.y1 = bottom_y;
            blend_area.y2 = bottom_y;

            switch(grad_dir) {
                case LV_GRAD_DIR_VER:
                    LV_ASSERT_NULL(grad);
                    blend_dsc.color = grad->color_map[bottom_y - bg_coords.y1];
                    blend_dsc.opa = grad->opa_map[bottom_y - bg_coords.y1];
                    break;
                case LV_GRAD_DIR_HOR:
                    preblend = !hor_grad_processed && (grad_opa_map != NULL);
                    break;
#if LV_USE_DRAW_SW_COMPLEX_GRADIENTS
                case LV_GRAD_DIR_LINEAR:
                    lv_draw_sw_grad_linear_get_line(&dsc->grad, clipped_coords.x1 - bg_coords.x1, bottom_y - bg_coords.y1, coords_bg_w,
                                                    grad);
                    preblend = true;
                    break;
                case LV_GRAD_DIR_RADIAL:
                    lv_draw_sw_grad_radial_get_line(&dsc->grad, clipped_coords.x1 - bg_coords.x1, bottom_y - bg_coords.y1, coords_bg_w,
                                                    grad);
                    preblend = true;
                    break;
                case LV_GRAD_DIR_CONICAL:
                    lv_draw_sw_grad_conical_get_line(&dsc->grad, clipped_coords.x1 - bg_coords.x1, bottom_y - bg_coords.y1, coords_bg_w,
                                                     grad);
                    preblend = true;
                    break;
#endif
                default:
                    break;
            }
            /* pre-blend the mask */
            if(preblend) {
                int32_t i;
                if(grad_dir >= LV_GRAD_DIR_LINEAR) {
                    /*Need to generate the mask again, because we have mixed in the upper part of the gradient*/
                    lv_memset(mask_buf, opa, clipped_w);
                    blend_dsc.mask_res = lv_draw_sw_mask_apply(mask_list, mask_buf, blend_area.x1, top_y, clipped_w);
                    if(blend_dsc.mask_res == LV_DRAW_SW_MASK_RES_FULL_COVER) blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;
                }
                for(i = 0; i < clipped_w; i++) {
                    if(grad_opa_map[i] < LV_OPA_MAX) mask_buf[i] = (mask_buf[i] * grad_opa_map[i]) >> 8;
                }
                blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;
            }
            lv_draw_sw_blend(t, &blend_dsc);
        }
    }

    /* Draw the center of the rectangle.*/

    /*If no gradient, the center is a simple rectangle*/
    if(grad_dir == LV_GRAD_DIR_NONE) {
        blend_area.y1 = bg_coords.y1 + rout;
        blend_area.y2 = bg_coords.y2 - rout;
        blend_dsc.opa = opa;
        blend_dsc.mask_buf = NULL;
        lv_draw_sw_blend(t, &blend_dsc);
    }
    /*With gradient draw line by line*/
    else {
        blend_dsc.opa = opa;
        switch(grad_dir) {
            case LV_GRAD_DIR_VER:
                blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_FULL_COVER;
                break;
            case LV_GRAD_DIR_HOR:
                blend_dsc.mask_res = LV_DRAW_SW_MASK_RES_CHANGED;
                blend_dsc.mask_buf = grad_opa_map;
                break;
            case LV_GRAD_DIR_LINEAR:
            case LV_GRAD_DIR_RADIAL:
            case LV_GRAD_DIR_CONICAL:
                blend_dsc.mask_res = transp ? LV_DRAW_SW_MASK_RES_CHANGED : LV_DRAW_SW_MASK_RES_FULL_COVER;
                blend_dsc.mask_buf = grad_opa_map;
                break;
            default:
                break;
        }

        int32_t h_start = LV_MAX(bg_coords.y1 + rout, clipped_coords.y1);
        int32_t h_end = LV_MIN(bg_coords.y2 - rout, clipped_coords.y2);
        for(h = h_start; h <= h_end; h++) {
            blend_area.y1 = h;
            blend_area.y2 = h;

            switch(grad_dir) {
                case LV_GRAD_DIR_VER:
                    LV_ASSERT_NULL(grad);
                    blend_dsc.color = grad->color_map[h - bg_coords.y1];
                    if(opa >= LV_OPA_MAX) blend_dsc.opa = grad->opa_map[h - bg_coords.y1];
                    else blend_dsc.opa = LV_OPA_MIX2(grad->opa_map[h - bg_coords.y1], opa);
                    break;
#if LV_USE_DRAW_SW_COMPLEX_GRADIENTS
                case LV_GRAD_DIR_LINEAR:
                    lv_draw_sw_grad_linear_get_line(&dsc->grad, clipped_coords.x1 - bg_coords.x1, h - bg_coords.y1, coords_bg_w, grad);
                    break;
                case LV_GRAD_DIR_RADIAL:
                    lv_draw_sw_grad_radial_get_line(&dsc->grad, clipped_coords.x1 - bg_coords.x1, h - bg_coords.y1, coords_bg_w, grad);
                    break;
                case LV_GRAD_DIR_CONICAL:
                    lv_draw_sw_grad_conical_get_line(&dsc->grad, clipped_coords.x1 - bg_coords.x1, h - bg_coords.y1, coords_bg_w, grad);
                    break;
#endif
                default:
                    break;
            }
            lv_draw_sw_blend(t, &blend_dsc);
        }
    }

    if(mask_buf) {
        lv_free(mask_buf);
        lv_draw_sw_mask_free_param(&mask_rout_param);
    }
    if(grad) {
        lv_draw_sw_grad_cleanup(grad);
    }
#if LV_USE_DRAW_SW_COMPLEX_GRADIENTS
    if(grad_dir >= LV_GRAD_DIR_LINEAR) {
        switch(grad_dir) {
            case LV_GRAD_DIR_LINEAR:
                lv_draw_sw_grad_linear_cleanup(&dsc->grad);
                break;
            case LV_GRAD_DIR_RADIAL:
                lv_draw_sw_grad_radial_cleanup(&dsc->grad);
                break;
            case LV_GRAD_DIR_CONICAL:
                lv_draw_sw_grad_conical_cleanup(&dsc->grad);
                break;
            default:
                break;
        }
    }
#endif

#endif
}

#endif /*LV_USE_DRAW_SW*/
