"""Read and decode the board's SDMMC1 startup diagnostic over ST-LINK."""

import argparse
import json
import struct
import subprocess
import tempfile
from pathlib import Path

from elftools.elf.elffile import ELFFile


REPORT = struct.Struct("<41I")
MAGIC = 0x53445432
PASSED, FAILED = 5, 6
STAGES = {1: "initialize", 2: "1-bit read", 3: "switch to 4-bit", 4: "4-bit read"}
ERRORS = {0: "none", 2: "data CRC", 4: "command response timeout", 8: "data timeout"}


def report_address(elf_path):
    with elf_path.open("rb") as stream:
        table = ELFFile(stream).get_section_by_name(".symtab")
        symbols = table.get_symbol_by_name("g_sd_test") if table is not None else None
        if not symbols or symbols[0]["st_size"] != REPORT.size:
            raise ValueError(f"{elf_path} does not contain the expected SD diagnostic")
        return symbols[0]["st_value"]


def read_report(st_link, address):
    failures = []
    with tempfile.TemporaryDirectory(prefix="video-sd-") as tmp:
        for mode in ("HOTPLUG", "UR"):
            dump = Path(tmp) / f"{mode}.bin"
            cmd = [str(st_link), "-c", "SWD", mode, "FREQ=100",
                   "-Dump", hex(address), hex(REPORT.size), str(dump)]
            result = subprocess.run(cmd, capture_output=True, text=True, errors="replace",
                                    timeout=15, check=False)
            if result.returncode == 0 and dump.is_file() and dump.stat().st_size == REPORT.size:
                payload = dump.read_bytes()
                report = REPORT.unpack(payload)
                if report[0] == MAGIC and report[1] in (PASSED, FAILED):
                    return mode, payload, report
                failures.append(f"{mode}: incomplete or stale diagnostic report {report[:4]}")
            else:
                failures.append(result.stdout + result.stderr)
    raise RuntimeError("\n".join(failures))


def decode(report):
    (magic, stage, failed, error, sectors, card_type, *rest) = report
    if magic != MAGIC or stage not in (PASSED, FAILED):
        raise ValueError("Invalid diagnostic report")
    cid = b"".join(word.to_bytes(4, "big") for word in rest[:4])
    trials = []
    for offset in range(15, 15 + 5 * rest[14], 5):
        clock, status, trial_stage, count, lanes = rest[offset:offset + 5]
        trials.append({
            "clock_hz": clock,
            "failed_stage": STAGES.get(trial_stage),
            "error": f"{status:#010x}",
            "error_meaning": ERRORS.get(status),
            "matched_sectors": count,
            "suspect_lanes_in_partial_read": [f"DAT{bit}" for bit in range(4)
                                              if lanes & (1 << bit)] if lanes != 0xFFFFFFFF else None,
        })
    return {
        "passed": stage == PASSED and error == 0 and rest[7:9] == [24, 24],
        "failed_stage": STAGES.get(failed),
        "driver_error": f"{error:#010x}",
        "sectors": sectors,
        "capacity_bytes": sectors * 512,
        "card_type": {0: "SDSC", 1: "SDHC/SDXC"}.get(card_type) if sectors else None,
        "card_product": cid[3:8].decode("ascii", errors="replace") if sectors else None,
        "start_lbas": rest[4:7],
        "one_bit_sectors_read": rest[7],
        "four_bit_sectors_matched": rest[8],
        "group_fnv1a": [f"{value:08x}" for value in rest[9:12]],
        "data_mismatch": bool(rest[12]),
        "verified_four_bit_clock_hz": rest[13],
        "four_bit_trials": trials,
    }


def main():
    root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--elf", type=Path, default=root / "MDK-ARM/Video/Video.axf")
    parser.add_argument("--st-link", type=Path,
                        default=Path(r"D:\tool\ST-LINK Utility\ST-LINK_CLI.exe"))
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()

    mode, payload, report = read_report(args.st_link, report_address(args.elf))
    result = decode(report)
    result["swd_access"] = mode
    text = json.dumps(result, indent=2)
    if args.output:
        args.output.write_text(text + "\n", encoding="utf-8")
        args.output.with_suffix(".bin").write_bytes(payload)
    print(text)
    return 0 if result["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
