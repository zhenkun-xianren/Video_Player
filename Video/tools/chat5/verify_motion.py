"""校验程序 5 资源的尺寸、时序、调色板、行边界和 CRC。只读，不产生新图片。"""
import argparse
import hashlib
import json
from pathlib import Path
import struct
import zlib

W, H, SCREEN, LEFT = 320, 480, 800, 240
CLIP_KEYS = ("greet", "listen", "think", "speak", "nod", "shy", "laugh",
             "speakPoint", "speakBoth", "speakChest")
ENTRY_IDS = (1, 2, 3, 5, 6, 7)
LINKS = ((5, 7), (7, 3))


def check(condition, label):
    if not condition:
        raise ValueError(label)


def crc(data):
    return zlib.crc32(data) & 0xffffffff


def descriptors(art):
    raw = (art / "clips.js").read_text(encoding="utf-8-sig").strip()
    meta = json.loads(raw.split("=", 1)[1].strip().rstrip(";"))
    check(meta["crop"] == [LEFT, 0, W, H] and meta["neutral"] == "speak", "crop")
    for i, name in enumerate(CLIP_KEYS, 1):
        item = meta["actions"].get(name) or meta["speech"][name]["clip"]
        yield name, 0, 0, i, 3 if i in (4, 8, 9, 10) else int(i in (2, 3)), item
    for dest in ENTRY_IDS:
        name = CLIP_KEYS[dest - 1]
        yield "in_" + name, 1, 0, dest, 0, meta["entries"][name]
    for f, t in LINKS:
        a, b = CLIP_KEYS[f - 1], CLIP_KEYS[t - 1]
        link, = [k for k in meta["shortcuts"] if k["from"] == a and k["to"] == b]
        yield a + "_" + b, 2, f, t, 0, link["clip"]


def verify(directory, art, pixels=False):
    index = (directory / "INDEX.BIN").read_bytes()
    payload = (directory / "MOTION.PAK").read_bytes()
    check(len(index) == 8704 and len(index) + len(payload) <= 24 * 1024**2, "SDRAM capacity")
    check(len(payload) % 512 == 0, "sector boundary")
    header = struct.unpack_from("<4sHH4I8H4I2HI", index)
    check(header[:5] == (b"QGP1", 1, 64, len(index), len(payload)), "header")
    check(header[7:] == (800, 480, 240, 0, 320, 480, 18, 411, 64, 1088, 1664, 384000, 4, 256, 1),
          "layout")
    check(crc(index[:16] + bytes(4) + index[20:]) == header[5], "index CRC")
    check(crc(payload) == header[6], "data CRC")
    check(not any(index[1664 + 411 * 16:]), "index padding")
    check(all(16 <= j < 48 for j in payload[:SCREEN * H]), "background palette")
    descriptors_list = list(descriptors(art))
    check(len(descriptors_list) == 18, "clip count")
    if pixels:
        import numpy as np
        from PIL import Image
        palette = np.frombuffer(index, dtype=np.uint8, count=1024, offset=64).reshape(256, 4)[:, 2::-1].astype(np.int32)
        bg = np.frombuffer(payload, dtype=np.uint8, count=SCREEN * H).reshape(H, SCREEN)[:, LEFT:LEFT+W]
        matte = palette[bg]
    last, number, total_ms, visible, error = SCREEN * H, 0, 0, 0, 0
    for cid, (key, kind, source, dest, flags, item) in enumerate(descriptors_list, 1):
        row = struct.unpack_from("<16sHHIBBBBI", index, 1088 + 32 * (cid-1))
        check(row == (key.encode().ljust(16, b"\0"), number, len(item["delays"]),
                      sum(item["delays"]), cid, kind, source, dest, flags), "clip " + key)
        if pixels:
            with Image.open(art / Path(item["file"]).name) as image:
                check(image.mode == "RGBA", key + " RGBA")
                atlas = np.asarray(image)
        for seq, delay in enumerate(item["delays"]):
            pos, size, tag, ms, owner, order = struct.unpack_from("<IIIHBB", index, 1664+16*number)
            check((ms, owner, order) == (delay, cid, seq), "frame timing")
            check(pos == ((last+31) & ~31) and not any(payload[last:pos]), "frame alignment")
            check(H*4 < size <= H*(W+4) and pos+size <= len(payload), "bounds")
            frame = memoryview(payload)[pos:pos+size]
            check(crc(frame) == tag, "frame CRC %d" % number)
            lines = list(struct.iter_unpack("<HH",frame[:H*4]))
            check(len(lines) == H and all(left+length <= W and (length or not left)
                                          for left, length in lines), "scan line")
            check(H*4 + sum(length for left, length in lines) == size, "pixel data length")
            if pixels:
                yy, xx = divmod(seq, item["columns"])
                original = atlas[yy*H:(yy+1)*H,xx*W:(xx+1)*W,:]
                mask = original[:,:,3] != 0
                lefts = mask.argmax(axis=1)
                widths = np.where(mask.any(axis=1), W-lefts-mask[:,::-1].argmax(axis=1), 0)
                check(np.array_equal(lines, np.stack((lefts,widths),axis=1)), "source row mismatch")
                positions = np.arange(W)
                keep = (positions >= lefts[:,None]) & (positions < (lefts+widths)[:,None])
                packed = np.frombuffer(frame,dtype=np.uint8,offset=H*4)
                occupied = mask[keep]
                check(np.array_equal(packed[~occupied], bg[keep][~occupied]), "transparent hole")
                check(int(packed[occupied].min()) >= 48, "art color out of range")
                alpha = original[mask,3].astype(np.int32)[:,None]
                expected = (original[mask,:3]*alpha + matte[mask]*(255-alpha)+127)//255
                delta = expected - palette[packed[occupied]]
                error += int((delta**2).sum())
                visible += int(occupied.sum())
            number += 1
            total_ms += delay
            last = pos+size
    check(number == 411 and 0 <= len(payload)-last < 512 and not any(payload[last:]), "EOF")
    report = {"clips":18, "frames":number, "rows":number*H, "delays_total_ms":total_ms,
              "total_bytes":len(index)+len(payload), "index_crc32":"%08X"%header[5],
              "pak_crc32":"%08X"%header[6], "index_sha256": hashlib.sha256(index).hexdigest(),
              "pak_sha256":hashlib.sha256(payload).hexdigest()}
    if pixels:
        report["visible_pixels"] = visible
        report["channel_rms"] = round((error/(visible*3))**.5,4)
        check(visible > 0 and report["channel_rms"] < 5, "palette or channel order")
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("assets", type=Path)
    parser.add_argument("--pixels", action="store_true")
    args = parser.parse_args()
    print(json.dumps(verify(args.folder, args.assets, args.pixels), indent=2))

