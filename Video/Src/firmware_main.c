#include "app_video.h"
#include "board_video.h"
#include "bsp_boot.h"

/** @brief 初始化板级资源，启动并执行所选的裸机业务。
 *  @return 固件正常运行时持续执行。 */
int main(void)
{
    /* 入口永久运行，设备句柄集合随该栈帧保持有效。 */
    VideoDevices devices;
    BspBootResult result = BspBoot_Init();
    if (result != BSP_BOOT_OK)
        BspBoot_Fail(result);
    if (!BoardVideo_Bind(&devices))
        BspBoot_Fail(BSP_BOOT_ASSEMBLY);
    if (!AppVideo_Start(&devices))
        BspBoot_Fail(BSP_BOOT_APP);

    for (;;)
    {
        if (!AppVideo_Poll(&devices))
            BspBoot_Fail(BSP_BOOT_APP);
    }
}
