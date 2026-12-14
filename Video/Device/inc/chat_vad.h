#ifndef CHAT_VAD_H
#define CHAT_VAD_H
#include <stdint.h>
#include <stdbool.h>
void ChatVad_Reset(void);
unsigned ChatVad_Step(const int16_t *in, bool recording);
#endif
