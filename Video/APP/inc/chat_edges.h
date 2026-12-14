#ifndef CHAT_EDGES_H
#define CHAT_EDGES_H

#include <stdint.h>
#include <stdbool.h>
#include <string.h>

/* One immutable blend table per background including the original purple.
 * A tag is distinct from an L8 color. Tag 0 returns the background exactly. */
enum { EDGE_TABLE=48U*256U, EDGE_INDEX=9U*EDGE_TABLE, EDGE_FIRST=EDGE_INDEX+2048U };

static bool Edge_Apply(uint8_t *cells,unsigned width,const uint8_t *patch,unsigned bytes)
{
    while (bytes){
        unsigned op=*patch++;
        bytes--;
        unsigned n=(op & (op<128U ? 127U:63U))+1U;
        if (n>width) return false;
        if (op>=192U){
            if (n>bytes) return false;
            /* The 16-bit SDRAM bus requires byte writes for unaligned edges. */
            for (unsigned i=0;i<n;i++) ((volatile uint8_t *)cells)[i]=patch[i];
            patch+=n;
            bytes-=n;
        }else if (op>=128U){
            for (unsigned i=0;i<n;i++) ((volatile uint8_t *)cells)[i]=0;
        }
        cells+=n;
        width-=n;
    }
    return width==0;
}

/* Apply to the RAM copy once. The SD motion file, spans and frame timings
 * are never modified. The patch tail can be reused for audio after this. */
static bool Edge_Prepare(uint8_t *pack,uint32_t packSize,const uint8_t *entries,
                         const uint8_t *edge,uint32_t edgeSize,uint8_t *scratch,uint32_t capacity)
{
    if (edgeSize<EDGE_FIRST) return false;
    for (unsigned i=0;i<411U;i++){
        uint32_t off,bytes,first,end;
        memcpy(&off,entries+16U*i,4);
        memcpy(&bytes,entries+16U*i+4U,4);
        memcpy(&first,edge+EDGE_INDEX+4U*i,4);
        memcpy(&end,edge+EDGE_INDEX+4U*(i+1U),4);
        if (off<384000U || off>=packSize || bytes<1920U || bytes>packSize-off ||
            first<EDGE_FIRST || end<=first || end>edgeSize || end-first>capacity) return false;
        /* A patch can begin anywhere in a sector. Fetch an aligned block. */
        uint32_t aligned=first & ~31U, limit=(end+31U)&~31U;
        if (limit<end || limit>edgeSize || limit-aligned>capacity) return false;
        memcpy(scratch,edge+aligned,limit-aligned);
        if (!Edge_Apply(pack+off+1920U,bytes-1920U,scratch+(first-aligned),end-first)) return false;
    }
    return true;
}
#endif
