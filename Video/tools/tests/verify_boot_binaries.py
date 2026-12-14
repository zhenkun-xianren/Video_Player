
"""核对 Keil 产物的 Flash 分区、向量和 SD 包一致性。"""
import argparse
from pathlib import Path
import struct
import zlib


def read_hex(path):
    image = {}
    upper = 0
    complete = False
    for line in path.read_text(encoding="ascii").splitlines():
        if not line or not line.startswith(":") or complete:
            raise ValueError(f"Malformed or trailing Intel HEX line in {path.name}")
        record = bytes.fromhex(line[1:])
        count, high, low, kind = record[:4]
        if len(record) != count + 5 or sum(record) & 0xff:
            raise ValueError(f"Invalid Intel HEX checksum in {path.name}")
        address = (high << 8) | low
        contents = record[4:-1]
        if kind == 0:
            for i, byte in enumerate(contents):
                if upper + address + i in image:
                    raise ValueError("Duplicate Flash address")
                image[upper + address + i] = byte
        elif kind == 1:
            complete = True
        elif kind == 4:
            upper = int.from_bytes(contents, "big") << 16
        elif kind != 5:
            raise ValueError(f"Unexpected Intel HEX record type {kind}")
    if not complete or not image:
        raise ValueError("Incomplete HEX image")
    return image


def check(directory, name, base, limit, package=None, expected_name=None):
    binary = (directory / (name + ".bin")).read_bytes()
    image = read_hex(directory / (name + ".hex"))
    if not base == min(image) or max(image) >= limit or len(binary) > limit - base:
        raise ValueError(f"{name} exceeds its Flash region")
    for address, byte in image.items():
        if binary[address - base] != byte:
            raise ValueError(f"{name} BIN and HEX disagree at {address:#010x}")
    stack, reset = struct.unpack_from("<II", binary)
    if not 0x20000000 < stack <= 0x20020000 or stack % 8 or not reset & 1 or not base <= reset & ~1 < base + len(binary):
        raise ValueError(f"{name} invalid initial vectors: {stack:#x} {reset:#x}")

    if package is not None:
        data = (directory / "SD" / "BOOT" / package).read_bytes()
        magic, fmt, board, _, _, address, size, crc = struct.unpack_from("<4s7I", data)
        if (magic, fmt, board, address, size, crc) != (
            b"VAP1", 1, 0x74310001, base, len(binary), zlib.crc32(binary)
        ) or zlib.crc32(data[:96]) != struct.unpack_from("<I", data, 96)[0] or data[512:] != binary:
            raise ValueError(f"{package} does not contain the validated application")
        title = data[32:96].split(b"\0", 1)[0].decode("utf-8")
        if title != expected_name:
            raise ValueError(f"{package}: UTF-8 title {title!r} != {expected_name!r}")
    print(f"{name:14s} {base:#010x}–{max(image):#010x}   {len(binary):,} B   MSP={stack:#010x}  Reset={reset:#010x}")
    return (len(binary) + 512 + 131071) // 131072


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--loader-only", action="store_true")
    args = parser.parse_args()
    check(args.directory, "Bootloader", 0x08000000, 0x08080000)
    if not args.loader_only:
        count = 1 + check(args.directory, "Video_BootApp", 0x08080000, 0x081fffe0, "VIDEO.VAP", "视频播放")
        count += check(args.directory, "LVGL_BootApp", 0x08080000, 0x081fffe0, "LVGL.VAP", "LVGL 演示")
        if count > 11:
            raise ValueError("Both starter applications do not fit the NOR library")
        print(f"NOR reserved sectors occupied: {count}/11")
        check(args.directory, "Voice_BootApp", 0x08080000, 0x081fffe0, "VOICE.VAP", "语音转文字")


if __name__ == "__main__":
    main()
