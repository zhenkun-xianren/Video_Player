#ifndef PORT_CHAT_MEDIA_H
#define PORT_CHAT_MEDIA_H
#include <stdint.h>
#include <stdbool.h>
#define CHAT_INDEX ((uint8_t *)0xC0000000UL)
#define CHAT_PACK ((uint8_t *)0xC0002200UL)
/* 3 check-frame slots finish before C1D20000. Backgrounds stay above audio. */
#define CHAT_SCENES ((uint8_t *)0xC1D20000UL)
#define SCENE_STRIDE (512U+320U*536U)
#define SCENE_BYTES (SCENE_STRIDE*8U)
#define SCENE_WORK ((uint8_t *)0xC1E80000UL)
/* At startup only: patches can borrow the unused capture/playback buffers.
 * The nine 12 KiB lookup tables stay below both the mic and caption regions. */
#define CHAT_EDGES ((uint8_t *)0xC1730000UL)
#define EDGE_BYTES 3749888U
bool ChatMedia_HasEdges(void);
bool ChatMedia_HasScenes(void);
uint32_t ChatMedia_Crc(const void *data, uint32_t length);
uint32_t ChatMedia_Load(bool publish, void (*poll)(unsigned percent));
extern volatile uint32_t g_media[8];
#endif
