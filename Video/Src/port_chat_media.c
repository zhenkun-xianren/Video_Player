#include "port_chat_media.h"
#include "boot_image.h"
#include "bsp_sd_slot.h"
#include "bsp_boot.h"
#include "player_file_impl.h"
#include "stm32h7xx_hal.h"
#include "ff.h"
#include <string.h>

#define INDEX_BYTES 8704U
#define PACK_BYTES 24285696U
#define INDEX_CRC 0xbce49540U
#define PACK_CRC 0x5b2729c8U
#define TEMP "0:/BOOT/V19NEW.TMP"
#define OLD "0:/BOOT/VOICE18.VAP"
#define CHAT_APP_RELEASE 19U
#define FINAL "0:/BOOT/VOICE.VAP"
#define BUF_SIZE 8192U
/* SDMMC1 内部 DMA 可直接访问 AXI SRAM。D2 仅用于 CPU 处理的动画及声音。 */
#define LOCAL __attribute__((aligned(32)))
static FIL target LOCAL;
static uint32_t header[128] LOCAL;
static uint8_t buffer[BUF_SIZE] LOCAL;
static PortSdCard card;
volatile uint32_t g_media[8];

_Static_assert(0xC0000000U+INDEX_BYTES+PACK_BYTES<=0xC1800000U,"motion pack allocation");

/* 与 PC zlib 一致。按小端字逐字输入，非整字节尾部逐字节输入。 */
uint32_t ChatMedia_Crc(const void *data, uint32_t length)
{
    const uint8_t *p=data;
    CRC->INIT=UINT32_MAX;
    CRC->POL=0x04C11DB7U;
    CRC->CR=CRC_CR_RESET | CRC_CR_REV_IN | CRC_CR_REV_OUT;
    while (length>=4U)
    {
        uint32_t word;
        memcpy(&word,p,4U);
        CRC->DR=word;
        length-=4U; p+=4;
    }
    if (length)
    {
        CRC->CR=CRC_CR_REV_IN_0 | CRC_CR_REV_OUT;
        while (length--) *(volatile uint8_t *)&CRC->DR=*p++;
    }
    return ~CRC->DR;
}

static bool LoadFile(PlayerFile *media, const char *name, uint8_t *dest, uint32_t length,
                     void (*poll)(unsigned))
{
    uint32_t size=0;
    if (DevPlayerFile_Open(media,name,&size)!=0U) return false;
    bool ok=size==length;
    unsigned percent=0;
    for (uint32_t pos=0;ok && pos<length;pos+=32768U)
    {
        uint32_t n=length-pos;
        if (n>32768U) n=32768U;
        ok=DevPlayerFile_ReadAt(media,pos,dest+pos,n);
        g_media[1]=pos+n;
        if (poll && (pos/1024U*100U)/(length/1024U)>=percent+5U)
        {
            percent+=5U;
            poll(percent);
        }
    }
    DevPlayerFile_Close(media);
    return ok;
}

static bool CheckPackage(const char *path, const uint8_t *app, uint32_t length)
{
    UINT got=0;
    if (f_open(&target,path,FA_READ)!=FR_OK) return false;
    bool ok=f_size(&target)==length+512U &&
            f_read(&target,buffer,512,&got)==FR_OK && got==512U && memcmp(buffer,header,512U)==0;
    for (uint32_t pos=0;ok && pos<length;pos+=BUF_SIZE)
    {
        uint32_t n=length-pos;
        if (n>BUF_SIZE) n=BUF_SIZE;
        ok=f_read(&target,buffer,n,&got)==FR_OK && got==n && memcmp(buffer,app+pos,n)==0;
    }
    return f_close(&target)==FR_OK && ok;
}

/* 只允许迁移经过完整校验的原版 V18。使用自检期间空闲的音频区暂存包体。 */
static bool Original18(const char *path)
{
    const uint32_t length=1274176U;
    uint8_t *scratch=(uint8_t *)0xC1A00000U;
    UINT got=0;
    if (f_open(&target,path,FA_READ)!=FR_OK) return false;
    bool ok=f_size(&target)==length+512U && f_read(&target,buffer,512,&got)==FR_OK && got==512U;
    uint32_t fields[8];
    memcpy(fields,buffer,sizeof(fields));
    const uint32_t expected[]={0x31504156U,1U,BOOT_BOARD_ID,BOOT_VOICE_ID,18U,BOOT_APP_BASE,1274176U,0x657D8337U};
    uint32_t sum;
    memcpy(&sum,buffer+96,4);
    ok=ok && !memcmp(fields,expected,sizeof(fields)) && sum==0xB1DA7F34U && ChatMedia_Crc(buffer,96U)==sum;
    for (uint32_t pos=0;ok && pos<length;pos+=BUF_SIZE)
    {
        uint32_t n=length-pos;
        if (n>BUF_SIZE) n=BUF_SIZE;
        ok=f_read(&target,buffer,n,&got)==FR_OK && got==n;
        if (ok) memcpy(scratch+pos,buffer,n);
    }
    return f_close(&target)==FR_OK && ok && ChatMedia_Crc(scratch,length)==expected[7];
}

/* 仅 SWD 安装入口能写卡。先写临时文件、逐字节核对，再保留旧包并启用新版。 */
static unsigned Publish(void)
{
    const uint32_t *rec=(const uint32_t *)BOOT_APP_RECEIPT;
    const uint8_t *app=(const uint8_t *)BOOT_APP_BASE;
    const uint32_t length=rec[4];
    if (rec[0]!=0x314C4E49U || rec[7]!=~rec[0] || rec[1]!=BOOT_BOARD_ID || rec[2]!=BOOT_VOICE_ID ||
        rec[3]!=CHAT_APP_RELEASE || length<8U || length>BOOT_APP_MAX_BYTES ||
        ChatMedia_Crc(rec,24U)!=rec[6] || ChatMedia_Crc(app,length)!=rec[5]) return 31U;
    memset(header,0xff,sizeof(header));
    header[0]=0x31504156U; header[1]=1U; header[2]=rec[1]; header[3]=rec[2];
    header[4]=rec[3]; header[5]=BOOT_APP_BASE; header[6]=length; header[7]=rec[5];
    memset(header+8,0,64);
    memcpy(header+8,"语音转文字",sizeof("语音转文字"));
    header[24]=ChatMedia_Crc(header,96U);
    g_media[4]=length; g_media[5]=rec[5]; g_media[6]=header[24];
    FRESULT status=f_stat(FINAL,NULL);
    bool replace=status==FR_OK;
    if (replace && CheckPackage(FINAL,app,length))
        return Original18(OLD) ? 0U : 39U;
    if (replace)
    {
        if (!Original18(FINAL) || f_stat(OLD,NULL)!=FR_NO_FILE) return 32U;
    }
    else if (status!=FR_NO_FILE || !Original18(OLD)) return 33U;
    status=f_stat(TEMP,NULL);
    if (status==FR_NO_FILE)
    {
        if (f_open(&target,TEMP,FA_WRITE|FA_CREATE_NEW)!=FR_OK) return 34U;
        UINT wrote=0;
        bool ok=f_write(&target,header,512U,&wrote)==FR_OK && wrote==512U;
        for (uint32_t pos=0;ok && pos<length;pos+=BUF_SIZE)
        {
            uint32_t n=length-pos;
            if (n>BUF_SIZE) n=BUF_SIZE;
            ok=f_write(&target,app+pos,n,&wrote)==FR_OK && wrote==n;
            g_media[7]=pos+wrote;
        }
        if (f_close(&target)!=FR_OK || !ok) return 35U;
    }
    if (!CheckPackage(TEMP,app,length)) return 36U;
    if (replace && f_rename(FINAL,OLD)!=FR_OK) return 37U;
    if (!Original18(OLD) || f_rename(TEMP,FINAL)!=FR_OK)
    {
        if (replace && f_stat(FINAL,NULL)==FR_NO_FILE) (void)f_rename(OLD,FINAL);
        return 38U;
    }
    if (!CheckPackage(FINAL,app,length))
    {
        if (f_rename(FINAL,TEMP)==FR_OK) (void)f_rename(OLD,FINAL);
        return 39U;
    }
    return 0U;
}

uint32_t ChatMedia_Load(bool publish, void (*poll)(unsigned))
{
    RCC->AHB4ENR |= RCC_AHB4ENR_CRCEN;
    (void)RCC->AHB4ENR;
    g_media[0]=1;
    PlayerFile *media=PortPlayerFile_Bind(PortSdCard_Bind(&card,BspSdSlot_Bus()));
    if (DevPlayerFile_Init(media)!=0U) return 11;
    g_media[0]=2;
    if (!LoadFile(media,"0:/QIGONG/INDEX.BIN",CHAT_INDEX,INDEX_BYTES,NULL)) return 12;
    uint32_t *idx=(uint32_t *)CHAT_INDEX;
    if (idx[4]!=INDEX_CRC || idx[5]!=PACK_CRC) return 13;
    idx[4]=0;
    g_media[2]=ChatMedia_Crc(idx,INDEX_BYTES);
    idx[4]=INDEX_CRC;
    if (g_media[2]!=INDEX_CRC) return 14;
    g_media[0]=3;
    if (!LoadFile(media,"0:/QIGONG/MOTION.PAK",CHAT_PACK,PACK_BYTES,poll)) return 15;
    g_media[0]=4;
    poll(99);
    g_media[3]=ChatMedia_Crc(CHAT_PACK,PACK_BYTES);
    if (g_media[3]!=PACK_CRC) return 16;
    unsigned rc=0;
    if (publish)
    {
        g_media[0]=5;
        PortPlayerFile_Provision(true);
        rc=Publish();
        PortPlayerFile_Provision(false);
    }
    f_mount(NULL,"0:",0U);
    __HAL_RCC_SDMMC1_FORCE_RESET();
    __HAL_RCC_SDMMC1_RELEASE_RESET();
    __HAL_RCC_SDMMC1_CLK_DISABLE();
    RCC->CR &= ~RCC_CR_PLL2ON;
    uint32_t start=BspBoot_TickMs();
    while ((RCC->CR & RCC_CR_PLL2RDY)!=0U)
        if (BspBoot_TickMs()-start>30U) return 17;
    g_media[0]=6;
    return rc;
}
