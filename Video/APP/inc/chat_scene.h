#ifndef CHAT_SCENE_H
#define CHAT_SCENE_H
#include "chat_portrait.h"
#include "port_chat_media.h"

/* Low nibble names a scene. Bit 4 remembers an explicit request for automatic
 * backgrounds. The board reports its actual choice with every new turn. */
enum { BG_DAWN=1,BG_DAY,BG_DUSK,BG_NIGHT,BG_WINTER,BG_RAIN,BG_HEAT,BG_ROOM,
       BG_SNOW,BG_WIND,BG_AUTO=16,BG_REPLY=128,BG_POINTS=512 };
#define BG_HEADER 0x42470000U
#define BG_NIGHT_CAP 0x400U   /* Advertise support in the existing BEGIN flags. */
#define BG_GOODNIGHT (BG_REPLY|0x20U|BG_ROOM)
typedef struct {
    uint32_t palette[256], pos[BG_POINTS];
    uint8_t saved[BG_POINTS];
    const uint8_t *image,*plane;
    unsigned count,lastTick,state;
    bool sleeping;
    unsigned alert;
} ChatScene;

static bool Scene_Valid(unsigned state)
{
    return (state&~31U)==0 && (state&15U)<=BG_WIND;
}
static uint8_t Scene_Pixel(const ChatScene *s,unsigned x,unsigned y)
{
    if (!s->image) return Portrait_Background(CHAT_PACK,x,y);
    return s->image[((y*2U+1U)/3U)*320U+(x*2U+1U)/3U];
}
static void Scene_Prepare(ChatScene *s,unsigned state)
{
    unsigned id=state&15U;
    s->state=state;
    s->sleeping=false;
    s->count=0;
    s->plane=CHAT_PACK;
    s->image=NULL;
    memcpy(s->palette,CHAT_INDEX+64U,sizeof(s->palette));
    if (!id) return;
    if (id==BG_SNOW) id=BG_WINTER;
    if (id==BG_WIND) id=BG_DAY;
    const uint8_t *tile=CHAT_SCENES+(id-1U)*SCENE_STRIDE;
    memcpy(s->palette+16U,tile,32U*4U);
    s->image=tile+512U;
    s->plane=SCENE_WORK;
    /* Retain V19's 800-byte row stride. Keep the validated QGP1 pack intact. */
    for (unsigned y=0;y<SRC_H;y++)
        memcpy(SCENE_WORK+y*PITCH+SRC_X,s->image+y*SRC_W,SRC_W);
}
static void Scene_Paint(ChatScene *s,Portrait *p,uint8_t *dst)
{
    Portrait_Init(p,dst,s->plane);
    if (s->image)
        for (unsigned x=0;x<PORTRAIT_W;x++)
            for (unsigned y=720;y<PORTRAIT_H;y++)
                dst[Portrait_Offset(x,y)]=Scene_Pixel(s,x,y);
}

static void Scene_ClearFx(ChatScene *s,uint8_t *dst)
{
    while (s->count) {
        unsigned i=--s->count;
        dst[s->pos[i]]=s->saved[i];
    }
}
static void Scene_Spot(ChatScene *s,uint8_t *dst,unsigned x,unsigned y,uint8_t color)
{
    if (x>=480 || y<HEADER_END || y>=PANEL_Y || s->count>=BG_POINTS) return;
    unsigned at=Portrait_Offset(x,y);
    /* Never draw over a character cell. Check against the original plate. */
    if (dst[at]!=Scene_Pixel(s,x,y)) return;
    s->pos[s->count]=at;
    s->saved[s->count++]=dst[at];
    dst[at]=color;
}
/* The bell swings about its hanger. Reuse the weather pixel mask to keep
 * every stroke behind the sprite and restore the background on each tick. */
static void Scene_Bell(ChatScene *s,uint8_t *dst,unsigned tick)
{
    static const int8_t tilt[]={0,2,4,2,0,-2,-4,-2};
    int angle=tilt[tick%8];
    for (int y=0;y<=31;y++){
        int center=427+angle*y/16;
        int w=y<4 ? 2 : y<10 ? 5+y-4 : y<23 ? 11+(y-10)/5 : 13+(y-23);
        if (y>26) w=3;
        for (int x=-w;x<=w;x++){
            int a=x<0?-x:x;
            if (y>4 && y<25 && a<w-2 && x!=-6) continue;
            unsigned color=a==w || y==0 || y==26 ? 2 : y<25 && x==-6 ? 1 : 4;
            Scene_Spot(s,dst,center+x,96+y-angle*x/16,color);
        }
        if (y>=6 && y<21){
            int dx=20+(int)(tick%3)*2-(y-13)*(y-13)/11;
            for (int k=0;k<2;k++){
                Scene_Spot(s,dst,427+dx+k,96+y,1);
                Scene_Spot(s,dst,427-dx-k,96+y,1);
            }
        }
    }
}
/* Sparse background effects update independently of the 411 animation cells.
 * No extra display layer and no writes to buttons or the caption area. */
static void Scene_Effects(ChatScene *s,uint8_t *dst,uint32_t now)
{
    if ((!s->image && !s->alert) || (s->count && now-s->lastTick<80U)) return;
    Scene_ClearFx(s,dst);
    s->lastTick=now;
    unsigned tick=now/80U,id=s->state&15U;
    if (s->alert) Scene_Bell(s,dst,tick);
    /* Reuse the effect backing store, including its foreground and UI guards. */
    if (id==BG_ROOM && s->sleeping){
        for(unsigned j=0;j<2;j++){
            unsigned t=(tick+j*18U)%36U;
            unsigned x=366U+t, y=182U-t*3U, size=6U+t/6U;
            if(t<3U || t>32U) continue;
            for(unsigned i=0;i<=size;i++){
                Scene_Spot(s,dst,x+i,y,1);
                Scene_Spot(s,dst,x+size-i,y+i,1);
                Scene_Spot(s,dst,x+i,y+size,1);
            }
        }
    }
    bool flakes=id==BG_SNOW || id==BG_WINTER, rain=id==BG_RAIN;
    unsigned n=rain ? 72U : id==BG_SNOW ? 104U : flakes ? 36U : id==BG_WIND ? 18U : 25U;
    for (unsigned i=0;i<n;i++){
        unsigned seed=(i+19U)*2654435761U;
        unsigned x=seed%480U,y=(seed>>12)%648U;
        if (flakes || rain){
            unsigned v=(rain?23U:1U)+i%(rain?10U:4U);
            x=(x+480U-(tick*(rain?5U:1U))%480U)%480U;
            y=56U+(y+tick*v)%648U;
            if (rain){
                for (unsigned k=0;k<6;k++) Scene_Spot(s,dst,x-k/3U,y+k,7);
            } else {
                Scene_Spot(s,dst,x,y,1);
                if (i%3U){Scene_Spot(s,dst,x+1U,y,1);Scene_Spot(s,dst,x,y+1U,7);}
            }
        }else if (id==BG_WIND){
            x=(x+tick*(8U+i%5U))%505U;
            for (unsigned k=0;k<13;k++) Scene_Spot(s,dst,x+k,56U+y+k/8U,7);
        }else if (id==BG_NIGHT || id==BG_ROOM){
            if ((tick+i*11U)%37U>=14U) continue;
            if (id==BG_ROOM && x>140U) continue;
            y=60U+y%212U;
            Scene_Spot(s,dst,x,y,1);
            if ((tick+i*11U)%37U<6U){
                Scene_Spot(s,dst,x+1U,y,7);Scene_Spot(s,dst,x-1U,y,7);
                Scene_Spot(s,dst,x,y+1U,7);Scene_Spot(s,dst,x,y-1U,7);
            }
        }else{
            y=56U+(y+648U-tick%648U)%648U;
            x=(x+tick/3U)%480U;
            Scene_Spot(s,dst,x,y,id==BG_DAY?1:8);
            if (id==BG_HEAT||i%4U==0U) Scene_Spot(s,dst,x+1U,y,1);
        }
    }
}
#endif
