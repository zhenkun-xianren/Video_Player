"""通过本机 OpenOCD 发送测试命令，并只读回 STM32 的 PCM。"""

from dataclasses import dataclass
from enum import IntEnum
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import tempfile
import time
import zlib


RATE = 16_000
MAX_SAMPLES = 20 * RATE
MAILBOX = 0x24000000
VECTOR = 0xE000ED08
BOOT_BASE = 0x08000000
APP_BASE = 0x08080000
MAGIC = 0x3154434D
ABI = 1
SLOTS = (0xC0000000, 0xC00A0000)
STATUS_WORDS = 12
SEPARATOR = b"\x1a"
CONTROL_KHZ = 480
TRANSFER_KHZ = 1800


class LinkError(RuntimeError):
    pass


class FirmwareRequired(LinkError):
    pass


class StatusBusy(LinkError):
    pass


class RecordingChanged(RuntimeError):
    pass


class Command(IntEnum):
    START = 1
    STOP = 2
    PLAY = 3


class State(IntEnum):
    IDLE = 0
    RECORDING = 1
    PLAYING = 2
    UNAVAILABLE = 3


ERRORS = {
    1: "板端拒绝了调试命令。",
    2: "板子正在录音或回放。",
    3: "板载 SDRAM 初始化失败。",
    4: "板载麦克风采集失败。",
    5: "这次没有采到有效样本。",
    6: "板上还没有可以回放的录音。",
    7: "板载喇叭输出初始化或传输失败。",
    8: "板载喇叭回放超时。",
    9: "板载喇叭回放发生 DMA 欠载。",
    10: "STM32 测试应用初始化失败。",
}


@dataclass(frozen=True)
class Status:
    ack: int
    state: State
    error: int
    recording_id: int
    pcm_address: int
    samples: int
    crc32: int
    progress: int

    @property
    def recording(self):
        return self.recording_id, self.samples, self.crc32

    @property
    def error_text(self):
        return ERRORS.get(self.error, f"板端错误 {self.error}。") if self.error else ""


def find_openocd():
    override = os.environ.get("MIC_TEST_OPENOCD")
    if override:
        path = Path(override).expanduser()
        if path.is_file():
            return path.resolve()
        raise LinkError("MIC_TEST_OPENOCD 指定的 OpenOCD 程序不存在。")

    on_path = shutil.which("openocd")
    if on_path:
        return Path(on_path).resolve()
    installed = Path("D:/esp32/tools/openocd-esp32")
    for path in sorted(installed.glob("*/openocd-esp32/bin/openocd.exe"), reverse=True):
        if path.is_file():
            return path.resolve()
    raise LinkError("找不到 OpenOCD。可用 MIC_TEST_OPENOCD 指定 openocd.exe。")


class SwdLink:
    def __init__(self):
        self.process = None
        self.socket = None
        self.log = None
        self.buffer = bytearray()

    def connect(self):
        binary = find_openocd()
        scripts = binary.parent.parent / "share/openocd/scripts"
        with socket.socket() as reservation:
            reservation.bind(("127.0.0.1", 0))
            port = reservation.getsockname()[1]
        cmd = [str(binary)]
        if scripts.is_dir():
            cmd += ["-s", str(scripts)]
        cmd += [
            "-f", "interface/stlink.cfg",
            "-c", "if {[catch {transport select swd}]} {transport select dapdirect_swd}",
            "-f", "target/stm32h7x.cfg",
            "-c", f"adapter speed {CONTROL_KHZ}",
            "-c", "bindto 127.0.0.1",
            "-c", "gdb port disabled",
            "-c", "telnet port disabled",
            "-c", f"tcl port {port}",
            "-c", "init",
        ]
        self.log = tempfile.TemporaryFile()
        try:
            self.process = subprocess.Popen(
                cmd, stdin=subprocess.DEVNULL, stdout=self.log, stderr=subprocess.STDOUT,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
            deadline = time.monotonic() + 6.0
            while time.monotonic() < deadline and self.process.poll() is None:
                try:
                    self.socket = socket.create_connection(("127.0.0.1", port), timeout=0.25)
                    break
                except OSError:
                    time.sleep(0.08)
            if self.socket is None:
                raise LinkError("无法打开 ST-LINK。检查调试器连接并关闭占用它的软件。")
            self.socket.settimeout(4.0)
            self._attach_cpu()
        except (OSError, ValueError, LinkError) as exc:
            self.close()
            if isinstance(exc, LinkError):
                raise
            raise LinkError(f"连接 STM32 失败。{exc}") from exc

    def _attach_cpu(self):
        device = int(self.rpc("stm32h7x.ap2 read_memory 0xe00e1000 32 1"), 0)
        if device & 0xFFF != 0x450:
            raise LinkError(f"STM32H743 调试设备 ID 校验失败（0x{device:08X}）。")
        # 先由调试 AP 打开 H7 睡眠时的调试时钟，再检查 M7。
        cpuid = int(self.rpc(
            "set dbg [lindex [stm32h7x.ap2 read_memory 0xe00e1004 32 1] 0]\n"
            "stm32h7x.ap2 write_memory 0xe00e1004 32 [list [expr {$dbg | 0x0060003f}]]\n"
            "stm32h7x.cpu0 arp_examine\n"
            "read_memory 0xe000ed00 32 1"
        ), 0)
        if (cpuid >> 4) & 0xFFF != 0xC27:
            raise LinkError("SWD 已识别 STM32，但 Cortex-M7 暂时无法读取。")

    def rpc(self, body, timeout=4.0):
        if self.socket is None:
            raise LinkError("请先连接 ST-LINK。")
        command = (
            f'if {{[catch {{{body}}} result]}} '
            '{format "ERR %s" $result} else {format "OK %s" $result}'
        )
        try:
            self.socket.settimeout(timeout)
            self.socket.sendall(command.encode("utf-8") + SEPARATOR)
            while SEPARATOR[0] not in self.buffer:
                chunk = self.socket.recv(4096)
                if not chunk:
                    raise OSError("OpenOCD 已断开")
                self.buffer.extend(chunk)
            boundary = self.buffer.index(SEPARATOR[0])
            response = bytes(self.buffer[:boundary]).decode("utf-8", errors="replace")
            del self.buffer[:boundary + 1]
        except OSError as exc:
            self.socket.close()
            self.socket = None
            raise LinkError("STM32 调试连接超时或中断。请重新连接。") from exc
        if not response.startswith("OK "):
            detail = response.removeprefix("ERR ").strip()
            raise LinkError(f"SWD 操作失败{('。' + detail) if detail else '。'}")
        return response[3:].strip()

    def snapshot(self):
        for _ in range(6):
            result = self.rpc(
                f"set vector [lindex [read_memory {VECTOR:#x} 32 1] 0]\n"
                f"if {{$vector != {BOOT_BASE:#x} && $vector != {APP_BASE:#x}}} {{set vector}} else {{\n"
                f"  set data [read_memory {MAILBOX + 4:#x} 32 {STATUS_WORDS + 1}]\n"
                f"  concat $vector $data [read_memory {MAILBOX + 4:#x} 32 1]\n"
                "}"
            )
            values = [int(value, 0) for value in result.split()]
            if not values or values[0] not in (BOOT_BASE, APP_BASE):
                raise FirmwareRequired("STM32 已连接，请从板上启动器进入「上位机测试」。")
            if len(values) != STATUS_WORDS + 3:
                raise LinkError("板端状态长度无效。")
            vector, first, magic, abi, ack, state, error, rate, limit, uid, address, count, crc, progress, last = values
            if magic != MAGIC:
                raise FirmwareRequired("STM32 已连接，请从板上启动器进入「上位机测试」。")
            if first != last or first & 1:
                continue
            if (abi, rate, limit) != (ABI, RATE, MAX_SAMPLES):
                raise FirmwareRequired("STM32 已连接，当前应用与录音测试上位机的版本不匹配。")
            if (not 0 <= count <= MAX_SAMPLES or not 0 <= progress <= MAX_SAMPLES
                    or (count and (address not in SLOTS or not uid))
                    or (not count and (uid or address or crc))
                    or state not in State._value2member_map_):
                raise LinkError("板端录音状态校验失败。")
            return Status(ack, State(state), error, uid, address, count, crc, progress)
        raise StatusBusy("板端状态正在更新，请重试。")

    def command(self, action):
        before = self.snapshot()
        action = int(Command(action))
        nonce = secrets.randbelow(0xFFFFFF) + 1
        request = (nonce << 8) | action
        while request in (before.ack, before.recording_id):
            nonce = nonce % 0xFFFFFF + 1
            request = (nonce << 8) | action
        self.rpc(f"write_memory {MAILBOX:#x} 32 [list {request:#x}]")
        deadline = time.monotonic() + 5.0
        while time.monotonic() < deadline:
            try:
                status = self.snapshot()
            except StatusBusy:
                status = None
            if status is not None and status.ack == request:
                return status
            time.sleep(0.04)
        raise LinkError("板子未确认命令，请重新连接后查看当前状态。")

    def fetch(self, entry):
        current = self.snapshot()
        if not entry.samples or current.recording != entry.recording or current.pcm_address != entry.pcm_address:
            raise RecordingChanged("板上的录音已更新，请重新读取最近一段。")
        with tempfile.TemporaryDirectory(prefix="mic-test-read-") as temp:
            pcm_file = Path(temp) / "capture.pcm"
            path = pcm_file.as_posix()
            if any(c in path for c in "{}\r\n"):
                raise LinkError("Windows 临时目录的路径无法用于 OpenOCD 读回。")
            self.rpc(f"adapter speed {TRANSFER_KHZ}")
            try:
                self.rpc(f"dump_image {{{path}}} {entry.pcm_address:#x} {2 * entry.samples}", timeout=35.0)
            finally:
                if self.socket is not None:
                    self.rpc(f"adapter speed {CONTROL_KHZ}")
            pcm = pcm_file.read_bytes()
        current = self.snapshot()
        if current.recording != entry.recording or current.pcm_address != entry.pcm_address:
            raise RecordingChanged("传输期间板上的录音已更新。")
        if len(pcm) != 2 * entry.samples or zlib.crc32(pcm) != entry.crc32:
            raise RecordingChanged("录音长度或 CRC32 不一致，请重试读取。")
        return pcm

    def close(self):
        if self.socket is not None:
            self.socket.close()
            self.socket = None
        self.buffer.clear()
        if self.process is not None:
            if self.process.poll() is None:
                self.process.terminate()
                self.process.wait(timeout=5)
            self.process = None
        if self.log is not None:
            self.log.close()
            self.log = None
