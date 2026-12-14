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
#define TEMP "0:/BOOT/V22NEW.TMP"
#define OLD "0:/BOOT/VOICE21.VAP"
#define CHAT_APP_RELEASE 22U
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

/* 只允许迁移经过完整校验的原版 V21。使用自检期间空闲的音频区暂存包体。 */
static bool Original21(const char *path)
{
    const uint32_t length=1286208U;
    uint8_t *scratch=(uint8_t *)0xC1BA0000U;
    UINT got=0;
    if (f_open(&target,path,FA_READ)!=FR_OK) return false;
    bool ok=f_size(&target)==length+512U && f_read(&target,buffer,512,&got)==FR_OK && got==512U;
    uint32_t fields[8];
    memcpy(fields,buffer,sizeof(fields));
    const uint32_t expected[]={0x31504156U,1U,BOOT_BOARD_ID,BOOT_VOICE_ID,21U,BOOT_APP_BASE,1286208U,0x30D886BDU};
    uint32_t sum;
    memcpy(&sum,buffer+96,4);
    ok=ok && !memcmp(fields,expected,sizeof(fields)) && sum==0xDDBFBEDBU && ChatMedia_Crc(buffer,96U)==sum;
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
        return Original21(OLD) ? 0U : 39U;
    if (replace)
    {
        if (!Original21(FINAL) || f_stat(OLD,NULL)!=FR_NO_FILE) return 32U;
    }
    else if (status!=FR_NO_FILE || !Original21(OLD)) return 33U;
    /* 上次写卡中断时，目录中可能只留下空的本版本临时文件。
     * 不截断已有文件，非空临时包只能在逐字节校验通过后使用。 */
    FILINFO info;
    status=f_stat(TEMP,&info);
    bool empty=status==FR_OK && !info.fsize && !(info.fattrib & (AM_DIR|AM_RDO));
    if (status==FR_NO_FILE || empty)
    {
        BYTE flags=FA_WRITE|(empty ? FA_OPEN_EXISTING : FA_CREATE_NEW);
        if (f_open(&target,TEMP,flags)!=FR_OK) return 34U;
        if (f_size(&target)!=0U) { (void)f_close(&target); return 34U; }
        UINT wrote=0;
        bool ok=f_write(&target,header,512U,&wrote)==FR_OK && wrote==512U;
        for (uint32_t pos=0;ok && pos<length;pos+=BUF_SIZE)
        {
            uint32_t n=length-pos;
            if (n>BUF_SIZE) n=BUF_SIZE;
            memcpy(buffer,app+pos,n);
            ok=f_write(&target,buffer,n,&wrote)==FR_OK && wrote==n;
            g_media[7]=pos+wrote;
        }
        if (f_close(&target)!=FR_OK || !ok) return 35U;
    }
    if (!CheckPackage(TEMP,app,length)) return 36U;
    if (replace && f_rename(FINAL,OLD)!=FR_OK) return 37U;
    if (!Original21(OLD) || f_rename(TEMP,FINAL)!=FR_OK)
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

#define SCENE_FILE "0:/QIGONG/BG20.PAK"
#define EDGE_FILE "0:/QIGONG/EDGE21.PAK"
#define EDGE_TEMP "0:/QIGONG/EDGE21.TMP"
#define EDGE_CRC 0x7AE624D0U
_Static_assert(0xC0000000U+INDEX_BYTES+PACK_BYTES<=0xC1730000U,"QGP1 pack");
_Static_assert(0xC1730000U+EDGE_BYTES<=0xC1BA0000U,"edge staging");
_Static_assert(0xC1BA0000U+1286208U<=0xC1D20000U,"V21 verification area");
#define SCENE_CRC 0x604EE134U
_Static_assert(0xC1D20000U+SCENE_BYTES<=0xC1E80000U,"background pack");
_Static_assert(0xC1E80000U+800U*480U<=0xC2000000U,"background workspace");
volatile uint32_t g_sceneInstall[4];
bool ChatMedia_HasScenes(void){return g_sceneInstall[2]==SCENE_CRC;}

static bool LoadScenes(PlayerFile *media, const char *path)
{
    g_sceneInstall[2]=0;
    if (!LoadFile(media,path,CHAT_SCENES,SCENE_BYTES,NULL)) return false;
    g_sceneInstall[2]=ChatMedia_Crc(CHAT_SCENES,SCENE_BYTES);
    return ChatMedia_HasScenes();
}

volatile uint32_t g_edgeInstall[4];
bool ChatMedia_HasEdges(void){return g_edgeInstall[2]==EDGE_CRC;}
static bool LoadEdges(PlayerFile *media,const char *path)
{
    g_edgeInstall[2]=0;
    if (!LoadFile(media,path,CHAT_EDGES,EDGE_BYTES,NULL)) return false;
    g_edgeInstall[2]=ChatMedia_Crc(CHAT_EDGES,EDGE_BYTES);
    return ChatMedia_HasEdges();
}

/* Only the SWD export request reaches this path. Never replace other card files.
 * The host supplies the coverage data in SDRAM and sets the ready word last. */
static unsigned PublishEdges(PlayerFile *media)
{
    if (f_stat(EDGE_FILE,NULL)!=FR_NO_FILE) return 42U;
    FRESULT existing=f_stat(EDGE_TEMP,NULL);
    if (existing==FR_NO_FILE)
    {
        g_edgeInstall[1]=0;
        g_edgeInstall[0]=1;
        uint32_t start=BspBoot_TickMs();
        while (g_edgeInstall[1]!=EDGE_CRC)
        {
            if (BspBoot_TickMs()-start>240000U) return 43U;
            BspBoot_Idle();
        }
        __DMB();
        if (ChatMedia_Crc(CHAT_EDGES,EDGE_BYTES)!=EDGE_CRC) return 44U;
        g_edgeInstall[0]=2;
        if (f_open(&target,EDGE_TEMP,FA_WRITE|FA_CREATE_NEW)!=FR_OK) return 45U;
        bool ok=true;
        for (unsigned offset=0;offset<EDGE_BYTES&&ok;offset+=BUF_SIZE)
        {
            UINT wrote=0;
            unsigned n=EDGE_BYTES-offset;
            if (n>BUF_SIZE) n=BUF_SIZE;
            memcpy(buffer,CHAT_EDGES+offset,n);
            ok=f_write(&target,buffer,n,&wrote)==FR_OK && wrote==n;
        }
        if (f_close(&target)!=FR_OK || !ok) return 46U;
    }
    else if (existing!=FR_OK) return 47U;
    if (!LoadEdges(media,EDGE_TEMP)) return 48U;
    if (f_rename(EDGE_TEMP,EDGE_FILE)!=FR_OK || !LoadEdges(media,EDGE_FILE)) return 49U;
    g_edgeInstall[0]=3;
    return 0;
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
    /* Missing optional backgrounds must not disable the original conversation. */
    bool scenes=LoadScenes(media,SCENE_FILE);
    bool edges=scenes && LoadEdges(media,EDGE_FILE);
    if (publish)
    {
        g_media[0]=5;
        PortPlayerFile_Provision(true);
        if (!scenes) rc=42U;
        else if (!edges) rc=PublishEdges(media);
        if (!rc) rc=Publish();
        g_edgeInstall[3]=rc;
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
