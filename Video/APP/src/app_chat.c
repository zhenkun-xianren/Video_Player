#include "app_chat.h"
#include "chat_scene.h"
#include "chat_clock.h"
#include "chat_edges.h"
#include "bsp_boot.h"
#include "bsp_sdram.h"
#include "bsp_lcd.h"
#include "bsp_mic_stream.h"
#include "bsp_voice_bus.h"
#include "bsp_audio.h"
#include "chat_vad.h"
#include "port_chat_media.h"
#include "stm32h7xx.h"
#include <string.h>

LV_FONT_DECLARE(voice_font_20);
#define FAST __attribute__((section(".bss.chat"),aligned(32)))
static Portrait portrait FAST;
static ChatScene scene;
static uint8_t edgeTable[EDGE_TABLE] __attribute__((aligned(32)));
_Static_assert(0xC1730000U+EDGE_INDEX<=0xC1800000U,"persistent edge tables");
static unsigned visibleFrame;
enum { N_IDLE, N_REQUEST, N_WAVE, N_HANDS, N_CLOSED, N_RISE };
enum { WAVE=1U, BOW=6U, HANDS=15U, CLOSED=12U };
volatile struct {
    uint32_t stage,previous,target,bedFrames,wakeFrames,check,dim,lightAt,started,closed,awake;
} g_night;
volatile uint16_t g_nightTrace[66];
volatile uint32_t g_sceneStatus[4];
/* SDRAM 的 16 位总线不适合逐行的非对齐字读取。先把整个 32 字节对齐帧
 * 连续拷入片内 SRAM，再拆变长行。411 帧最大长度为 62162 字节。 */
static uint8_t packedFrame[62464U] FAST;
static uint8_t tint[256] FAST;
volatile struct {
    uint32_t inspected, total, worst, late, slip, scan, sweepMs, sweepMax, sweepLate;
    uint32_t captions, lineNo;
} g_portrait;
#define RING ((uint16_t *)0xC1900000UL)
#define HISTORY ((int16_t *)0xC1910000UL)
#define RAW ((int16_t *)0xC1920000UL)
#define AUDIO(i) ((int16_t *)(0xC1A00000UL+0x80000UL*(i)))
#define BLOCK 320U
#define PRE 80U
#define QUIET 100U
#define CAP 262144U
#define NOW BspBoot_TickMs()
#define ENTRY(index) (CHAT_INDEX+1664U+(index)*16U)
#define CLIP(id) (CHAT_INDEX+1088U+((id)-1U)*32U)
_Static_assert(0xC1910000UL+PRE*BLOCK*2<=0xC1920000UL,"pre-roll");
_Static_assert(0xC1920000UL+VOICE_CHAT_SAMPLES*2<=0xC1A00000UL,"recording");

typedef struct {
    uint32_t length,crc,got,action;
    char title[256];
} Line;
typedef struct {
    uint32_t session,out,in,sent,last,lastPoll,opened;
    bool ready,ended,done,active,silent;
    unsigned received,played,pos;
    bool playing;
    uint32_t started;
    Line lines[3];
} Turn;
typedef enum {LOAD=1,LISTEN=2,RECORD=3,SEND=4,THINK=5,SPEAK=6,REST=7,CHECKED=8,FAILED=9,RINGING=10} Phase;
volatile struct {
    uint32_t phase,error,mode,assetsMs,frames,action,adc,blocks,level,samples,sid,packets;
    uint32_t lines,crc,received,played,underruns,scan,lastKind,lastSeq,generation,loadPct,turnMs,elapsed;
} g_chat;
static struct {
    uint8_t *screen;
    lv_obj_t *status,*body,*who;
    bool test,back,interrupt,mic,locked,display;
    uint32_t dialog,mode,phase,wake,held,head,quiet,count,generation,bad;
    unsigned action,clip,frame;
    uint32_t next;
    Turn t;
    VoiceMessage msg;
    uint8_t tx[1024],rx[1024];
    int16_t block[BLOCK],play[768];
    char transcript[410];
} app FAST;

static uint16_t U16(const void *p) {uint16_t v;memcpy(&v,p,2);return v;}
static uint32_t U32(const void *p) {uint32_t v;memcpy(&v,p,4);return v;}
static void SetPhase(Phase p,const char *title)
{
    app.phase=g_chat.phase=p;
    lv_label_set_text(app.status,title);
}

static void Caption(const char *who,const char *body)
{
    lv_label_set_text(app.who,who);
    lv_label_set_text(app.body,body);
    /* 覆盖整个固定高度的字幕区，短句也会擦掉上一句的第二行。 */
    lv_obj_invalidate(app.who);
    lv_obj_invalidate(app.body);
    g_portrait.captions++;
}

static lv_obj_t *Label(lv_obj_t *parent,int x,int y,int width,const char *text)
{
    lv_obj_t *label=lv_label_create(parent);
    lv_obj_set_pos(label,x,y);
    lv_obj_set_width(label,width);
    lv_obj_set_style_text_align(label,LV_TEXT_ALIGN_CENTER,0);
    lv_obj_set_style_text_font(label,&voice_font_20,0);
    lv_obj_set_style_text_color(label,lv_color_white(),0);
    lv_obj_set_style_text_line_space(label,1,0);
    lv_label_set_text(label,text);
    return label;
}

/* Time is kept by the board even while a dialog is being processed. */
static ChatClock reminders;
static struct {
    lv_obj_t *alarm,*timer,*left,*right;
    uint32_t shownAlarm,shownTimer,started,samples,nextCue;
    unsigned ringing,command,attempt;
    bool audio;
} bell;
volatile struct {
    uint32_t test,op,delay,alarmRings,timerRings,snoozed,stopped,audioFaults,late,alarmLeft,timerLeft,started,captures,retries;
} g_clockStatus;

static void ClockLabels(void)
{
    uint32_t status[3];
    Clock_Report(&reminders,NOW,status);
    unsigned a=(status[0]+999)/1000,t=(status[1]+999)/1000;
    g_clockStatus.alarmLeft=a;
    g_clockStatus.timerLeft=t;
    unsigned left=!a ? 0U : reminders.later ? 2000U+a : reminders.minute+1U;
    unsigned right=t+(reminders.held ? 100000U : 0U);
    if (left!=bell.shownAlarm){
        bell.shownAlarm=left;
        if (!a) lv_label_set_text(bell.alarm,"");
        else if (reminders.later) lv_label_set_text_fmt(bell.alarm,"再响 %02u:%02u",a/60,a%60);
        else lv_label_set_text_fmt(bell.alarm,"闹钟 %02u:%02u",reminders.minute/60,reminders.minute%60);
    }
    if (right!=bell.shownTimer){
        bell.shownTimer=right;
        if (!t) lv_label_set_text(bell.timer,"");
        else lv_label_set_text_fmt(bell.timer,"%s %02u:%02u:%02u",reminders.held?"暂停":"计时",t/3600,t/60%60,t%60);
    }
}

static bool ClockCommand(VoiceMessage *m)
{
    if (m->size<16U || U32(m->payload)!=CLOCK_MAGIC) return false;
    uint32_t op=U32(m->payload+4),delay=U32(m->payload+8),minute=U32(m->payload+12);
    if (!Clock_Apply(&reminders,NOW,op,delay,minute)) return false;
    g_clockStatus.op=op;
    g_clockStatus.delay=delay;
    if (op==SET_TIMER) g_clockStatus.started=NOW;
    ClockLabels();
    return true;
}

static void Tap(lv_event_t *event)
{
    (void)event;
    lv_point_t p;
    if (!lv_indev_active()) return;
    lv_indev_get_point(lv_indev_active(),&p);
    if (p.x<136 && p.y<64) app.back=true;
    else if (bell.ringing) bell.command=(p.y>=737 && p.x<240) ? 2U : 1U;
    else if (app.phase==REST && g_night.stage==N_IDLE) app.wake=NOW;
    else if (g_night.stage==N_CLOSED && (app.phase==LISTEN || app.phase==REST)) app.interrupt=true;
    else if (app.phase>=RECORD && app.phase<=SPEAK) app.interrupt=true;
    else if (app.phase==FAILED && !app.locked && !app.test) app.interrupt=true;
}

/* 单层扫描，避免 HSI 下从外部 SDRAM 同时读取第二层导致 FIFO 欠载。 */
static void TintInit(void)
{
    const uint32_t *pal=scene.palette;
    for (unsigned i=0;i<256;i++)
    {
        int r=(((pal[i]>>16)&255)+34*3)/4;
        int g=(((pal[i]>>8)&255)+17*3)/4;
        int b=((pal[i]&255)+51*3)/4;
        int best=0x7fffffff;
        for (unsigned k=0;k<256;k++)
        {
            int dr=r-(int)((pal[k]>>16)&255),dg=g-(int)((pal[k]>>8)&255),db=b-(int)(pal[k]&255);
            int score=dr*dr+dg*dg+db*db;
            if (score<best) {best=score;tint[i]=k;}
        }
    }
}

/* LVGL 只负责两角和底栏。加载、失败及正常对话共用同一个逆向映射。 */
void AppChat_Flush(const lv_area_t *area,const uint8_t *buf)
{
    unsigned stride=lv_draw_buf_width_to_stride(lv_area_get_width(area),LV_COLOR_FORMAT_RGB565);
    for (int y=area->y1;y<=area->y2;y++)
    {
        if ((y>=HEADER_END && y<PANEL_Y) || y<10) continue;
        const uint16_t *row=(const uint16_t *)(buf+(y-area->y1)*stride);
        for (int x=area->x1;x<=area->x2;x++)
        {
            unsigned v=(row[x-area->x1]>>12)&15;
            uint8_t value;
            if (y<HEADER_END)
            {
                int left=x<240 ? 10 : STATE_X, right=x<240 ? BACK_END : 470;
                if (x<left || x>=right || LV_MIN(x-left,right-1-x)+LV_MIN(y-10,55-y)<8) continue;
                value=v>9 ? 1 : v>3 ? 6 : (y==10 || y==55) ? 6 : x<240 ? 2 : 10;
            }
            else
            {
                if (x<10 || x>=470 || y>=795 || LV_MIN(x-10,469-x)+LV_MIN(y-PANEL_Y,794-y)<11)
                    continue;
                if (v) value=v>9 ? (y<736 ? 4 : 1) : v>3 ? 6 : 5;
                else if (bell.ringing && y>=739 && y<=787 && x>18 && x<462 && (x<236 || x>244))
                    value=(y==739 || y==787) ? 6 : x<240 ? 10 : 2;
                else if (y==PANEL_Y || y==794) value=6;
                else value=app.display ? tint[Scene_Pixel(&scene,x,y)] : 0;
            }
            if (!app.display) value=v>6 ? 255 : 44;
            app.screen[Portrait_Offset(x,y)]=value;
        }
    }
    __DMB();
}


static void Progress(unsigned pct)
{
    g_chat.loadPct=pct;
    lv_label_set_text_fmt(app.body,"正在读取动画   %u %%",pct);
    lv_timer_handler();
    if (app.back) BspBoot_ReturnToMenu();
}

static void PaintScene(void)
{
    Scene_Paint(&scene,&portrait,app.screen);
    if (ChatMedia_HasEdges()){
        unsigned tile=scene.image ? (unsigned)(scene.image-CHAT_SCENES)/SCENE_STRIDE+1U : 0U;
        memcpy(edgeTable,CHAT_EDGES+tile*EDGE_TABLE,EDGE_TABLE);
        portrait.blend=edgeTable;
    }
}

static bool Draw(unsigned frame)
{
    if (frame>=411) return false;
    const uint8_t *entry=ENTRY(frame);
    uint32_t pos=U32(entry),bytes=U32(entry+4);
    if ((pos&31U) || pos>24285696U || bytes>sizeof(packedFrame) || bytes>24285696U-pos) return false;
    uint32_t start=NOW;
    memcpy(packedFrame,CHAT_PACK+pos,bytes);
    Scene_ClearFx(&scene,app.screen);
    if (!Portrait_Frame(&portrait,app.screen,scene.plane,packedFrame,bytes)) return false;
    visibleFrame=frame;
    if (app.test && g_night.stage>=N_WAVE && g_night.stage!=N_CLOSED){
        unsigned n=g_night.bedFrames+g_night.wakeFrames;
        if (n<66U) g_nightTrace[n]=(uint16_t)frame;
        /* These three slots are reserved for the muted, single-line test. */
        if (frame==24U || (frame==162U && g_night.stage==N_HANDS) || frame==172U){
            unsigned slot=frame==24U ? 0U : (frame==162U ? 1U : 2U);
            memcpy((void *)(0xC1C00000UL+slot*0x60000UL),app.screen,384000U);
        }
    }
    uint32_t elapsed=NOW-start;
    if (elapsed>g_portrait.worst) g_portrait.worst=elapsed;
    if (elapsed>U16(entry+12)) g_portrait.late++;
    g_portrait.total+=elapsed;
    g_chat.frames++;
    return true;
}

/* Run once on a scene command, before the first incoming audio packet.
 * Leave the current motion, next-frame deadline and conversation untouched. */
static bool ChangeScene(unsigned state)
{
    if (!Scene_Valid(state) || !ChatMedia_HasScenes()) return false;
    if (state==scene.state) return true;
    uint32_t start=NOW;
    Scene_ClearFx(&scene,app.screen);
    Scene_Prepare(&scene,state);
    TintInit();
    if (BspLcd_SetPalette(scene.palette,256)!=BSP_LCD_OK) return false;
    PaintScene();
    if (!Draw(visibleFrame)) return false;
    lv_obj_invalidate(lv_screen_active());
    lv_refr_now(lv_display_get_default());
    g_sceneStatus[0]=state;
    g_sceneStatus[1]++;
    g_sceneStatus[2]=NOW-start;
    if (g_sceneStatus[2]>g_sceneStatus[3]) g_sceneStatus[3]=g_sceneStatus[2];
    return true;
}

/* 仅调试器发起的无麦自检遍历图集。保存长句、短句、再显示长句的屏幕，
 * 核验动画不会盖住底栏，也不会留下上一句的字。 */
static bool InspectPortrait(void)
{
    const char *longText="我会一直在这里听你说话，也想听听你今天遇到的开心事。";
    const unsigned switchAt[]={0U,30U,60U};
    unsigned step=0;
    SetPhase(LOAD,"动画自检");
    uint32_t next=NOW;
    for (unsigned i=0;i<411;i++)
    {
        if (ChatMedia_HasScenes() && i%40U==0U && i<400U) {
            static const uint8_t check[]={BG_DAWN,BG_DAY,BG_NIGHT,BG_DUSK,BG_WINTER,
                BG_RAIN,BG_ROOM,BG_HEAT,BG_SNOW,BG_WIND};
            if (!ChangeScene(check[i/40U])) return false;
            next=NOW;
        }
        bool sample=step<3U && i==switchAt[step];
        if (sample) Caption("七宫",step==1U ? "好呀！" : longText);
        if (!Draw(i)) return false;
        if (sample)
        {
            lv_refr_now(lv_display_get_default());
            uint8_t *shot=(uint8_t *)(0xC1C00000UL+step*0x60000UL);
            memcpy(shot,app.screen,384000U);
            step++;
        }
        g_portrait.inspected=i+1;
        next+=U16(ENTRY(i)+12);
        while ((int32_t)(NOW-next)<0)
        {
            lv_timer_handler();
            if (app.back) BspBoot_ReturnToMenu();
            BspBoot_Idle();
        }
        if (NOW-next>g_portrait.slip) g_portrait.slip=NOW-next;
        if (NOW-next>150U) next=NOW;
    }
    g_portrait.scan=BspLcd_ScanResult();
    g_portrait.sweepMs=g_portrait.total;
    g_portrait.sweepMax=g_portrait.worst;
    g_portrait.sweepLate=g_portrait.late;
    return true;
}


static void Motion(unsigned id)
{
    static const uint8_t enter[]={0,11,12,13,0,14,15,16,0,0,0};
    if (id>10 || !id) return;
    if (g_night.stage==N_RISE){g_night.target=id;return;}
    unsigned clip=app.action==5 && id==7 ? 17 : (app.action==7 && id==3 ? 18 : enter[id]);
    app.clip=clip ? clip : id;
    app.action=g_chat.action=id;
    app.frame=0;
    app.next=NOW;
}

static bool Animate(void)
{
    if (g_night.stage==N_RISE && !app.clip && (int32_t)(NOW-app.next)>=0){
        g_night.stage=N_IDLE;
        g_night.awake=NOW;
        Motion(g_night.target);
    }
    if (!app.clip || (int32_t)(NOW-app.next)<0) return true;
    /* Same forward-only spans as the desktop goodnight cue. Preserve the
     * native deadline across the cut, including on a late display tick. */
    if (g_night.stage==N_WAVE && app.clip==WAVE){
        if (app.frame==16U) app.frame=20U;
        if (app.frame==25U){
            g_night.stage=N_HANDS;
            app.action=g_chat.action=BOW;
            app.clip=HANDS;
            app.frame=6U;
        }
    }
    if (g_night.stage==N_HANDS && app.clip==HANDS && app.frame==8U) app.frame=11U;
    const uint8_t *c=CLIP(app.clip);
    unsigned index=U16(c+16)+app.frame;
    if (!Draw(index)) return false;
    if (g_night.stage==N_WAVE || g_night.stage==N_HANDS) g_night.bedFrames++;
    if (g_night.stage==N_RISE) g_night.wakeFrames++;
    if (g_night.stage==N_HANDS && app.clip==BOW && app.frame==CLOSED){
        app.clip=app.frame=0;
        g_night.stage=N_CLOSED;
        g_night.closed=NOW;
        scene.sleeping=true;
        return true;
    }
    app.next+=U16(ENTRY(index)+12);
    if ((int32_t)(NOW-app.next)>100) app.next=NOW+16U;
    if (++app.frame>=U16(c+18))
    {
        app.frame=0;
        if (app.clip>10) app.clip=app.action;
        else if (!(U32(c+28)&1U)) app.clip=(app.phase==SPEAK && g_night.stage!=N_RISE ? 4U : 0U);
    }
    return true;
}

static void StopMic(void)
{
    if (app.mic) (void)BspMicStream_Stop();
    app.mic=false;
    g_chat.adc=0;
}

static void Cancel(void)
{
    Turn *t=&app.t;
    StopMic();
    if (t->playing) BspAudio_StreamStop();
    t->playing=false;
    if (t->active)
    {
        uint32_t start=NOW;
        do
        {
            uint32_t gen=BspVoiceBus_Ready();
            if (gen && gen!=app.generation)
            {
                app.msg.kind=VOICE_CANCEL; app.msg.size=0; app.msg.code=0;
                app.msg.session=t->session; app.msg.sequence=t->out;
                memset(app.tx,0,sizeof(app.tx));
                VoiceWire_Encode(app.tx,&app.msg);
                app.generation=gen;
                (void)BspVoiceBus_Exchange(app.tx,app.rx);
                break;
            }
        } while (NOW-start<12);
    }
    t->active=false;
}

/* Fade only the 32 scenery entries, keeping the character and text palette.
 * Issue at most one update per refresh and never wait on LTDC during audio. */
static void NightLight(void)
{
    if (g_night.dim>=8U || NOW-g_night.lightAt<52U) return;
    uint32_t colors[48];
    memcpy(colors,scene.palette,sizeof(colors));
    unsigned scale=256U-8U*(g_night.dim+1U);
    for (unsigned k=16;k<48;k++){
        uint32_t rgb=colors[k];
        colors[k]=(((rgb&0xff00ffU)*scale>>8)&0xff00ffU) |
                  (((rgb&0x00ff00U)*scale>>8)&0x00ff00U);
    }
    if (BspLcd_SetPalette(colors,48U)==BSP_LCD_OK) g_night.dim++;
    g_night.lightAt=NOW;
}

static bool LeaveRoom(bool rise)
{
    if (g_night.stage==N_IDLE) return true;
    bool wasClosed=g_night.stage==N_CLOSED;
    g_night.stage=N_IDLE;
    scene.sleeping=false;
    Scene_ClearFx(&scene,app.screen);
    bool ok=scene.state!=g_night.previous ? ChangeScene(g_night.previous) :
        (!g_night.dim || BspLcd_SetPalette(scene.palette,256U)==BSP_LCD_OK);
    g_night.dim=0;
    if (ok && rise && wasClosed){
        g_night.stage=N_RISE;
        g_night.target=2U;
        app.action=g_chat.action=app.clip=BOW;
        app.frame=CLOSED;
        app.next=NOW;
    }
    return ok;
}

static void Error(unsigned code,const char *why,bool fatal)
{
    Cancel();
    if (g_night.stage!=N_IDLE) (void)LeaveRoom(false);
    g_chat.error=code;
    app.locked=fatal;
    SetPhase(FAILED,"暂时停止");
    Caption(fatal ? "请返回菜单" : "轻触重试",why);
    if (app.display) Motion(3);
}

static void Listen(void)
{
    if (app.test) return;
    app.interrupt=false;
    app.held=app.head=app.quiet=app.count=0;
    g_chat.error=0;
    ChatVad_Reset();
    if (!BspMicStream_StartRing(RING,32U))
    {
        Error(40,"麦克风启动失败",false);
        return;
    }
    app.mic=true;
    g_chat.adc=1;
    if (g_night.stage==N_CLOSED) SetPhase(LISTEN,"轻触唤醒");
    else {SetPhase(LISTEN,"正在听");Motion(2);}
}

static void Upload(unsigned attempt)
{
    Turn *t=&app.t;
    memset(t,0,sizeof(*t));
    bell.attempt=attempt;
    t->session=(app.dialog ^ NOW ^ DWT->CYCCNT)|1U;
    if (attempt && t->session==g_chat.sid) t->session^=0x10000000U;
    t->active=true;
    t->last=t->opened=NOW;
    g_chat.sid=t->session;
    g_portrait.lineNo=0;
    g_chat.samples=app.count;
    g_chat.packets=g_chat.received=g_chat.played=g_chat.lines=0;
    app.bad=0;
    SetPhase(SEND,attempt ? "正在重传" : "正在发送");
    Caption("你",app.test ? "连接自检" : "正在识别语音");
    if (!attempt) Motion(3);
}

static void Open(void)
{
    Upload(0U);
}

static void Capture(void)
{
    int rc;
    while ((rc=BspMicStream_NextBlock(app.block))>0)
    {
        g_chat.blocks++;
        bool voice=ChatVad_Step(app.block,app.phase==RECORD)!=0U;
        g_chat.level=voice;
        if (app.phase==LISTEN)
        {
            memcpy(HISTORY+app.head*BLOCK,app.block,BLOCK*2U);
            app.head=(app.head+1)%PRE;
            if (app.held<PRE) app.held++;
            if (!voice) continue;
            for (unsigned k=0;k<app.held;k++)
            {
                unsigned n=(app.head+PRE-app.held+k)%PRE;
                memcpy(RAW+app.count,HISTORY+n*BLOCK,BLOCK*2U);
                app.count+=BLOCK;
            }
            /* Pre-roll is already copied. The DMA ring keeps capturing
             * during the one-time palette/background restore. */
            if (g_night.stage==N_CLOSED && !LeaveRoom(true)){
                Error(21,"背景恢复失败",false);
                return;
            }
            SetPhase(RECORD,"正在录音");
            Caption("你","停顿两秒后自动发送，轻触可取消");
        }
        else
        {
            memcpy(RAW+app.count,app.block,BLOCK*2U);
            app.count+=BLOCK;
            app.quiet=voice ? 0U : app.quiet+1U;
        }
        if (app.quiet>=QUIET || app.count>=VOICE_CHAT_SAMPLES)
        {
            bool valid=BspMicStream_Stop();
            g_chat.adc=0; app.mic=false;
            if (!valid) Error(41,"录音不完整，请再说一次",false);
            else Open();
            return;
        }
    }
    if (rc<0) Error(42,"录音中断",false);
}

static bool Receive(Turn *t,VoiceMessage *m)
{
    if (m->kind==VOICE_IDLE || m->session!=t->session) return true;
    g_chat.lastKind=m->kind; g_chat.lastSeq=m->sequence;
    if (m->kind==VOICE_ERROR)
    {
        /* The PC cannot dispatch any command before a verified END.
         * Only replay an incomplete upload with the same local PCM. */
        if ((m->code==VOICE_INCOMPLETE || m->code==VOICE_LINK) && !t->ended && bell.attempt<2U){
            g_clockStatus.retries++;
            Cancel();
            Upload(bell.attempt+1U);
            return true;
        }
        Error(50U+m->code,m->code==VOICE_LINK ? "请检查网络和电脑语音服务" :
              m->code==VOICE_INCOMPLETE ? "录音上传不完整，请轻触重试" : "电脑处理失败，请查看服务日志",false);
        return true;
    }
    if (m->sequence!=t->in++) return false;
    g_chat.packets=t->in;
    t->last=NOW;
    if (m->kind==VOICE_READY && !t->ready) {t->ready=true;return true;}
    if (!t->ended) return false;
    if (m->kind==VOICE_CHAT_WAIT) return true;
    if (m->kind==VOICE_CHAT_TEXT && !t->received && m->size<sizeof(app.transcript))
    {
        unsigned skip=0;
        if (m->code==CLOCK_CODE){
            if (!ClockCommand(m)) return false;
            skip=16U;
        }else if (m->code==BG_GOODNIGHT){
            if (g_night.stage!=N_IDLE || !ChatMedia_HasScenes()) return false;
            g_night.previous=scene.state;
            g_night.stage=N_REQUEST;
            if (!ChangeScene(BG_ROOM)) return false;
        }else if ((m->code & BG_REPLY) && !ChangeScene(m->code & 0x7fU)) return false;
        memcpy(app.transcript,m->payload+skip,m->size-skip);
        app.transcript[m->size-skip]=0;
        Caption("你",m->size ? app.transcript : "刚才没有听清");
        return true;
    }
    if (m->kind==VOICE_FINAL || m->kind==VOICE_SILENCE)
    {
        if ((t->received<3U && t->lines[t->received].length) ||
            (m->kind==VOICE_FINAL && t->received==0)) return false;
        t->silent=m->kind==VOICE_SILENCE;
        t->done=true; t->active=false;
        return true;
    }
    if (t->received>=3U) return false;
    Line *l=&t->lines[t->received];
    if (m->kind==VOICE_CHAT_LINE && !l->length && m->size>8U &&
        m->size-8U<sizeof(l->title) && m->code>0U && m->code<=10U)
    {
        l->action=m->code;
        l->length=U32(m->payload); l->crc=U32(m->payload+4);
        memcpy(l->title,m->payload+8,m->size-8U);
        l->title[m->size-8U]=0;
        return l->length && l->length<=CAP;
    }
    if (m->kind!=VOICE_CHAT_AUDIO || !m->size || (m->size&1) || m->size/2U>l->length-l->got) return false;
    int16_t *pcm=AUDIO(t->received);
    memcpy(pcm+l->got,m->payload,m->size);
    l->got+=m->size/2U;
    g_chat.received+=m->size/2U;
    if (l->got==l->length)
    {
        g_chat.crc=ChatMedia_Crc(pcm,l->length*2U);
        if (g_chat.crc!=l->crc) return false;
        g_chat.lines=++t->received;
    }
    return true;
}

static bool ClockCapable(void)
{
    return !app.test || g_clockStatus.test==3U;
}

static void Exchange(void)
{
    Turn *t=&app.t;
    uint32_t now=NOW;
    if (!t->active) return;
    if (now-t->last>(t->ended ? VOICE_CHAT_WAIT_MS : 12000U) || now-t->opened>180000U)
    {
        Error(60,"连接超时，请检查电脑服务",false);
        return;
    }
    /* Bound outstanding PCM packets on the ESP's 26-frame queue. Leave
     * the audio download cadence unchanged to keep the speaker fed. */
    unsigned spacing=(t->ended && t->received==0U && !t->lines[0].length) ? 6U : 1U;
    if (t->ready && !t->ended) spacing=bell.attempt==0U ? 6U : bell.attempt==1U ? 14U : 24U;
    if (now-t->lastPoll<spacing) return;
    uint32_t gen=BspVoiceBus_Ready();
    if (!gen || gen==app.generation) return;
    g_chat.generation=app.generation=gen;
    t->lastPoll=now;
    VoiceMessage *m=&app.msg;
    m->session=m->sequence=m->size=m->code=0;
    m->kind=VOICE_IDLE;
    if (t->out==0)
    {
        uint32_t flags=BG_HEADER | (app.test ? 0x100U : 0U);
        if (ChatMedia_HasScenes()) flags|=BG_NIGHT_CAP | scene.state;
        if (ClockCapable()) flags|=CLOCK_CAP;
        uint32_t begin[]={VOICE_CHAT_SIGNATURE,app.dialog,flags};
        m->kind=VOICE_BEGIN; m->code=VOICE_CHAT_MODE;
        m->size=sizeof(begin); memcpy(m->payload,begin,sizeof(begin));
    }
    else if (t->ready && !t->ended)
    {
        if (t->sent<app.count)
        {
            uint32_t n=app.count-t->sent;
            if (n>480) n=480;
            m->kind=VOICE_PCM; m->size=n*2U;
            memcpy(m->payload,RAW+t->sent,m->size);
            t->sent+=n;
        }
        else
        {
            m->kind=VOICE_END;
            uint32_t end[6]={app.count,ChatMedia_Crc(RAW,app.count*2U),0};
            Clock_Report(&reminders,NOW,end+3);
            m->size=ClockCapable() ? sizeof(end) : 12U;
            memcpy(m->payload,end,m->size);
            t->ended=true;
            SetPhase(THINK,"思考中");
        }
    }
    if (m->kind!=VOICE_IDLE)
    {
        m->session=t->session; m->sequence=t->out++;
        t->last=NOW;
    }
    size_t n=VoiceWire_Encode(app.tx,m);
    memset(app.tx+n,0,1024-n);
    if (!BspVoiceBus_Exchange(app.tx,app.rx)) {Error(61,"板间通信中断",false);return;}
    if (!VoiceWire_Decode(app.rx,1024,m))
    {
        if (++app.bad>=2) Error(62,"返回数据不完整",false);
        return;
    }
    app.bad=0;
    if (!Receive(t,m)) Error(63,"语音数据校验失败",false);
}

static void Rest(void)
{
    app.wake=NOW+480U;
    SetPhase(REST,g_night.stage==N_CLOSED ? "轻触唤醒" : "准备中");
}

static void Playback(void)
{
    Turn *t=&app.t;
    if (t->played<t->received)
    {
        Line *l=&t->lines[t->played];
        int16_t *pcm=AUDIO(t->played);
        bool begin=!t->playing;
        if (begin)
        {
            unsigned status=BspAudio_StreamStart();
            if (status!=BSP_AUDIO_OK) {Error(70+status,"喇叭启动失败",false);return;}
            t->pos=0; t->playing=true; t->started=NOW;
            SetPhase(SPEAK,"轻触打断");
            Caption("七宫",l->title);
            /* 在本句 I2S 入队前提交字幕，避免动画或下一包抢先刷新。 */
            lv_refr_now(lv_display_get_default());
            g_portrait.lineNo=t->played+1U;
            if (g_night.stage==N_REQUEST){
                g_night.bedFrames=g_night.wakeFrames=0;
                g_night.started=NOW;
                g_night.stage=N_WAVE;
                Motion(WAVE);
            }else Motion(l->action);
        }
        if (BspAudio_StreamError() || NOW-t->started>20000U)
        {
            Error(78,"语音播放中断",false);
            return;
        }
        while (t->pos<l->length)
        {
            unsigned n=BspAudio_StreamFree()/3U;
            if (!n) break;
            if (n>256U) n=256U;
            if (n>l->length-t->pos) n=l->length-t->pos;
            for (unsigned i=0;i<n;i++)
            {
                unsigned j=t->pos+i;
                int a=app.test ? 0 : pcm[j],b=app.test || j+1>=l->length ? a : pcm[j+1];
                app.play[3*i]=a;
                app.play[3*i+1]=(2*a+b)/3;
                app.play[3*i+2]=(a+2*b)/3;
            }
            BspAudio_StreamWrite(app.play,n*3U);
            t->pos+=n;
            if (t->pos==l->length) BspAudio_StreamEnd();
        }
        if (begin) BspAudio_StreamBegin();
        if (t->pos==l->length && BspAudio_StreamFrames()>=3U*l->length)
        {
            g_chat.underruns+=BspAudio_StreamUnderruns();
            BspAudio_StreamStop();
            g_chat.played+=l->length;
            t->playing=false;
            t->played++;
            if (!t->done && t->played==t->received && g_night.stage==N_IDLE)
            {
                SetPhase(THINK,"思考中");
                Motion(3);
            }
        }
    }
    if (t->done && t->played==t->received)
    {
        if (g_night.stage==N_WAVE || g_night.stage==N_HANDS) return;
        if (g_night.stage==N_REQUEST) (void)LeaveRoom(false);
        g_chat.turnMs=NOW-t->opened;
        if (app.test)
        {
            app.clip=0;
            if (g_night.stage==N_CLOSED){
                g_night.check=1U;
                app.wake=NOW+1250U;
                SetPhase(CHECKED,"轻触唤醒");
            }else SetPhase(CHECKED,"自检完成");
        }
        else
        {
            if (t->silent) Caption("七宫","我在听，请说话");
            Rest();
        }
    }
}

/* Non-musical alarm buzzer, two short pulses at the same frequency.
 * Feed the existing 48 kHz DMA queue; never block waiting for a pulse. */
static void RingAudio(void)
{
    static const int16_t cycle[24]={0,2071,4000,5657,6928,7727,8000,7727,6928,5657,4000,2071,
                             0,-2071,-4000,-5657,-6928,-7727,-8000,-7727,-6928,-5657,-4000,-2071};
    if (!bell.audio) return;
    if (BspAudio_StreamError()){
        BspAudio_StreamStop();
        bell.audio=false;
        g_clockStatus.audioFaults++;
        return;
    }
    uint32_t free=BspAudio_StreamFree();
    while (free){
        unsigned n=free>768U ? 768U : free;
        for (unsigned i=0;i<n;i++){
            unsigned j=bell.samples++;
            if (bell.samples>=72000U) bell.samples=0;
            if (j>=14400U) j-=14400U;
            int value=0;
            if (j<8640U){
                unsigned fade=j<480U ? j : j>8160U ? 8640U-j : 480U;
                value=cycle[(j/2U)%24U]*(int)fade/480;
            }
            app.play[i]=app.test ? 0 : value;
        }
        BspAudio_StreamWrite(app.play,n);
        free-=n;
    }
}

static void RingStop(bool later)
{
    if (bell.audio){
        g_chat.underruns+=BspAudio_StreamUnderruns();
        BspAudio_StreamStop();
        bell.audio=false;
    }
    if (later){
        Clock_Snooze(&reminders,NOW,bell.ringing);
        g_clockStatus.snoozed++;
    }else g_clockStatus.stopped++;
    bell.command=bell.ringing=scene.alert=0;
    Scene_ClearFx(&scene,app.screen);
    lv_label_set_text(bell.left,"");
    lv_label_set_text(bell.right,"");
    Caption("七宫",later ? "好，五分钟后再提醒你。" : "好，提醒已停止。");
    ClockLabels();
    Motion(later ? 6U : 5U);
    Rest();
    /* Give the confirmation gesture its own time before returning to listen. */
    app.wake=NOW+(later ? 3350U : 2750U);
    SetPhase(REST,"轻触继续");
    lv_obj_invalidate(app.body);
}

static void RingStart(unsigned due,uint32_t now)
{
    if (due & ALARM_BIT) g_clockStatus.alarmRings++;
    if (due & TIMER_BIT) g_clockStatus.timerRings++;
    uint32_t late=now-((due&ALARM_BIT) ? reminders.alarmAt : reminders.timerAt);
    if (late>g_clockStatus.late) g_clockStatus.late=late;
    if (!bell.ringing){
        Cancel();
        app.interrupt=false;
        if (g_night.stage!=N_IDLE && !LeaveRoom(true)) g_chat.error=21;
        bell.samples=0;
        bell.audio=BspAudio_StreamStart()==BSP_AUDIO_OK;
        if (bell.audio){RingAudio();BspAudio_StreamBegin();}
        else g_clockStatus.audioFaults++;
    }
    bell.ringing|=due;
    scene.alert=bell.ringing;
    bell.started=NOW;
    bell.nextCue=NOW+4700U;
    bell.command=0;
    Motion((bell.ringing&ALARM_BIT) ? WAVE : 9U);
    SetPhase(RINGING,"轻触停止");
    Caption(bell.ringing==3U ? "同时到点" : bell.ringing==1U ? "闹钟响了" : "时间到了","");
    lv_label_set_text(bell.left,"5分钟后再响");
    lv_label_set_text(bell.right,"停止提醒");
    lv_obj_invalidate(app.body);
    lv_refr_now(NULL);
}

static void ReminderTick(void)
{
    uint32_t now=NOW;
    unsigned due=Clock_Due(&reminders,now);
    if (due || reminders.active || bell.shownAlarm || bell.shownTimer) ClockLabels();
    if (due) RingStart(due,now);
    if (!bell.ringing) return;
    RingAudio();
    now=NOW;
    if (app.test){
        unsigned elapsed=now-bell.started;
        if (g_clockStatus.test==1U && elapsed>=3900U){
            bell.command=2U;
            g_clockStatus.test=2U;
        }else if (g_clockStatus.test==3U && elapsed>=2700U){
            bell.command=1U;
            g_clockStatus.test=4U;
        }
    }
    if (bell.command || now-bell.started>=60000U){
        RingStop(bell.command==2U);
        return;
    }
    /* Smoothly finish the native wave. Alternate the two gestures only at
     * a clip boundary. The countdown starts with the two-handed reminder. */
    if ((int32_t)(now-bell.nextCue)>=0 && g_night.stage==N_IDLE &&
        (!app.clip || (app.clip==9U && app.frame==0U))){
        Motion(app.action==WAVE ? 9U : WAVE);
        bell.nextCue=now+3000U;
    }
}

/* SWD-only test. Wake from real sleep using an alarm, snooze it, then
 * request an independent timer over the actual ESP link. No mic or sound. */
static void ClockCheck(void)
{
    if (app.phase==FAILED || !app.test || app.mode!=BOOT_CHAT_CHECK) return;
    if (!g_clockStatus.test && g_night.check==1U){
        Clock_Apply(&reminders,NOW,SET_ALARM,1250U,420U);
        g_night.check=2U;
        g_clockStatus.test=1U;
    }
    if (g_clockStatus.test==2U && (int32_t)(NOW-app.wake)>=0){
        if (g_night.wakeFrames!=18U || !reminders.later){Error(84,"唤醒自检失败",true);return;}
        g_night.check=3U;
        g_clockStatus.test=3U;
        Open();
    }
    if (g_clockStatus.test==4U && (int32_t)(NOW-app.wake)>=0){
        if (g_clockStatus.op!=SET_TIMER || g_clockStatus.audioFaults ||
            g_clockStatus.alarmRings!=1U || g_clockStatus.timerRings!=1U ||
            g_clockStatus.snoozed!=1U || g_clockStatus.stopped!=1U){
            Error(85,"计时自检失败",true);return;
        }
        Clock_Apply(&reminders,NOW,CANCEL_BOTH,0,0);
        ClockLabels();
        g_clockStatus.test=5U;
        app.clip=0;
        SetPhase(CHECKED,"自检完成");
        Caption("七宫","闹钟和倒计时自检完成。");
    }
}

/* 角色每行是变长 L8 像素，源起点未必对齐。仅程序 5 将已初始化的
 * SDRAM 设为普通不可缓存共享内存，保留不可执行及特权访问限制。 */
static void MotionRam(void)
{
    uint32_t previous=MPU->RNR;
    __DSB();
    MPU->RNR=1U;
    uint32_t config=MPU->RASR;
    MPU->RASR=0;
    MPU->RASR=config | (1UL<<MPU_RASR_TEX_Pos);
    MPU->RNR=previous;
    __DSB();
    __ISB();
}

void AppChat_Run(uint8_t *pixels,bool *enabled,uint32_t mode)
{
    uint32_t start=NOW;
    app.test=mode!=BOOT_CHAT_MAGIC;
    g_chat.mode=app.mode=mode;
    app.screen=pixels;
    *enabled=true;
    memset(pixels,0,384000U);
    /* LVGL 在读触摸时做逆变换，保留 Goodix 已有的物理横屏坐标。 */
    lv_display_set_rotation(lv_display_get_default(),LV_DISPLAY_ROTATION_270);
    lv_obj_t *screen=lv_screen_active();
    lv_obj_set_style_bg_color(screen,lv_color_black(),0);
    lv_obj_set_scrollable(screen,false);
    lv_obj_set_clickable(screen,true);
    lv_obj_add_event_cb(screen,Tap,LV_EVENT_CLICKED,NULL);
    Label(screen,10,20,116,"返回菜单");
    app.status=Label(screen,STATE_X,20,124,"正在加载");
    app.who=Label(screen,182,710,116,"七宫");
    bell.alarm=Label(screen,16,710,164,"");
    bell.timer=Label(screen,300,710,164,"");
    app.body=Label(screen,22,737,436,"正在读取动画");
    lv_label_set_long_mode(app.body,LV_LABEL_LONG_MODE_WRAP);
    lv_obj_set_height(app.body,54);
    bell.left=Label(screen,22,750,211,"");
    bell.right=Label(screen,247,750,211,"");
    g_chat.phase=app.phase=LOAD;
    lv_refr_now(NULL);
    uint32_t err=BspSdram_Init()==BSP_SDRAM_OK ? ChatMedia_Load(mode==BOOT_CHAT_EXPORT,Progress) : 10U;
    if (!err) {
        MotionRam();
        if (ChatMedia_HasEdges() && !Edge_Prepare(CHAT_PACK,24285696U,ENTRY(0),
                CHAT_EDGES,EDGE_BYTES,packedFrame,sizeof(packedFrame))) err=22U;
    }
    g_chat.assetsMs=NOW-start;
    if (!err)
    {
        Scene_Prepare(&scene,ChatMedia_HasScenes() ? BG_DAY : 0U);
        g_sceneStatus[0]=scene.state;
        PaintScene();
        TintInit();
        if (BspLcd_SetPalette(scene.palette,256)!=BSP_LCD_OK) err=18;
        else
        {
            app.display=true;
            lv_obj_invalidate(screen);
            if (!Draw(90U)) err=19;
        }
    }
    if (err) Error(err,err>=30 ? "安装包更新未完成，请检查存储卡" : "请检查存储卡中的七宫资源",true);
    else if (mode==BOOT_CHAT_EXPORT)
    {
        SetPhase(CHECKED,"安装完成");
        Caption("七宫","程序包已写入存储卡并校验");
    }
    else if (app.test && !InspectPortrait()) Error(21,"竖屏动画校验失败",true);
    else if (!BspVoiceBus_Init()) Error(20,"语音通信启动失败",true);
    else
    {
        app.dialog=(DWT->CYCCNT ^ NOW ^ g_chat.assetsMs<<16U)|1U;
        Caption("七宫","我在听，请说话");
        if (app.test)
        {
            /* 不开 ADC，发送 4 秒已知递增样本以检查完整上行链路。自检播放只输出零。 */
            app.count=4*VOICE_RATE;
            for (unsigned i=0;i<app.count;i++) RAW[i]=(int16_t)i;
            Open();
        }
        else Listen();
    }
    lv_refr_now(NULL);
    for (;;)
    {
        g_chat.elapsed=NOW-start;
        g_chat.scan=BspLcd_ScanResult();
        lv_timer_handler();
        if (app.back) {
            if (bell.audio) BspAudio_StreamStop();
            Cancel();BspBoot_ReturnToMenu();
        }
        ReminderTick();
        if (app.interrupt && !app.test)
        {
            app.interrupt=false;
            bool tapWake=g_night.stage==N_CLOSED && (app.phase==LISTEN || app.phase==REST);
            if (tapWake){
                if (!LeaveRoom(true)) Error(21,"背景恢复失败",false);
                else {
                    if (app.phase==LISTEN) SetPhase(LISTEN,"正在听");
                    Caption("七宫","我醒啦。");
                }
            }else{
                Cancel();
                if (!LeaveRoom(true)) Error(21,"背景恢复失败",false);
                else {
                    Caption("七宫","我在听，请说话");
                    Rest();
                }
            }
        }
        if (app.phase==LISTEN || app.phase==RECORD) Capture();
        else if (app.phase>=SEND && app.phase<=SPEAK)
        {
            Exchange();
            if (app.phase!=FAILED) Playback();
        }
        else if (app.phase==REST && (int32_t)(NOW-app.wake)>=0) Listen();
        if (g_night.stage==N_CLOSED && (app.phase==REST || app.phase==CHECKED)) NightLight();
        ClockCheck();
        if (!Animate()) {app.clip=0;app.display=false;Error(21,"动画数据损坏",true);}
        if (app.display && (!app.test || bell.ringing)) Scene_Effects(&scene,app.screen,NOW);
        if (app.test && g_clockStatus.test){
            unsigned slot=3U;
            if (bell.ringing==1U && NOW-bell.started>2400U) slot=0;
            if (bell.ringing==2U && NOW-bell.started>800U) slot=2;
            if (g_clockStatus.test==3U && !bell.ringing && g_clockStatus.timerLeft==7U) slot=1;
            if (slot<3U && !(g_clockStatus.captures & (1U<<slot))){
                lv_refr_now(NULL);
                memcpy((void *)(0xC1C00000UL+slot*0x60000UL),app.screen,384000U);
                g_clockStatus.captures|=1U<<slot;
            }
        }
        BspBoot_Idle();
    }
}
