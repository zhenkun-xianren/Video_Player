#include "boot_image.h"
#include "bsp_boot.h"
#include "mic_test_board.h"
#include "stm32h7xx.h"

/** @brief 启动旧独立镜像的录音测试循环。@return 应用持续运行。 */
int main(void)
{
    SCB->VTOR = BOOT_APP_BASE;
    __DSB();
    __ISB();
    const BspBootResult board = BspBoot_Init();
    MicTestBoard_Init(board == BSP_BOOT_OK);
    if (board != BSP_BOOT_OK)
        BspBoot_Fail(board);
    for (;;)
    {
        (void)MicTestBoard_Poll();
        BspBoot_Idle();
    }
}
