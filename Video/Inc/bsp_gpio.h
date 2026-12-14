#ifndef BSP_GPIO_H
#define BSP_GPIO_H

#include <stdbool.h>

/** @brief 本工程的 GPIO 端口编号。 */
typedef enum
{
    BSP_GPIO_PORT_A, BSP_GPIO_PORT_B, BSP_GPIO_PORT_C, BSP_GPIO_PORT_D,
    BSP_GPIO_PORT_E, BSP_GPIO_PORT_F, BSP_GPIO_PORT_G, BSP_GPIO_PORT_H,
    BSP_GPIO_PORT_I,
    BSP_GPIO_PORT_COUNT
} BspGpioPortId;

/** @brief 板级 GPIO 接口支持的模式。 */
typedef enum
{
    BSP_GPIO_MODE_FLOATING_INPUT,
    BSP_GPIO_MODE_PUSH_PULL_OUTPUT,
    BSP_GPIO_MODE_AF_PUSH_PULL_OUTPUT
} BspGpioMode;

/** @brief GPIO 切换到输出前的锁存电平。 */
typedef enum
{
    BSP_GPIO_INITIAL_KEEP,
    BSP_GPIO_INITIAL_LOW,
    BSP_GPIO_INITIAL_HIGH
} BspGpioInitialLevel;

/**
 * @brief 配置并读回本板 GPIO 状态，端口 A 的调试复用为 AF0，C～H 的 FMC 复用为 AF12。
 * @param port GPIO 端口编号。
 * @param pin 端口内引脚编号，0 至 15。
 * @param mode 要配置的模式。
 * @param initial_level 推挽输出须指定高或低，其余模式须指定 KEEP。
 * @return 配置读回一致返回 true，参数或读回出错返回 false。
 */
bool BspGpio_InitPin(BspGpioPortId port, unsigned pin, BspGpioMode mode,
                     BspGpioInitialLevel initial_level);

/** @brief 配置具有指定 AF 的推挽复用输出并核对读回。
 *  @param port 端口编号。 @param pin 引脚编号，0 至 15。
 *  @param af STM32 复用编号，0 至 15。 @return 成功时返回 true。 */
bool BspGpio_InitAlternatePin(BspGpioPortId port, unsigned pin, unsigned af);

/** @brief 更新普通推挽输出锁存值。 @param port 已配置的端口。
 *  @param pin 引脚编号，0 至 15。 @param high true 输出高电平。
 *  @return 输出锁存读回一致时返回 true。 */
bool BspGpio_WritePin(BspGpioPortId port, unsigned pin, bool high);

/** @brief 配置并验证 SWD，释放独立的 JTAG 引脚。 @return 配置成功返回 true。 */
bool BspGpio_InitSwd(void);

#endif
