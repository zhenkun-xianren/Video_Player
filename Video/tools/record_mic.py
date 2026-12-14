"""Trigger the board's microphone test over SWD and save the speaker's PCM as WAV."""

import argparse
import struct
import time
import wave
from pathlib import Path

from elftools.elf.elffile import ELFFile
from pyocd.core.helpers import ConnectHelper


REQUEST = 0x4D494331
RATE = 16000
SAMPLES = 4 * RATE
REPORT_WORDS = 12
READY, DONE, FAILED = 1, 4, 5
STAGES = {2: "Playing start cue", 3: "Recording", 6: "Measuring background noise",
          7: "Reducing noise", 8: "Replaying on the board speaker"}


def read_symbols(elf):
    with elf.open("rb") as stream:
        table = ELFFile(stream).get_section_by_name(".symtab")
        addresses = []
        for name, size in (("g_mic_test_request", 4), ("g_mic_test", 4 * REPORT_WORDS),
                           ("g_mic_test_filtered", 2 * SAMPLES)):
            matches = table.get_symbol_by_name(name) if table is not None else None
            if not matches or matches[0]["st_size"] != size:
                raise RuntimeError(f"{elf} does not match the four-second firmware: {name}")
            addresses.append(matches[0]["st_value"])
        return addresses


def record(target, addresses):
    request, report_addr, samples = addresses
    report = target.read_memory_block32(report_addr, REPORT_WORDS)
    if report[0] not in (READY, DONE) or report[3] != RATE or target.read32(request) != 0:
        raise RuntimeError(f"Microphone test is not ready: {report}")
    target.write32(request, REQUEST)
    target.flush()

    previous = None
    started = False
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        report = target.read_memory_block32(report_addr, REPORT_WORDS)
        stage = report[0]
        if stage != previous and stage in STAGES:
            print(STAGES[stage], flush=True)
            started = True
        previous = stage
        if stage == FAILED or (started and stage == DONE):
            break
        time.sleep(0.05)
    else:
        raise RuntimeError(f"Microphone test timed out: {report}")

    if report[1] or report[2] or report[4] != SAMPLES or not (3990 <= report[6] <= 4010):
        raise RuntimeError(f"Did not capture four seconds of audio: {report}")
    print(f"Recorded {report[4]} samples in {report[6]} ms; noise reduction took {report[7]} ms.", flush=True)
    print(f"Speaker result {report[8]}, {report[9]} frames at {report[10]} Hz in {report[11]} ms.", flush=True)
    pcm = bytearray()
    for offset in range(0, 2 * SAMPLES, 4096):
        count = min(4096, 2 * SAMPLES - offset) // 4
        pcm.extend(struct.pack(f"<{count}I", *target.read_memory_block32(samples + offset, count)))
    return pcm, report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--elf", type=Path, default=Path(__file__).resolve().parents[1] /
                        "MDK-ARM" / "Video" / "Video.axf")
    parser.add_argument("--uid", help="Debug probe serial number")
    parser.add_argument("--play", action="store_true", help="Play the WAV on Windows after saving it")
    args = parser.parse_args()
    addresses = read_symbols(args.elf)

    with ConnectHelper.session_with_chosen_probe(unique_id=args.uid, target_override="stm32h743xx",
            frequency=400000, connect_mode="attach", no_config=True, blocking=False,
            resume_on_disconnect=True) as session:
        pcm, report = record(session.target, addresses)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(args.output), "wb") as wav:
        wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        wav.writeframes(pcm)
    print(f"Saved {args.output.resolve()}", flush=True)

    if args.play:
        import winsound
        print("Playing on the computer", flush=True)
        winsound.PlaySound(str(args.output.resolve()), winsound.SND_FILENAME | winsound.SND_NODEFAULT)
    expected_frames = (SAMPLES * 125 + 61) // 62
    if report[0] != DONE or report[8:11] != [0, expected_frames, 32258]:
        raise RuntimeError(f"Board playback did not finish as expected: {report}")


if __name__ == "__main__":
    main()
