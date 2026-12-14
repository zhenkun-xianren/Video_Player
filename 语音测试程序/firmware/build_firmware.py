"""从现有 STM32 工程构建独立录音测试应用和启动器程序包。"""

import argparse
from pathlib import Path
import re
import runpy
import shutil
import struct
import subprocess
import tempfile
from xml.etree import ElementTree as ET
import zlib


SOURCE = Path(__file__).resolve().parent
TARGET = "MicTest_BootApp"
BASE = 0x08080000
RECEIPT = 0x081FFFE0
RECEIPT_MAGIC = 0x314C4E49
BOARD_ID = 0x74310001
VOICE_ID = 0x564F4943
PROJECT = Path("D:/desktop/internship_program/Video/Video")
KEIL = Path("D:/Keil/V5.4")

BOARD_SOURCES = {
    "startup_stm32h743xx.s", "system_stm32h7xx.c", "memorymap.c",
    "stm32h7xx_hal_msp.c", "boot_irq.c", "dev_device.c", "dev_board_io.c",
    "port_board_io.c", "bsp_boot.c", "bsp_gpio.c", "bsp_audio.c", "bsp_mic.c",
    "bsp_mic_stream.c", "bsp_sdram.c",
}
HAL_SOURCES = {
    "stm32h7xx_hal.c", "stm32h7xx_hal_cortex.c", "stm32h7xx_hal_dma.c",
    "stm32h7xx_hal_dma_ex.c", "stm32h7xx_hal_gpio.c", "stm32h7xx_hal_pwr.c",
    "stm32h7xx_hal_pwr_ex.c", "stm32h7xx_hal_rcc.c",
    "stm32h7xx_hal_rcc_ex.c",
}


def make_project(stage, project, boot_package):
    mdk = project / "MDK-ARM"
    xml = ET.parse(mdk / "Voice_BootApp.uvprojx")
    target = xml.find("./Targets/Target")
    target.find("TargetName").text = TARGET
    option = target.find("TargetOption")
    common = option.find("TargetCommonOption")
    common.find("OutputDirectory").text = ".\\obj\\"
    common.find("ListingPath").text = ".\\obj\\"
    common.find("OutputName").text = TARGET
    arm = option.find("TargetArmAds")
    arm.find("LDads/ScatterFile").text = f".\\{TARGET}.sct"
    controls = arm.find("Cads/VariousControls")
    defines = controls.find("Define")
    defines.text = defines.text.replace("VIDEO_VOICE_APPLICATION", "VIDEO_MIC_TEST_APPLICATION")
    if "VIDEO_MIC_TEST_APPLICATION" not in defines.text.split(","):
        raise ValueError("语音工程缺少测试目标需要的构建定义")
    includes = controls.find("IncludePath")
    paths = [(mdk / part).resolve().as_posix() for part in includes.text.split(";") if part]
    includes.text = ";".join([stage.as_posix(), *paths])

    kept = set()
    groups = target.find("Groups")
    for group in list(groups):
        files = group.find("Files")
        if files is None:
            continue
        for entry in list(files):
            name = entry.findtext("FileName")
            if name not in BOARD_SOURCES and name not in HAL_SOURCES:
                files.remove(entry)
                continue
            path = entry.find("FilePath")
            path.text = (mdk / path.text).resolve(strict=True).as_posix()
            kept.add(name)
        if len(files) == 0:
            groups.remove(group)
    missing = (BOARD_SOURCES | HAL_SOURCES) - kept
    if missing:
        raise ValueError(f"原工程缺少编译单元 {sorted(missing)}")

    for file in [*SOURCE.glob("*.c"), *SOURCE.glob("*.h"), SOURCE / f"{TARGET}.sct"]:
        shutil.copy2(file, stage)

    add_file = boot_package["add_file"]
    add_file(target, "Application/User", "./mic_test_main.c")
    add_file(target, "Application/User", (project / "Src/mic_test_board.c").as_posix())
    add_file(target, "APP", (project / "APP/src/mic_test_app.c").as_posix())
    add_file(target, "Device", (project / "Device/src/mic_stream.c").as_posix())
    add_file(target, "Device", (project / "Device/src/boot_image.c").as_posix())
    for info in xml.findall(".//targetInfo"):
        if info.get("name") == "Voice_BootApp":
            info.set("name", TARGET)

    path = stage / f"{TARGET}.uvprojx"
    (stage / "obj").mkdir()
    xml.write(path, encoding="utf-8", xml_declaration=True)
    return path


def hex_record(address, kind, data):
    record = struct.pack(">BHB", len(data), address, kind) + data
    return ":" + (record + bytes([-sum(record) & 0xFF])).hex().upper()


def installed_hex(source, payload, version):
    fields = struct.pack("<6I", RECEIPT_MAGIC, BOARD_ID, VOICE_ID, version, len(payload), zlib.crc32(payload))
    receipt = fields + struct.pack("<2I", zlib.crc32(fields), 0xFFFFFFFF ^ RECEIPT_MAGIC)
    records = source.read_text(encoding="ascii").splitlines()
    if records[-1] != ":00000001FF":
        raise ValueError("固件 HEX 缺少结束记录")
    records[-1:-1] = [
        hex_record(0, 4, struct.pack(">H", RECEIPT >> 16)),
        hex_record(RECEIPT & 0xFFFF, 0, receipt[:16]),
        hex_record((RECEIPT & 0xFFFF) + 16, 0, receipt[16:]),
    ]
    return "\n".join(records) + "\n"


def build(args):
    project = args.project.resolve(strict=True)
    boot_package = runpy.run_path(str(project / "tools/boot_package.py"))
    verify = runpy.run_path(str(project / "tools/tests/verify_boot_binaries.py"))
    with tempfile.TemporaryDirectory(prefix="mic-test-build-") as temp:
        stage = Path(temp)
        project_file = make_project(stage, project, boot_package)
        log = stage / "build.log"
        startup = subprocess.STARTUPINFO()
        startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
        startup.wShowWindow = 0
        subprocess.run(
            [str(args.keil / "UV4/UV4.exe"), "-r", str(project_file), "-t", TARGET, "-o", str(log)],
            cwd=stage, startupinfo=startup, timeout=180, check=False,
        )
        report = log.read_text(encoding="utf-8", errors="replace")
        summary = re.findall(r"(\d+) Error\(s\), (\d+) Warning\(s\)", report)
        if not summary or summary[-1][0] != "0":
            raise RuntimeError(report.strip())

        objects = stage / "obj"
        binary = objects / f"{TARGET}.bin"
        subprocess.run(
            [str(args.keil / "ARM/ARMCLANG/Bin/fromelf.exe"), "--bin", "--output", str(binary),
             str(objects / f"{TARGET}.axf")],
            check=True,
        )
        verify["check"](objects, TARGET, BASE, RECEIPT)
        link_map = (objects / f"{TARGET}.map").read_text(encoding="utf-8", errors="replace")
        if not re.search(r"g_mic_test_mailbox\s+0x24000000\b", link_map):
            raise ValueError("SWD 邮箱未链接到约定的 AXI SRAM 地址")

        output = args.output.resolve()
        output.mkdir(parents=True, exist_ok=True)
        boot_package["write_package"](binary, output / "BOOT/VOICE.VAP", VOICE_ID, args.version, "MIC TEST")
        hex_path = output / f"{TARGET}.hex"
        hex_path.write_text(installed_hex(objects / f"{TARGET}.hex", binary.read_bytes(), args.version), encoding="ascii")
        image = verify["read_hex"](hex_path)
        if min(image) != BASE or max(image) != RECEIPT + 31:
            raise ValueError("带安装收据的 HEX 写入范围超出 STM32 应用区")
        (output / "build.log").write_text(report, encoding="utf-8")
        errors, warnings = summary[-1]
        print(f"Arm Compiler: {errors} errors, {warnings} warnings")
        print(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", type=Path, default=PROJECT)
    parser.add_argument("--keil", type=Path, default=KEIL)
    parser.add_argument("--output", type=Path, default=SOURCE / "image")
    parser.add_argument("--version", type=int, default=7)
    build(parser.parse_args())
