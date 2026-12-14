/* 仅用于板上判断起止，原始录音不会经过窗函数或降噪。 */
#include "chat_vad.h"
#include <math.h>
#include <string.h>

#ifdef VIDEO_VOICE_APPLICATION
#define FAST __attribute__((section(".bss.chat")))
#else
#define FAST
#endif
#define N 512U
#define FIRST 9U
#define LAST 70U

static struct {
    float re[N], im[N], sinT[N/2], cosT[N/2], window[N], noise[LAST];
    int16_t tail[N-320];
    unsigned votes, frames;
    uint8_t sustained[LAST];
    float ambient;
} state FAST;

/* 来自本板无语音录音的频谱中值。用缓慢分位数跟踪适应工作环境。 */
static const uint8_t quiet[] = {79,62,65,59,48,34,39,27,26,28,30,28,34,25,23,21,19,19,20,21,19,24,18,20,16};

void ChatVad_Reset(void)
{
    memset(&state, 0, sizeof(state));
    for (unsigned i=0;i<N/2;i++)
    {
        float a = 6.283185307f*i/N;
        state.cosT[i] = cosf(a);
        state.sinT[i] = -sinf(a);
        state.window[i] = state.window[N-1-i] = .5f - .5f*cosf(6.283185307f*i/(N-1));
    }
    for (unsigned i=FIRST;i<LAST;i++)
        state.noise[i] = (i-FIRST < sizeof(quiet) ? quiet[i-FIRST] : 15.0f)*256.0f;
}

static void Spectrum(const int16_t *in)
{
    unsigned rev=0;
    int32_t sum=0;
    for (unsigned i=0;i<N;i++)
        sum += i<N-320 ? state.tail[i] : in[i-(N-320)];
    float dc=sum*(1.0f/N);
    for (unsigned i=0;i<N;i++)
    {
        float v = i<N-320 ? state.tail[i] : in[i-(N-320)];
        state.re[rev]=(v-dc)*state.window[i];
        state.im[rev]=0;
        unsigned bit=N/2;
        while (bit && (rev & bit)) {rev ^= bit; bit >>= 1;}
        rev |= bit;
    }
    memcpy(state.tail,in+320-(N-320),sizeof(state.tail));
    for (unsigned h=1;h<N;h*=2)
        for (unsigned j=0;j<h;j++)
        {
            unsigned k = j*(N/2)/h;
            float c=state.cosT[k], s=state.sinT[k];
            for (unsigned l=j;l<N;l+=2*h)
            {
                unsigned r=l+h;
                float x=c*state.re[r]-s*state.im[r], y=s*state.re[r]+c*state.im[r];
                state.re[r]=state.re[l]-x; state.im[r]=state.im[l]-y;
                state.re[l]+=x; state.im[l]+=y;
            }
        }
}

unsigned ChatVad_Step(const int16_t *in, bool recording)
{
    Spectrum(in);
    /* 以板上静音频谱为基准跟踪整帧底噪。各频点限幅后再求均值，
     * 避免个别很强的人声谐波把整段的起录门限拉高。 */
    float best=0,total=0;
    for (unsigned i=FIRST;i<LAST;i++)
    {
        float re=state.re[i], im=state.im[i], mag=sqrtf(re*re+im*im);
        float ref=state.noise[i];
        float baseline=(i-FIRST < sizeof(quiet) ? quiet[i-FIRST]:15.0f)*256.0f;
        float raw=mag/baseline;
        total+=raw<2.5f ? raw:2.5f;
        float level=baseline*state.ambient;
        float score=mag/(level>ref ? level:ref);
        /* 单个频点持续突出约一秒时吸收到噪声参考，避免稳态干扰
         * 在录音期间一直清空尾静音计数。只更新检测器，不改 PCM。 */
        if (score>2.5f)
        {
            if (state.sustained[i]<50U) state.sustained[i]++;
        }
        else if (state.sustained[i]) state.sustained[i]--;
        if (state.sustained[i]>=50U)
        {
            state.noise[i]=mag;
            continue;
        }
        if (score>best) best=score;
        if (!recording)
        {
            float step=state.frames<20U ? .011f : .0025f;
            ref *= mag>ref ? 1+step : 1-step;
            float low=(i-FIRST<sizeof(quiet) ? quiet[i-FIRST] : 15.0f)*245.0f;
            state.noise[i]=ref<low ? low : ref;
        }
    }
    float instant=total/(LAST-FIRST);
    /* 只在待机时压低宽带突发噪声的票值，已起录时保留较弱的尾音。 */
    if (!recording && instant>state.ambient*1.12f && state.ambient>0.0f)
        best*=state.ambient*1.12f/instant;
    if (!state.frames) state.ambient=instant;
    else state.ambient+=(instant-state.ambient)*(state.frames<20U ? .15f:.035f);
    if (state.frames<20U) state.frames++;
    state.votes=(state.votes<<1) | (best>(recording ? 3.35f : 3.45f) && state.frames>2U);
    unsigned v=state.votes & (recording ? 0xffU : 0xfffffU);
    unsigned n=0;
    while (v) {n++; v&=v-1U;}
    /* 只有本帧命中且近期有其他命中才能延长录音。零星尖峰不续时。 */
    if (recording) return (state.votes&1U) && (n>=3U || (best>4.5f && n>=2U));
    return (state.votes&1U) && (n>=(state.ambient>1.2f ? 7U : 5U) || (best>8 && n>=3U));
}
