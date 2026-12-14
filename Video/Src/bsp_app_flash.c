
#include "bsp_app_flash.h"

#include "stm32h7xx_hal.h"
#include "stm32h7xx_hal_flash.h"
#include "stm32h7xx_hal_flash_ex.h"
#include <string.h>

#define RECEIPT_MAGIC UINT32_C(0x314C4E49) /* INL1 */
#define LAUNCH_MAGIC  UINT32_C(0x314E5552) /* RUN1 */
#define BUILTIN_MAGIC UINT32_C(0x324E5552) /* RUN2 */
#define BANK2_BASE UINT32_C(0x08100000)
#define FLASH_TIMEOUT_MS 4000U
#define ITCM_FN __attribute__((section(".boot_itcm"), noinline))
#define FLASH_ERRORS FLASH_FLAG_ALL_ERRORS_BANK1

_Static_assert(BOOT_FLASH_SECTOR == FLASH_SECTOR_SIZE, "STM32H743 sector geometry");
_Static_assert(BOOT_FLASH_WORD == FLASH_NB_32BITWORD_IN_FLASHWORD * sizeof(uint32_t), "STM32H743 Flash word");

typedef struct
{
    uint32_t magic;
    uint32_t board;
    uint32_t id;
    uint32_t version;
    uint32_t length;
    uint32_t crc;
    uint32_t seal;
    uint32_t inverse;
} FlashReceipt;

typedef struct
{
    volatile uint32_t *control;
    volatile uint32_t *status;
    volatile uint32_t *clear;
    volatile uint32_t *key;
} FlashBank;

_Static_assert(sizeof(FlashReceipt) == BOOT_FLASH_WORD, "one Flash word");

extern bool BootFlashProbeWord(uint32_t address, uint32_t *out);
extern const uint8_t BootFlashProbeInstruction[];
extern const uint8_t BootFlashProbeFailed[];
extern void BootJump(uint32_t stack, uint32_t entry) __attribute__((noreturn));

/** @brief 获取目标扇区的寄存器组。@param address 片内地址。@return 对应 Bank。 */
static FlashBank BankAt(uint32_t address)
{
    if (address < BANK2_BASE)
        return (FlashBank){&FLASH->CR1, &FLASH->SR1, &FLASH->CCR1, &FLASH->KEYR1};
    return (FlashBank){&FLASH->CR2, &FLASH->SR2, &FLASH->CCR2, &FLASH->KEYR2};
}

/** @brief 在 ITCM 等待 Flash 停止。@param bank 当前 Flash Bank。
 *  @param cycles 超时上限，CPU 周期。@return 控制器已空闲；超时请求复位。 */
static ITCM_FN void WaitIdle(const FlashBank *bank, uint32_t cycles)
{
    uint32_t started = DWT->CYCCNT;
    while ((*bank->status & (FLASH_SR_QW | FLASH_SR_BSY)) != 0U)
    {
        if (DWT->CYCCNT - started >= cycles)
        {
            /* 当同一 Bank 仍忙时，保持在 ITCM 发出复位。 */
            __DSB();
            SCB->AIRCR = (UINT32_C(0x5fa) << SCB_AIRCR_VECTKEY_Pos) | SCB_AIRCR_SYSRESETREQ_Msk;
            __DSB();
            for (;;)
                __NOP();
        }
    }
}

/** @brief 从 ITCM 擦除一个应用区扇区。@param bank 目标寄存器。
 *  @param sector Bank 内扇区号。@param cycles 超时上限，CPU 周期。@return 擦除成功。 */
static ITCM_FN bool EraseSector(const FlashBank *bank, uint32_t sector, uint32_t cycles)
{
    uint32_t previous = __get_PRIMASK();
    __disable_irq();
    WaitIdle(bank, cycles);
    *bank->clear = FLASH_ERRORS | FLASH_CCR_CLR_EOP;
    *bank->control = (*bank->control & ~(FLASH_CR_PSIZE | FLASH_CR_SNB)) |
                     FLASH_VOLTAGE_RANGE_3 | FLASH_CR_SER | (sector << FLASH_CR_SNB_Pos);
    *bank->control |= FLASH_CR_START;
    WaitIdle(bank, cycles);
    *bank->control &= ~(FLASH_CR_SER | FLASH_CR_SNB);
    bool ok = (*bank->status & FLASH_ERRORS) == 0U;
    __set_PRIMASK(previous);
    return ok;
}

/** @brief 从 ITCM 写入完整 Flash 字。@param bank 目标寄存器。
 *  @param address 对齐应用区地址。@param words 片内 RAM 的 8 个字。
 *  @param cycles 超时上限，CPU 周期。@return 写入成功。 */
static ITCM_FN bool ProgramWord(const FlashBank *bank, uint32_t address, const uint32_t *words, uint32_t cycles)
{
    uint32_t previous = __get_PRIMASK();
    __disable_irq();
    WaitIdle(bank, cycles);
    *bank->clear = FLASH_ERRORS | FLASH_CCR_CLR_EOP;
    *bank->control |= FLASH_CR_PG;
    __ISB();
    __DSB();
    volatile uint32_t *dest = (volatile uint32_t *)(uintptr_t)address;
    for (uint32_t i = 0U; i < BOOT_FLASH_WORD / sizeof(uint32_t); ++i)
        dest[i] = words[i];
    __DSB();
    __ISB();
    WaitIdle(bank, cycles);
    *bank->control &= ~FLASH_CR_PG;
    bool ok = (*bank->status & FLASH_ERRORS) == 0U;
    __set_PRIMASK(previous);
    return ok;
}

/** @brief 解锁目标 Bank。@param bank 目标寄存器。@return 解锁成功。 */
static bool Unlock(const FlashBank *bank)
{
    if ((*bank->control & FLASH_CR_LOCK) != 0U)
    {
        *bank->key = FLASH_KEY1;
        *bank->key = FLASH_KEY2;
    }
    return (*bank->control & FLASH_CR_LOCK) == 0U;
}

/** @brief 校验地址后擦除应用区。@param address 扇区对齐地址。
 *  @param cycles 超时上限，CPU 周期。@return 擦除成功。 */
static bool EraseAppSector(uint32_t address, uint32_t cycles)
{
    if (address < BOOT_APP_BASE || address >= BOOT_FLASH_END || address % BOOT_FLASH_SECTOR != 0U)
        return false;
    FlashBank bank = BankAt(address);
    uint32_t start = address < BANK2_BASE ? BOOT_FLASH_BASE : BANK2_BASE;
    if (!Unlock(&bank))
        return false;
    bool ok = EraseSector(&bank, (address - start) / BOOT_FLASH_SECTOR, cycles);
    *bank.control |= FLASH_CR_LOCK;
    return ok;
}

/** @brief 用已解锁的 Bank 写应用数据。@param bank 当前 Bank。
 *  @param address 字对齐地址。@param words 准备好的 Flash 字。@param cycles 超时周期。
 *  @return 写入成功。 */
static bool WriteAppWord(const FlashBank *bank, uint32_t address, const uint32_t *words, uint32_t cycles)
{
    return address >= BOOT_APP_BASE && address <= BOOT_APP_RECEIPT && address % BOOT_FLASH_WORD == 0U &&
           ProgramWord(bank, address, words, cycles);
}

/** @brief 可恢复地读出片内应用。@param context 未使用。@param offset 相对应用区偏移。
 *  @param buffer 目的缓冲。@param length 字节数。@return 无总线故障时为 true。 */
static bool ReadInstalled(void *context, uint32_t offset, void *buffer, uint32_t length)
{
    (void)context;
    if ((offset & 3U) != 0U || offset > BOOT_FLASH_END - BOOT_APP_BASE ||
        length > BOOT_FLASH_END - BOOT_APP_BASE - offset)
        return false;

    uint8_t *out = buffer;
    while (length != 0U)
    {
        uint32_t data;
        if (!BootFlashProbeWord(BOOT_APP_BASE + offset, &data))
            return false;
        uint32_t take = length < sizeof(data) ? length : sizeof(data);
        memcpy(out, &data, take);
        length -= take;
        out += take;
        offset += sizeof(data);
    }
    return true;
}

/** @copydoc BspAppFlash_Init */
void BspAppFlash_Init(void)
{
    FLASH->CCR1 = FLASH_CCR_CLR_DBECCERR;
    FLASH->CCR2 = FLASH_CCR_CLR_DBECCERR;
    SCB->SHCSR |= SCB_SHCSR_BUSFAULTENA_Msk;
    __DSB();
    __ISB();
}

/** @copydoc BspAppFlash_ReadFault */
void BspAppFlash_ReadFault(uint32_t *frame)
{
    const uint32_t causes = SCB->CFSR;
    if (frame[6] == ((uint32_t)(uintptr_t)BootFlashProbeInstruction & ~1U) &&
        (causes & SCB_CFSR_PRECISERR_Msk) != 0U &&
        ((FLASH->SR1 | FLASH->SR2) & FLASH_SR_DBECCERR) != 0U)
    {
        FLASH->CCR1 = FLASH_CCR_CLR_DBECCERR;
        FLASH->CCR2 = FLASH_CCR_CLR_DBECCERR;
        SCB->CFSR = causes & (SCB_CFSR_PRECISERR_Msk | SCB_CFSR_BFARVALID_Msk);
        frame[6] = (uint32_t)(uintptr_t)BootFlashProbeFailed & ~1U;
        __DSB();
        return;
    }
    __disable_irq();
    for (;;)
        __NOP();
}

/** @copydoc BspAppFlash_Installed */
bool BspAppFlash_Installed(BootImage *image)
{
    FlashReceipt receipt;
    if (!ReadInstalled(NULL, BOOT_APP_RECEIPT - BOOT_APP_BASE, &receipt, sizeof(receipt)) ||
        receipt.magic != RECEIPT_MAGIC || receipt.inverse != ~RECEIPT_MAGIC || receipt.board != BOOT_BOARD_ID ||
        receipt.id == 0U || receipt.version == 0U || receipt.length < 8U || receipt.length > BOOT_APP_MAX_BYTES ||
        receipt.seal != BootImage_Crc32(0U, &receipt, offsetof(FlashReceipt, seal)))
        return false;
    *image = (BootImage){.id = receipt.id, .version = receipt.version,
                         .length = receipt.length, .crc = receipt.crc};
    return true;
}

/** @copydoc BspAppFlash_Verify */
BootResult BspAppFlash_Verify(const BootImage *image, BootProgress progress, void *context)
{
    const BootSource source = {ReadInstalled, NULL, 0U};
    return BootImage_Verify(&source, image, BOOT_READBACK, progress, context);
}

/** @brief 使旧收据失效并擦除目标镜像需要的扇区。@param length 镜像长度，字节。
 *  @param cycles 单次操作的超时周期。@param progress 可选回调。@param context 回调上下文。
 *  @return 擦除结果。 */
static BootResult EraseImage(uint32_t length, uint32_t cycles, BootProgress progress, void *context)
{
    const uint32_t receipt_sector = BOOT_APP_RECEIPT & ~(BOOT_FLASH_SECTOR - 1U);
    const uint32_t used = (length + BOOT_FLASH_SECTOR - 1U) & ~(BOOT_FLASH_SECTOR - 1U);
    const uint32_t erase_bytes = used + (BOOT_APP_BASE + used <= receipt_sector ? BOOT_FLASH_SECTOR : 0U);
    if (!EraseAppSector(receipt_sector, cycles))
        return BOOT_FLASH_ERROR;
    uint32_t erased = BOOT_FLASH_SECTOR;
    if (progress != NULL)
        progress(context, BOOT_ERASE, erased, erase_bytes);
    for (uint32_t offset = 0U; offset < used; offset += BOOT_FLASH_SECTOR)
    {
        const uint32_t address = BOOT_APP_BASE + offset;
        if (address == receipt_sector)
            continue;
        if (!EraseAppSector(address, cycles))
            return BOOT_FLASH_ERROR;
        erased += BOOT_FLASH_SECTOR;
        if (progress != NULL)
            progress(context, BOOT_ERASE, erased, erase_bytes);
    }
    return BOOT_OK;
}

/** @brief 按块从 NOR 读入 RAM 并写入 Flash。@param source NOR 镜像。
 *  @param length 字节数。@param cycles 单次操作的超时周期。
 *  @param progress 可选回调。@param context 回调上下文。@return 写入结果。 */
static BootResult ProgramImage(const BootSource *source, uint32_t length, uint32_t cycles,
                               BootProgress progress, void *context)
{
    union
    {
        uint8_t bytes[BOOT_PACKAGE_HEADER];
        uint32_t words[BOOT_PACKAGE_HEADER / sizeof(uint32_t)];
    } chunk;
    for (uint32_t done = 0U; done < length;)
    {
        uint32_t bytes = length - done;
        if (bytes > sizeof(chunk))
            bytes = sizeof(chunk);
        memset(&chunk, 0xff, sizeof(chunk));
        if (!source->read(source->context, source->offset + done, chunk.bytes, bytes))
            return BOOT_IO;
        uint32_t address = BOOT_APP_BASE + done;
        FlashBank bank = BankAt(address);
        if (!Unlock(&bank))
            return BOOT_FLASH_ERROR;
        bool ok = true;
        for (uint32_t i = 0U; i < bytes && ok; i += BOOT_FLASH_WORD)
            ok = WriteAppWord(&bank, address + i, chunk.words + i / sizeof(uint32_t), cycles);
        *bank.control |= FLASH_CR_LOCK;
        if (!ok)
            return BOOT_FLASH_ERROR;
        done += bytes;
        if (progress != NULL && ((done % (16U * 1024U)) == 0U || done == length))
            progress(context, BOOT_PROGRAM, done, length);
    }
    return BOOT_OK;
}

/** @copydoc BspAppFlash_Install */
BootResult BspAppFlash_Install(const BootSource *source, const BootImage *image,
                               BootProgress progress, void *context)
{
    if (image->length < 8U || image->length > BOOT_APP_MAX_BYTES ||
        FLASH_SIZE != BOOT_FLASH_END - BOOT_FLASH_BASE || (FLASH->OPTSR_CUR & FLASH_OPTSR_SWAP_BANK_OPT) != 0U)
        return BOOT_FLASH_ERROR;

    CoreDebug->DEMCR |= CoreDebug_DEMCR_TRCENA_Msk;
    DWT->CTRL |= DWT_CTRL_CYCCNTENA_Msk;
    uint32_t cycles = (SystemCoreClock / 1000U) * FLASH_TIMEOUT_MS;
    BootResult result = EraseImage(image->length, cycles, progress, context);
    if (result == BOOT_OK)
        result = ProgramImage(source, image->length, cycles, progress, context);
    if (result == BOOT_OK)
        result = BspAppFlash_Verify(image, progress, context);
    if (result != BOOT_OK)
        return result;

    FlashReceipt receipt = {RECEIPT_MAGIC, BOOT_BOARD_ID, image->id, image->version,
                            image->length, image->crc, 0U, ~RECEIPT_MAGIC};
    receipt.seal = BootImage_Crc32(0U, &receipt, offsetof(FlashReceipt, seal));
    uint32_t words[BOOT_FLASH_WORD / sizeof(uint32_t)];
    memcpy(words, &receipt, sizeof(receipt));

    FlashBank bank = BankAt(BOOT_APP_RECEIPT);
    if (!Unlock(&bank))
        return BOOT_FLASH_ERROR;
    bool ok = WriteAppWord(&bank, BOOT_APP_RECEIPT, words, cycles);
    *bank.control |= FLASH_CR_LOCK;
    BootImage installed;
    return ok && BspAppFlash_Installed(&installed) && BootImage_Same(&installed, image) ? BOOT_OK : BOOT_FLASH_ERROR;
}

/** @brief 开放备份域访问，保留实时时钟配置。@return 备份寄存器可写。 */
static bool EnableBootRequest(void)
{
    RCC->APB4ENR |= RCC_APB4ENR_RTCAPBEN;
    (void)RCC->APB4ENR;
    PWR->CR1 |= PWR_CR1_DBP;
    for (uint32_t i = 0U; i < 1024U; ++i)
        if ((PWR->CR1 & PWR_CR1_DBP) != 0U)
            return true;
    return false;
}

/** @brief 写入互补的启动标志并复位。@param magic 一次性启动目标标志。
 *  @return 备份寄存器无法写入时为 false。 */
static bool RequestReset(uint32_t magic)
{
    if (!EnableBootRequest())
        return false;
    RTC->BKP30R = ~magic;
    RTC->BKP31R = magic;
    __DSB();
    if (RTC->BKP31R != magic || RTC->BKP30R != ~magic)
        return false;
    RCC->RSR |= RCC_RSR_RMVF;
    NVIC_SystemReset();
}

static bool s_chat_mode;
/** @copydoc BspAppFlash_ChatMode */
void BspAppFlash_ChatMode(bool chat)
{
    s_chat_mode = chat;
}

/** @copydoc BspAppFlash_RequestLaunch */
bool BspAppFlash_RequestLaunch(void)
{
    return RequestReset(s_chat_mode ? BOOT_CHAT_MAGIC : LAUNCH_MAGIC);
}

/** @copydoc BspAppFlash_RequestBuiltin */
bool BspAppFlash_RequestBuiltin(void)
{
    return RequestReset(BUILTIN_MAGIC);
}

/** @copydoc BspAppFlash_TryLaunch */
bool BspAppFlash_TryLaunch(void)
{
    const bool software_reset = (RCC->RSR & RCC_RSR_SFTRSTF) != 0U;
    if (!EnableBootRequest())
        return false;
    const uint32_t request = RTC->BKP31R;
    const bool launch = software_reset && RTC->BKP30R == ~request;
    bool chat = request == BOOT_CHAT_MAGIC || request == BOOT_CHAT_CHECK || request == BOOT_CHAT_EXPORT;
    RTC->BKP29R = launch && chat ? request : 0U;
    RTC->BKP31R = 0U;
    RTC->BKP30R = 0U;
    RCC->RSR |= RCC_RSR_RMVF;
    PWR->CR1 &= ~PWR_CR1_DBP;
    __DSB();
    if (!launch)
        return false;
    if (request == BUILTIN_MAGIC)
        return true;
    if (!chat && request != LAUNCH_MAGIC)
        return false;

    BootImage image;
    uint32_t vectors[2];
    if (!BspAppFlash_Installed(&image) ||
        (chat && (image.id != BOOT_VOICE_ID || image.version < BOOT_CHAT_VERSION)) ||
        BspAppFlash_Verify(&image, NULL, NULL) != BOOT_OK ||
        !ReadInstalled(NULL, 0U, vectors, sizeof(vectors)))
        return false;

    __disable_irq();
    SysTick->CTRL = 0U;
    SCB->ICSR = SCB_ICSR_PENDSTCLR_Msk | SCB_ICSR_PENDSVCLR_Msk;
    SCB->SHCSR &= ~SCB_SHCSR_BUSFAULTENA_Msk;
    for (size_t i = 0U; i < sizeof(NVIC->ICER) / sizeof(NVIC->ICER[0]); ++i)
    {
        NVIC->ICER[i] = UINT32_MAX;
        NVIC->ICPR[i] = UINT32_MAX;
    }
    SCB->VTOR = BOOT_APP_BASE;
    __DSB();
    __ISB();
    BootJump(vectors[0], vectors[1]);
}
