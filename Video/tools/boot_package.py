
"""生成 STM32H743 触屏启动器的 Keil 目标及 SD 程序包。"""
import argparse
from pathlib import Path
import struct
from xml.etree import ElementTree as ET
import zlib

ROOT = Path(__file__).resolve().parent.parent
MDK = ROOT / "MDK-ARM"
BOARD_ID = 0x74310001
APP_BASE = 0x08080000
APP_LIMIT = 0x0017FFE0
PACKAGE_HEADER = 512
VOICE_APP_ID = 0x564F4943

TARGETS = (
    ("Bootloader", "Video", "Bootloader.sct"),
    ("Video_BootApp", "Video", "Video_BootApp.sct"),
    ("LVGL_BootApp", "Video_LvglBench", "LVGL_BootApp.sct"),
    ("Voice_BootApp", "Video", "Voice_BootApp.sct"),
)


def set_text(node, path, value):
    field = node.find(path)
    if field is None:
        raise ValueError(f"Keil field missing: {path}")
    field.text = value


def add_file(target, group_name, path, kind="1"):
    groups = target.find("Groups")
    group = next((g for g in groups if g.findtext("GroupName") == group_name), None)
    if group is None:
        group = ET.SubElement(groups, "Group")
        ET.SubElement(group, "GroupName").text = group_name
        ET.SubElement(group, "Files")
    entry = ET.SubElement(group.find("Files"), "File")
    ET.SubElement(entry, "FileName").text = Path(path).name
    ET.SubElement(entry, "FileType").text = kind
    ET.SubElement(entry, "FilePath").text = path


def configure_loader(target, voice):
    include_groups = {"BSP", "Device", "Port"}
    files = {
        "bsp_boot.c", "bsp_gpio.c", "bsp_lcd.c", "bsp_nor.c", "bsp_touch.c", "bsp_sd_slot.c", "bsp_sd_card.c",
        "bsp_video.c", "bsp_audio.c",
        "dev_device.c", "dev_board_io.c", "dev_player_file.c", "dev_sd_card.c", "dev_touch.c",
        "port_board_io.c", "port_player_file.c", "port_sd_card.c", "port_touch.c",
    }
    if voice:
        files = {"bsp_boot.c", "bsp_gpio.c", "bsp_lcd.c", "bsp_touch.c", "bsp_video.c", "bsp_audio.c",
                 "dev_device.c", "dev_touch.c", "dev_board_io.c", "port_touch.c", "port_board_io.c"}
        files.update({"bsp_sd_slot.c", "bsp_sd_card.c", "dev_player_file.c", "dev_sd_card.c",
                      "port_player_file.c", "port_sd_card.c"})
    groups = target.find("Groups")
    for group in list(groups):
        name = group.findtext("GroupName")
        entries = group.find("Files")
        if name == "APP":
            groups.remove(group)
            continue
        if entries is None:
            continue
        for entry in list(entries):
            filename = entry.findtext("FileName")
            path = entry.findtext("FilePath")
            if ((name in include_groups and filename not in files)
                or (name == "Application/User" and filename in {"firmware_main.c", "stm32h7xx_it.c"})
                or (name.startswith("Middleware/LVGL") and "/demos/" in path)):
                entries.remove(entry)
    add_file(target, "Application/User", "../Src/boot_main.c")
    add_file(target, "Application/User", "../Src/boot_irq.c")
    add_file(target, "APP", "../APP/src/boot_palette.c")
    add_file(target, "APP", "../APP/src/boot_font_20.c")
    add_file(target, "APP", "../APP/src/boot_font_32.c")
    if voice:
        add_file(target, "APP", "../APP/src/app_voice.c")
        add_file(target, "APP", "../APP/src/app_chat.c")
        add_file(target, "Device", "../Device/src/chat_vad.c")
        add_file(target, "Port", "../Src/port_chat_media.c")
        add_file(target, "APP", "../APP/src/voice_font_20.c")
        add_file(target, "Device", "../Device/src/dev_voice.c")
        add_file(target, "Device", "../Device/src/voice_wire.c")
        add_file(target, "Port", "../Src/port_voice_board.c")
        add_file(target, "BSP", "../Src/bsp_mic.c")
        add_file(target, "BSP", "../Src/bsp_mic_stream.c")
        add_file(target, "BSP", "../Src/bsp_sdram.c")
        add_file(target, "BSP", "../Src/bsp_voice_bus.c")
    else:
        add_file(target, "Application/MDK-ARM", "boot_handoff.s", "2")
        add_file(target, "Application/User", "../Src/mic_test_board.c")
        add_file(target, "APP", "../APP/src/boot_menu.c")
        add_file(target, "APP", "../APP/src/mic_test_app.c")
        add_file(target, "Device", "../Device/src/boot_image.c")
        add_file(target, "Device", "../Device/src/mic_stream.c")
        add_file(target, "Port", "../Src/port_boot_store.c")
        add_file(target, "BSP", "../Src/bsp_app_flash.c")
        add_file(target, "BSP", "../Src/bsp_mic.c")
        add_file(target, "BSP", "../Src/bsp_mic_stream.c")
        add_file(target, "BSP", "../Src/bsp_sdram.c")


def generate_targets(selected=None):
    for name, base, scatter in TARGETS:
        if selected and name != selected:
            continue
        project = ET.parse(MDK / f"{base}.uvprojx")
        target = project.find("./Targets/Target")
        target.find("TargetName").text = name
        option = target.find("TargetOption")
        common = option.find("TargetCommonOption")
        common.find("OutputDirectory").text = f"{name}\\"
        common.find("OutputName").text = name
        common.find("ListingPath").text = f"{name}\\"
        arm = option.find("TargetArmAds")
        set_text(arm, "LDads/ScatterFile", f".\\{scatter}")
        definitions = arm.find("Cads/VariousControls/Define")
        if name in ("Bootloader", "Voice_BootApp"):
            definitions.text += ",VIDEO_BOOTLOADER,DATA_IN_D2_SRAM"
            voice = name == "Voice_BootApp"
            configure_loader(target, voice)
            if voice:
                definitions.text += ",VIDEO_BOOT_APPLICATION,VIDEO_VOICE_APPLICATION"
                content = (MDK / "Bootloader.sct").read_text(encoding="utf-8")
                content = content.replace("0x08000000 0x00080000", "0x08080000 0x0017FFE0")
                content = content.replace("  ER_ITCM 0x00000000 0x00010000 {\n    bsp_app_flash.o (.boot_itcm)\n  }\n", "")
                content = content.replace(
                    "  RW_MAILBOX 0x24000000 0x00000100 {\n"
                    "    mic_test_board.o (.bss.mic_test_swd)\n  }\n"
                    "  RW_AXI 0x24000100 0x0007FF00 {\n",
                    "  RW_AXI 0x24000000 0x00080000 {\n",
                )
                content = content.replace("    bsp_audio.o (.bss.voice_audio)", "    bsp_audio.o (.bss.voice_audio)\n    *(.bss.chat)")
                (MDK / scatter).write_text(content, encoding="utf-8")
            else:
                definitions.text += ",VIDEO_MIC_TEST_APPLICATION"
        else:
            definitions.text += ",VIDEO_BOOT_APPLICATION"
            original = "Video_LvglBench.sct" if base == "Video_LvglBench" else "Video_Lvgl.sct"
            content = (MDK / original).read_text(encoding="utf-8")
            content = content.replace("0x08000000 0x00200000", "0x08080000 0x0017FFE0")
            menu_state = "    *(.bss.radial_menu)\n"
            if name == "LVGL_BootApp":
                menu_state += "    bsp_lcd.o (.bss.ltdc_status)\n"
            content = content.replace(
                "    startup_stm32h743xx.o (STACK, HEAP)",
                menu_state + "    startup_stm32h743xx.o (STACK, HEAP)",
            )
            (MDK / scatter).write_text(content, encoding="utf-8")
            add_file(target, "APP", "../APP/src/boot_return.c")
            add_file(target, "APP", "../APP/src/app_return_menu.c")

        for info in project.findall(".//targetInfo"):
            if info.get("name") == base:
                info.set("name", name)
        ET.indent(project)
        project.write(MDK / f"{name}.uvprojx", encoding="utf-8", xml_declaration=True)


def write_package(binary, output, app_id, version, name):
    payload = binary.read_bytes()
    if not 8 <= len(payload) <= APP_LIMIT:
        raise ValueError(f"App length {len(payload)} exceeds its Flash slot")
    stack, entry = struct.unpack_from("<II", payload)
    ram_ranges = ((0x20000000, 0x20020000), (0x24000000, 0x24080000),
                  (0x30000000, 0x30048000), (0x38000000, 0x38010000))
    if (stack % 8 or not any(lo < stack <= hi for lo, hi in ram_ranges) or not entry & 1
        or not APP_BASE <= entry & ~1 < APP_BASE + len(payload)):
        raise ValueError(f"Unexpected vector table: MSP={stack:#010x}, Reset={entry:#010x}")
    if not 0 < app_id < 2**32 or not 0 < version < 2**32:
        raise ValueError("Program ID and version must be positive 32-bit integers")
    title = name.encode("utf-8")
    if not 0 < len(title) < 64 or b"\0" in title:
        raise ValueError("Program name must have 1–63 UTF-8 bytes")

    crc = zlib.crc32(payload)
    header = struct.pack("<4s7I64s", b"VAP1", 1, BOARD_ID, app_id, version, APP_BASE, len(payload), crc, title)
    header += struct.pack("<I", zlib.crc32(header))
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes(header.ljust(PACKAGE_HEADER, b"\xff") + payload)
    print(f"{output.name}  {len(payload):,} bytes  CRC32 {crc:08X}  Reset {entry:#010x}")


def package_stock(directory, version):
    sd_boot = directory / "SD" / "BOOT"
    write_package(directory / "Video_BootApp.bin", sd_boot / "VIDEO.VAP", 1, version, "视频播放")
    write_package(directory / "LVGL_BootApp.bin", sd_boot / "LVGL.VAP", 2, version, "LVGL 演示")
    write_package(directory / "Voice_BootApp.bin", sd_boot / "VOICE.VAP", VOICE_APP_ID, version, "语音转文字")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    projects = commands.add_parser("projects", help="Generate Keil Bootloader and application projects")
    projects.add_argument("--target", choices=[name for name, _, _ in TARGETS])
    stock = commands.add_parser("stock", help="Package the launcher applications")
    stock.add_argument("directory", type=Path)
    stock.add_argument("--version", type=int, required=True)
    pack = commands.add_parser("pack", help="Package a binary linked at 0x08080000")
    pack.add_argument("binary", type=Path)
    pack.add_argument("output", type=Path)
    pack.add_argument("--id", type=int, required=True)
    pack.add_argument("--version", type=int, required=True)
    pack.add_argument("--name", required=True)
    args = parser.parse_args()
    if args.command == "projects":
        generate_targets(args.target)
    elif args.command == "stock":
        package_stock(args.directory, args.version)
    else:
        write_package(args.binary, args.output, args.id, args.version, args.name)


if __name__ == "__main__":
    main()
