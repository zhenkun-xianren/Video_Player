#ifndef BSP_BOOT_H
#define BSP_BOOT_H

#include <stdbool.h>
#include <stdint.h>

typedef enum
{
    BSP_BOOT_OK,
    BSP_BOOT_SWD,
    BSP_BOOT_HAL,
    BSP_BOOT_CLOCK,
    BSP_BOOT_ASSEMBLY,
    BSP_BOOT_APP
} BspBootResult;

extern volatile BspBootResult g_board_boot_result;

BspBootResult BspBoot_Init(void);
uint32_t BspBoot_TickMs(void);
void BspBoot_Idle(void);
void BspBoot_CleanData(void *address, uint32_t bytes);
void BspBoot_Fail(BspBootResult result);

/** @brief 复位到上电启动菜单。 */
void BspBoot_ReturnToMenu(void);

#endif
