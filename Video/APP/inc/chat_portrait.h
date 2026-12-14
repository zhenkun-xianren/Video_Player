#ifndef APP_CHAT_PORTRAIT_H
#define APP_CHAT_PORTRAIT_H

#include <stdint.h>
#include <stdbool.h>
#include <string.h>

/* 只有程序 5 使用竖屏。屏幕右侧向上，LVGL 坐标 (x,y) -> LTDC (799-y,x)。
 * 原片按 320x480 储存。每 8 行转置成连续的 12 字节，避免按列跨 800 字节写屏。 */
enum { PORTRAIT_W=480, PORTRAIT_H=800, PITCH=800, SRC_W=320, SRC_H=480,
       SRC_X=240, PANEL_Y=708, HEADER_END=56, BACK_END=126, STATE_X=346 };
typedef struct {
    uint8_t source[SRC_H*SRC_W];
    uint16_t left[SRC_H], right[SRC_H];
} Portrait;

static inline unsigned Portrait_Offset(unsigned x,unsigned y)
{
    return x*PITCH+799U-y;
}

static inline unsigned Portrait_Scale(unsigned pos)
{
    return pos+pos/2U;
}

static inline uint8_t Portrait_Background(const uint8_t *background,unsigned x,unsigned y)
{
    unsigned row=(2U*y+1U)/3U;
    if (row>=SRC_H) row=SRC_H-1U;
    return background[row*PITCH+SRC_X+(2U*x+1U)/3U];
}

static inline void Portrait_Band(const Portrait *p,uint8_t *dst,unsigned y,unsigned lo,unsigned hi)
{
    if (lo>=hi) return;
    uint8_t *out=dst+Portrait_Offset(Portrait_Scale(lo),Portrait_Scale(y)+11U);
    const uint8_t *s=p->source+SRC_W*y+lo;
    for (unsigned x=lo;x<hi;x++,s++)
    {
        /* 8 行源像素从下往上读。偶数行显示 1 次，奇数行显示 2 次。 */
        uint8_t run[12]={s[7*SRC_W],s[7*SRC_W],s[6*SRC_W],s[5*SRC_W],
                         s[5*SRC_W],s[4*SRC_W],s[3*SRC_W],s[3*SRC_W],
                         s[2*SRC_W],s[SRC_W],s[SRC_W],s[0]};
        memcpy(out,run,12);
        if (x&1U) memcpy(out+PITCH,run,12);
        if (x+1U<hi) out+=(x&1U) ? 2U*PITCH : PITCH;
    }
}

static void Portrait_Init(Portrait *p,uint8_t *dst,const uint8_t *bg)
{
    memset(p->left,0,sizeof(p->left));
    memset(p->right,0,sizeof(p->right));
    for (unsigned y=0;y<SRC_H;y++)
        memcpy(p->source+SRC_W*y,bg+PITCH*y+SRC_X,SRC_W);
    for (unsigned y=0;y<SRC_H;y+=8U) Portrait_Band(p,dst,y,0,SRC_W);
    for (unsigned x=0;x<PORTRAIT_W;x++)
        memset(dst+x*PITCH,Portrait_Background(bg,x,799),80U);
}

static bool Portrait_Frame(Portrait *p,uint8_t *dst,const uint8_t *bg,
                           const uint8_t *frame,uint32_t length)
{
    if (length<4U*SRC_H) return false;
    const uint8_t *src=frame+4U*SRC_H;
    uint32_t left=length-4U*SRC_H;
    for (unsigned y=0;y<SRC_H;y+=8U)
    {
        unsigned lo=SRC_W,hi=0;
        for (unsigned k=y;k<y+8U;k++)
        {
            uint16_t pair[2];
            memcpy(pair,frame+4U*k,4);
            unsigned x=pair[0],n=pair[1],end=x+n;
            unsigned prev=p->left[k],stop=p->right[k];
            if (end>SRC_W || n>left) return false;
            uint8_t *line=p->source+SRC_W*k;
            const uint8_t *base=bg+PITCH*k+SRC_X;
            if (prev<stop)
            {
                if (prev<lo) lo=prev;
                if (stop>hi) hi=stop;
                if (!n || x>=stop || end<=prev) memcpy(line+prev,base+prev,stop-prev);
                else
                {
                    if (x>prev) memcpy(line+prev,base+prev,x-prev);
                    if (stop>end) memcpy(line+end,base+end,stop-end);
                }
            }
            if (n)
            {
                if (x<lo) lo=x;
                if (end>hi) hi=end;
                /* In QGP1 a row may include holes between hands, hair or
                 * clothing. Entries 0..47 are not part of the character. */
                for (unsigned i=0;i<n;i++)
                    line[x+i]=src[i]>=48U ? src[i] : base[x+i];
                src+=n;
                left-=n;
            }
            p->left[k]=x;
            p->right[k]=end;
        }
        if (lo>=hi) continue;
        /* 顶角按钮和底栏不属于动画脏区。 */
        if (Portrait_Scale(y+8U)>PANEL_Y ||
            (Portrait_Scale(y)<HEADER_END &&
             (Portrait_Scale(lo)<BACK_END || Portrait_Scale(hi)>STATE_X))) return false;
        Portrait_Band(p,dst,y,lo,hi);
    }
    return !left;
}
#endif
