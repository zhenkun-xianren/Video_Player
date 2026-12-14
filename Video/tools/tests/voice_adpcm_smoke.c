/* 在主机上重放历史 PCM，直接运行 ESP32 草稿模块，不访问任何麦克风。 */
#include "voice_adpcm.h"
#include <stdio.h>
#ifdef _WIN32
#include <io.h>
#include <fcntl.h>
#endif

/** @brief 从标准输入读入单声道 PCM16，输出每批原因、帧数和 ADPCM 字节。 */
int main(void)
{
#ifdef _WIN32
    _setmode(_fileno(stdin), _O_BINARY);
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    VoiceDraft draft = {0};
    uint8_t pcm[VOICE_PREVIEW_SAMPLES * 2U];
    if (!VoiceDraft_Start(&draft))
        return 1;
    while (fread(pcm, 1U, sizeof(pcm), stdin) == sizeof(pcm))
    {
        int reason = VoiceDraft_Push(&draft, pcm);
        if (reason < 0)
            return 2;
        if (reason)
        {
            if (fputc(reason, stdout) == EOF || fputc((int)draft.pending, stdout) == EOF ||
                fwrite(draft.packets, VOICE_ADPCM_BYTES, draft.pending, stdout) != draft.pending)
                return 3;
            VoiceDraft_Sent(&draft);
        }
    }
    VoiceDraft_Stop(&draft);
    return ferror(stdin) || ferror(stdout);
}
