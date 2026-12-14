#include "dev_board_io_impl.h"

#include <stddef.h>

/** @copydoc DevAudio_Init */
bool DevAudio_Init(AudioDevice *self)
{
    return self != NULL && DevDevice_Init(&self->base) == 0;
}

/** @copydoc DevAudio_Play */
AudioResult DevAudio_Play(AudioDevice *self,
                          const int8_t *pcm,
                          uint32_t count,
                          const volatile uint32_t *repeat_request,
                          AudioPlayback *playback)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->play != NULL &&
        pcm != NULL && count != 0U)
        return self->ops->play(pcm, count, repeat_request, playback);
    return DEV_AUDIO_ARGUMENT;
}

/** @copydoc DevAudio_PlayPcm16 */
AudioResult DevAudio_PlayPcm16(AudioDevice *self,
                               const int16_t *pcm,
                               uint32_t count,
                               AudioPlayback *playback)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->play_pcm16 != NULL &&
        pcm != NULL && count != 0U)
        return self->ops->play_pcm16(pcm, count, playback);
    return DEV_AUDIO_ARGUMENT;
}

/** @copydoc DevAudio_StreamStart */
AudioResult DevAudio_StreamStart(AudioDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_start != NULL)
        return self->ops->stream_start();
    return DEV_AUDIO_ARGUMENT;
}

/** @copydoc DevAudio_StreamBegin */
void DevAudio_StreamBegin(AudioDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_begin != NULL)
        self->ops->stream_begin();
}

/** @copydoc DevAudio_StreamFree */
uint32_t DevAudio_StreamFree(AudioDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_free != NULL)
        return self->ops->stream_free();
    return 0U;
}

/** @copydoc DevAudio_StreamBuffered */
uint32_t DevAudio_StreamBuffered(AudioDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_buffered != NULL)
        return self->ops->stream_buffered();
    return 0U;
}

/** @copydoc DevAudio_StreamWrite */
void DevAudio_StreamWrite(AudioDevice *self, const int16_t *pcm, uint32_t frames)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_write != NULL &&
        pcm != NULL && frames != 0U)
        self->ops->stream_write(pcm, frames);
}

/** @copydoc DevAudio_StreamEnd */
void DevAudio_StreamEnd(AudioDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_end != NULL)
        self->ops->stream_end();
}

/** @copydoc DevAudio_StreamFrames */
uint32_t DevAudio_StreamFrames(AudioDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_frames != NULL)
        return self->ops->stream_frames();
    return 0U;
}

/** @copydoc DevAudio_StreamUnderruns */
uint32_t DevAudio_StreamUnderruns(AudioDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_underruns != NULL)
        return self->ops->stream_underruns();
    return 0U;
}

/** @copydoc DevAudio_StreamError */
uint32_t DevAudio_StreamError(AudioDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_error != NULL)
        return self->ops->stream_error();
    return UINT32_MAX;
}

/** @copydoc DevAudio_StreamStop */
void DevAudio_StreamStop(AudioDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->stream_stop != NULL)
        self->ops->stream_stop();
}

/** @copydoc DevMic_Init */
MicResult DevMic_Init(MicDevice *self)
{
    return self != NULL ? (MicResult)DevDevice_Init(&self->base) : DEV_MIC_CLOCK;
}

/** @copydoc DevMic_Capture */
MicResult DevMic_Capture(MicDevice *self, uint16_t *samples, uint32_t count)
{
    if (self != NULL && DevDevice_IsReady(&self->base) &&
        samples != NULL && count != 0U)
        return self->ops->capture(samples, count);
    return DEV_MIC_SAMPLE_TIMEOUT;
}

/** @copydoc DevNor_Init */
bool DevNor_Init(NorDevice *self)
{
    return self != NULL && DevDevice_Init(&self->base) == 0;
}

/** @copydoc DevNor_Identify */
bool DevNor_Identify(NorDevice *self, NorInfo *info)
{
    if (self != NULL && DevDevice_IsReady(&self->base) &&
        info != NULL)
        return self->ops->identify(info);
    return false;
}

/** @copydoc DevNor_IsSectorWritable */
bool DevNor_IsSectorWritable(NorDevice *self, uint32_t byte_offset)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        return self->ops->is_sector_writable(byte_offset);
    return false;
}

/** @copydoc DevNor_ReadWord */
uint16_t DevNor_ReadWord(NorDevice *self, uint32_t byte_offset)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        return self->ops->read_word(byte_offset);
    return UINT16_MAX;
}

/** @copydoc DevNor_ProgramPage */
NorResult DevNor_ProgramPage(NorDevice *self,
                             uint32_t byte_offset,
                             const uint16_t *words,
                             uint32_t *status)
{
    if (self != NULL && DevDevice_IsReady(&self->base) &&
        words != NULL)
        return self->ops->program_page(byte_offset, words, status);
    return DEV_NOR_ARGUMENT;
}

/** @copydoc DevNor_EraseSector */
NorResult DevNor_EraseSector(NorDevice *self, uint32_t byte_offset, uint32_t *status)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        return self->ops->erase_sector(byte_offset, status);
    return DEV_NOR_ARGUMENT;
}

/** @copydoc DevJpeg_Init */
bool DevJpeg_Init(JpegDevice *self)
{
    return self != NULL && DevDevice_Init(&self->base) == 0;
}

/** @copydoc DevJpeg_Start */
bool DevJpeg_Start(JpegDevice *self, uint8_t *input, uint32_t padded_bytes)
{
    if (self != NULL && DevDevice_IsReady(&self->base) &&
        input != NULL && padded_bytes != 0U)
        return self->ops->start(input, padded_bytes);
    return false;
}

/** @copydoc DevJpeg_Poll */
int DevJpeg_Poll(JpegDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        return self->ops->poll();
    return -1;
}

/** @copydoc DevJpeg_Pixels */
const void * DevJpeg_Pixels(JpegDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        return self->ops->pixels();
    return NULL;
}

/** @copydoc DevJpeg_AvailableRows */
uint16_t DevJpeg_AvailableRows(JpegDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        return self->ops->available_rows();
    return 0U;
}

/** @copydoc DevJpeg_Error */
uint32_t DevJpeg_Error(JpegDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        return self->ops->error();
    return UINT32_MAX;
}

/** @copydoc DevJpeg_Abort */
void DevJpeg_Abort(JpegDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        self->ops->abort();
}

/** @copydoc DevRgb_Init */
bool DevRgb_Init(RgbDevice *self, RgbMode mode)
{
    if (self == NULL)
        return false;
    self->mode = mode;
    return self != NULL && DevDevice_Init(&self->base) == 0;
}

/** @copydoc DevRgb_Set */
bool DevRgb_Set(RgbDevice *self, bool red, uint16_t green, bool blue)
{
    if (self != NULL && DevDevice_IsReady(&self->base) &&
        green <= RGB_FULL_SCALE)
        return self->ops->set(red, green, blue);
    return false;
}

/** @copydoc DevRuntime_Init */
bool DevRuntime_Init(RuntimeDevice *self)
{
    return self != NULL && DevDevice_Init(&self->base) == 0;
}

/** @copydoc DevRuntime_TickMs */
uint32_t DevRuntime_TickMs(RuntimeDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        return self->ops->tick_ms();
    return 0U;
}

/** @copydoc DevRuntime_Idle */
void DevRuntime_Idle(RuntimeDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        self->ops->idle();
}

/** @copydoc DevRuntime_CyclesPerUs */
uint32_t DevRuntime_CyclesPerUs(RuntimeDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        return self->ops->cycles_per_us();
    return 0U;
}

/** @copydoc DevRuntime_CleanData */
void DevRuntime_CleanData(RuntimeDevice *self, void *address, uint32_t bytes)
{
    if (self != NULL && DevDevice_IsReady(&self->base) &&
        address != NULL && bytes != 0U)
        self->ops->clean_data(address, bytes);
}

/** @copydoc DevRuntime_SetCache */
void DevRuntime_SetCache(RuntimeDevice *self, bool instruction, bool data)
{
    if (self != NULL && DevDevice_IsReady(&self->base))
        self->ops->set_cache(instruction, data);
}

/** @copydoc DevRuntime_ReturnToMenu */
void DevRuntime_ReturnToMenu(RuntimeDevice *self)
{
    if (self != NULL && DevDevice_IsReady(&self->base) && self->ops->return_to_menu != NULL)
        self->ops->return_to_menu();
}
