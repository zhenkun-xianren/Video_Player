
#include "boot_store.h"

#include <assert.h>
#include <stdio.h>
#include <string.h>

static uint8_t s_nor[BOOT_NOR_END - BOOT_NOR_OFFSET];
static uint8_t s_package[BOOT_PACKAGE_HEADER + 9U * DEV_NOR_SECTOR_BYTES - BOOT_PACKAGE_HEADER - 17U];
static uint32_t s_writes;
static uint32_t s_erases;
static uint32_t s_fail_at;
static uint32_t s_file_bytes;
static const uintptr_t s_handle_value = 1U;

bool DevNor_Init(NorDevice *self)
{
    return (uintptr_t)self == s_handle_value;
}

bool DevNor_Identify(NorDevice *self, NorInfo *info)
{
    memset(info, 0, sizeof(*info));
    return DevNor_Init(self);
}

bool DevNor_IsSectorWritable(NorDevice *self, uint32_t offset)
{
    return DevNor_Init(self) && offset >= BOOT_NOR_OFFSET && offset < BOOT_NOR_END &&
           offset % DEV_NOR_SECTOR_BYTES == 0U;
}

uint16_t DevNor_ReadWord(NorDevice *self, uint32_t offset)
{
    assert(DevNor_Init(self) && offset >= BOOT_NOR_OFFSET && offset + 2U <= BOOT_NOR_END);
    uint16_t data;
    memcpy(&data, s_nor + offset - BOOT_NOR_OFFSET, sizeof(data));
    return data;
}

NorResult DevNor_ProgramPage(NorDevice *self, uint32_t offset, const uint16_t *words, uint32_t *status)
{
    assert(DevNor_Init(self) && offset >= BOOT_NOR_OFFSET && offset + BOOT_PACKAGE_HEADER <= BOOT_NOR_END);
    ++s_writes;
    const uint8_t *src = (const uint8_t *)words;
    uint8_t *dst = s_nor + offset - BOOT_NOR_OFFSET;
    for (uint32_t i = 0U; i < BOOT_PACKAGE_HEADER; ++i)
    {
        if (s_writes == s_fail_at && i == 30U)
            return DEV_NOR_TIMEOUT;
        assert(dst[i] == UINT8_MAX);
        dst[i] = src[i];
    }
    *status = 0U;
    return DEV_NOR_OK;
}

NorResult DevNor_EraseSector(NorDevice *self, uint32_t offset, uint32_t *status)
{
    assert(DevNor_IsSectorWritable(self, offset));
    memset(s_nor + offset - BOOT_NOR_OFFSET, 0xff, DEV_NOR_SECTOR_BYTES);
    ++s_erases;
    *status = 0U;
    return DEV_NOR_OK;
}

static void Put32(uint8_t *p, uint32_t word)
{
    for (uint32_t i = 0U; i < 4U; ++i)
        p[i] = (uint8_t)(word >> (8U * i));
}

static void Package(uint32_t id, uint32_t version, uint32_t length)
{
    assert(length + BOOT_PACKAGE_HEADER <= sizeof(s_package));
    s_file_bytes = BOOT_PACKAGE_HEADER + length;
    memset(s_package, 0xff, BOOT_PACKAGE_HEADER);
    uint8_t *image = s_package + BOOT_PACKAGE_HEADER;
    memset(image, (int)(id + version), length);
    Put32(image, 0x20010000U);
    Put32(image + 4, BOOT_APP_BASE + 9U);

    const uint32_t fields[] = {0x31504156U, 1U, BOOT_BOARD_ID, id, version, BOOT_APP_BASE, length,
                               BootImage_Crc32(0U, image, length)};
    for (size_t i = 0U; i < sizeof(fields) / sizeof(fields[0]); ++i)
        Put32(s_package + i * 4U, fields[i]);
    memset(s_package + 32, 0, BOOT_APP_NAME_BYTES);
    memcpy(s_package + 32, "Test App", 8);
    Put32(s_package + 96, BootImage_Crc32(0U, s_package, 96U));
}

static bool ReadFile(void *context, uint32_t offset, void *buffer, uint32_t size)
{
    (void)context;
    if (offset > s_file_bytes || size > s_file_bytes - offset)
        return false;
    memcpy(buffer, s_package + offset, size);
    return true;
}

int main(void)
{
    assert(BootImage_Crc32(0U, "123456789", 9U) == 0xcbf43926U);
    BootImage decoded;
    Package(1U, 1U, 513U);
    static const char video_legacy[] = "\xe7\x91\x99\xe5\x97\x9b\xee\x95\xb6\xe9\x8e\xbe\xee\x85\x9f\xe6\x96\x81";
    memcpy(s_package + 32U, video_legacy, sizeof(video_legacy));
    Put32(s_package + 96U, BootImage_Crc32(0U, s_package, 96U));
    assert(BootImage_Decode(s_package, &decoded) && strcmp(decoded.name, "视频播放") == 0);
    Package(2U, 1U, 513U);
    static const char lvgl_legacy[] = "LVGL \xe5\xa9\x95\xe6\x97\x82\xe3\x81\x9a";
    memcpy(s_package + 32U, lvgl_legacy, sizeof(lvgl_legacy));
    Put32(s_package + 96U, BootImage_Crc32(0U, s_package, 96U));
    assert(BootImage_Decode(s_package, &decoded) && strcmp(decoded.name, "LVGL 演示") == 0);
    Package(2U, 1U, 513U);
    assert(BootImage_Decode(s_package, &decoded) && strcmp(decoded.name, "Test App") == 0);

    BootSource source = {ReadFile, NULL, 0U};
    BootStore library;
    NorDevice *handle = (NorDevice *)s_handle_value;
    memset(s_nor, 0xff, sizeof(s_nor));
    s_nor[sizeof(s_nor) - 1U] = 0;
    Package(1U, 1U, 513U);
    assert(BootStore_Init(&library, handle) == BOOT_OK);
    assert(BootStore_Import(&library, &source, s_file_bytes, NULL, NULL) == BOOT_NOR_UNAVAILABLE);
    assert(s_writes == 0U && s_erases == 0U);

    s_nor[sizeof(s_nor) - 1U] = 0xffU;
    s_fail_at = 4U; /* Marker, two payload pages, then a torn record header. */
    assert(BootStore_Import(&library, &source, s_file_bytes, NULL, NULL) == BOOT_IO);
    assert(BootStore_Init(&library, handle) == BOOT_OK && library.count == 0U);
    s_fail_at = 0U;
    assert(BootStore_Import(&library, &source, s_file_bytes, NULL, NULL) == BOOT_OK);
    assert(BootStore_Find(&library, 1U)->image.length == 513U);
    uint32_t writes = s_writes;
    assert(BootStore_Import(&library, &source, s_file_bytes, NULL, NULL) == BOOT_OK);
    assert(s_writes == writes);

    Package(2U, 1U, sizeof(s_package) - BOOT_PACKAGE_HEADER);
    assert(BootStore_Import(&library, &source, s_file_bytes, NULL, NULL) == BOOT_OK);
    Package(3U, 1U, 513U);
    assert(BootStore_Import(&library, &source, s_file_bytes, NULL, NULL) == BOOT_SPACE);
    Package(1U, 2U, 701U);
    s_package[BOOT_PACKAGE_HEADER + 100U] ^= 1U;
    assert(BootStore_Import(&library, &source, s_file_bytes, NULL, NULL) == BOOT_CHECKSUM);
    assert(BootStore_Find(&library, 1U)->image.version == 1U);
    s_package[BOOT_PACKAGE_HEADER + 100U] ^= 1U;
    assert(BootStore_Import(&library, &source, s_file_bytes, NULL, NULL) == BOOT_OK);
    assert(BootStore_Init(&library, handle) == BOOT_OK);
    assert(BootStore_Find(&library, 1U)->image.version == 2U);
    const BootRecord *other = BootStore_Find(&library, 2U);
    assert(other != NULL);
    BootSource saved = BootStore_Source(&library, other);
    assert(BootImage_Verify(&saved, &other->image, BOOT_VERIFY, NULL, NULL) == BOOT_OK);
    printf("NOR smoke passed: reserved data, torn header, retry, capacity, CRC, update and restart.\n");
    return 0;
}
