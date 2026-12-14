#ifndef PORT_CHAT_MEDIA_H
#define PORT_CHAT_MEDIA_H
#include <stdint.h>
#include <stdbool.h>
#define CHAT_INDEX ((uint8_t *)0xC0000000UL)
#define CHAT_PACK ((uint8_t *)0xC0002200UL)
uint32_t ChatMedia_Crc(const void *data, uint32_t length);
uint32_t ChatMedia_Load(bool publish, void (*poll)(unsigned percent));
extern volatile uint32_t g_media[8];
#endif
