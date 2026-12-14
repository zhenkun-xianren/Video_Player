#include "bsp_gpio.h"
#include "stm32h7xx.h"

#define GPIO_PIN_COUNT     16U
#define GPIO_FIELD_MASK    3UL
#define GPIO_AF_MASK       15UL
#define GPIO_AF_SWD        0UL
#define GPIO_AF_FMC       12UL
#define GPIO_SPEED_FMC     3UL
#define GPIO_SPEED_SWD     1UL
#define GPIO_PULL_NONE     0UL
#define GPIO_PULL_UP       1UL
#define GPIO_PULL_DOWN     2UL
#define GPIO_MODER_INPUT   0UL
#define GPIO_MODER_OUTPUT  1UL
#define GPIO_MODER_AF      2UL
#define SWDIO_PIN         13U
#define SWCLK_PIN         14U

/** @brief 端口寄存器及其 AHB4 时钟门。 */
typedef struct
{
    GPIO_TypeDef *regs; /**< GPIO 寄存器地址。 */
    uint32_t clock;     /**< RCC 端口时钟使能位。 */
} GpioPort;

static const GpioPort s_ports[BSP_GPIO_PORT_COUNT] =
{
    {GPIOA, RCC_AHB4ENR_GPIOAEN}, {GPIOB, RCC_AHB4ENR_GPIOBEN},
    {GPIOC, RCC_AHB4ENR_GPIOCEN}, {GPIOD, RCC_AHB4ENR_GPIODEN},
    {GPIOE, RCC_AHB4ENR_GPIOEEN}, {GPIOF, RCC_AHB4ENR_GPIOFEN},
    {GPIOG, RCC_AHB4ENR_GPIOGEN}, {GPIOH, RCC_AHB4ENR_GPIOHEN},
    {GPIOI, RCC_AHB4ENR_GPIOIEN}
};

/** @brief 配置本板引脚并核对读回。 @param port 端口号。 @param pin 脚号。
 *  @param mode GPIO 模式。 @param initial_level 初始电平。
 *  @param af 指定的复用编号。 @return 成功时返回 true。 */
static bool ConfigurePin(BspGpioPortId port, unsigned pin, BspGpioMode mode,
                         BspGpioInitialLevel initial_level, uint32_t af)
{
    GPIO_TypeDef *gpio;
    uint32_t shift;
    uint32_t mask;
    uint32_t af_shift;
    uint32_t pull = GPIO_PULL_NONE;
    uint32_t speed = GPIO_SPEED_FMC;
    uint32_t mode_bits;
    uint32_t bit;

    if ((unsigned)port >= BSP_GPIO_PORT_COUNT || pin >= GPIO_PIN_COUNT)
    {
        return false;
    }
    if (mode == BSP_GPIO_MODE_PUSH_PULL_OUTPUT)
    {
        if (initial_level != BSP_GPIO_INITIAL_LOW && initial_level != BSP_GPIO_INITIAL_HIGH)
        {
            return false;
        }
        mode_bits = GPIO_MODER_OUTPUT;
    }
    else if (mode == BSP_GPIO_MODE_FLOATING_INPUT && initial_level == BSP_GPIO_INITIAL_KEEP)
    {
        mode_bits = GPIO_MODER_INPUT;
    }
    else if (mode == BSP_GPIO_MODE_AF_PUSH_PULL_OUTPUT && initial_level == BSP_GPIO_INITIAL_KEEP)
    {
        mode_bits = GPIO_MODER_AF;
        if (port == BSP_GPIO_PORT_A && (pin == SWDIO_PIN || pin == SWCLK_PIN))
        {
            af = GPIO_AF_SWD;
            pull = pin == SWDIO_PIN ? GPIO_PULL_UP : GPIO_PULL_DOWN;
            speed = GPIO_SPEED_SWD;
        }
    }
    else
    {
        return false;
    }

    gpio = s_ports[port].regs;
    RCC->AHB4ENR |= s_ports[port].clock;
    (void)RCC->AHB4ENR;
    bit = 1UL << pin;
    shift = pin * 2U;
    mask = GPIO_FIELD_MASK << shift;
    if (mode_bits == GPIO_MODER_OUTPUT)
    {
        /* 先预置锁存电平，避免切换模式时产生错误片选脉冲。 */
        gpio->BSRR = initial_level == BSP_GPIO_INITIAL_HIGH ? bit : bit << 16U;
    }
    gpio->OTYPER &= ~bit;
    gpio->OSPEEDR = (gpio->OSPEEDR & ~mask) | (speed << shift);
    gpio->PUPDR = (gpio->PUPDR & ~mask) | (pull << shift);
    af_shift = (pin % 8U) * 4U;
    if (mode_bits == GPIO_MODER_AF)
    {
        gpio->AFR[pin / 8U] = (gpio->AFR[pin / 8U] & ~(GPIO_AF_MASK << af_shift)) |
                              (af << af_shift);
    }
    gpio->MODER = (gpio->MODER & ~mask) | (mode_bits << shift);
    return (gpio->MODER & mask) == (mode_bits << shift) &&
           (gpio->PUPDR & mask) == (pull << shift) &&
           (gpio->OTYPER & bit) == 0U &&
           (gpio->OSPEEDR & mask) == (speed << shift) &&
           (mode_bits != GPIO_MODER_AF ||
            ((gpio->AFR[pin / 8U] >> af_shift) & GPIO_AF_MASK) == af) &&
           (mode_bits != GPIO_MODER_OUTPUT ||
            ((gpio->ODR & bit) != 0U) == (initial_level == BSP_GPIO_INITIAL_HIGH));
}

/** @brief 按本板默认复用初始化单个引脚。 @param port 端口编号。 @param pin 脚号。
 *  @param mode GPIO 模式。 @param initial_level 输出初始电平。 @return 成功时返回 true。 */
bool BspGpio_InitPin(BspGpioPortId port, unsigned pin, BspGpioMode mode,
                     BspGpioInitialLevel initial_level)
{
    if (mode == BSP_GPIO_MODE_AF_PUSH_PULL_OUTPUT && port < BSP_GPIO_PORT_C &&
        !(port == BSP_GPIO_PORT_A && (pin == SWDIO_PIN || pin == SWCLK_PIN)))
    {
        return false;
    }
    return ConfigurePin(port, pin, mode, initial_level, GPIO_AF_FMC);
}

/** @brief 使用指定的 AF 配置推挽复用输出。 @param port 端口编号。
 *  @param pin 脚号。 @param af 复用编号。 @return 配置成功时返回 true。 */
bool BspGpio_InitAlternatePin(BspGpioPortId port, unsigned pin, unsigned af)
{
    if (af > GPIO_AF_MASK ||
        (port == BSP_GPIO_PORT_A && (pin == SWDIO_PIN || pin == SWCLK_PIN)))
    {
        return false;
    }
    return ConfigurePin(port, pin, BSP_GPIO_MODE_AF_PUSH_PULL_OUTPUT, BSP_GPIO_INITIAL_KEEP, af);
}

/** @brief 用 BSRR 更新已初始化的普通推挽输出。 @param port 端口编号。
 *  @param pin 脚号。 @param high true 表示物理高电平。 @return 锁存读回一致时返回 true。 */
bool BspGpio_WritePin(BspGpioPortId port, unsigned pin, bool high)
{
    if ((unsigned)port >= BSP_GPIO_PORT_COUNT || pin >= GPIO_PIN_COUNT ||
        (RCC->AHB4ENR & s_ports[port].clock) == 0U)
    {
        return false;
    }

    GPIO_TypeDef *gpio = s_ports[port].regs;
    uint32_t bit = 1UL << pin;
    if (((gpio->MODER >> (2U * pin)) & GPIO_FIELD_MASK) != GPIO_MODER_OUTPUT)
    {
        return false;
    }
    gpio->BSRR = high ? bit : bit << GPIO_PIN_COUNT;
    return ((gpio->ODR & bit) != 0U) == high;
}

/** @brief 在系统时钟切换前保留 SWD 并关闭 JTAG 独占引脚。 @return 成功时返回 true。 */
bool BspGpio_InitSwd(void)
{
    return BspGpio_InitPin(BSP_GPIO_PORT_A, SWDIO_PIN, BSP_GPIO_MODE_AF_PUSH_PULL_OUTPUT,
                           BSP_GPIO_INITIAL_KEEP) &&
           BspGpio_InitPin(BSP_GPIO_PORT_A, SWCLK_PIN, BSP_GPIO_MODE_AF_PUSH_PULL_OUTPUT,
                           BSP_GPIO_INITIAL_KEEP) &&
           BspGpio_InitPin(BSP_GPIO_PORT_A, 15U, BSP_GPIO_MODE_FLOATING_INPUT,
                           BSP_GPIO_INITIAL_KEEP) &&
           BspGpio_InitPin(BSP_GPIO_PORT_B, 3U, BSP_GPIO_MODE_FLOATING_INPUT,
                           BSP_GPIO_INITIAL_KEEP) &&
           BspGpio_InitPin(BSP_GPIO_PORT_B, 4U, BSP_GPIO_MODE_FLOATING_INPUT,
                           BSP_GPIO_INITIAL_KEEP);
}
