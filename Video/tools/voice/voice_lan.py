"""Paired IPv4 discovery for the board. UDP carries only signed nonces, never speech."""
from __future__ import annotations

import ctypes
import hmac
import ipaddress
import os
from pathlib import Path
import socket
import struct
import threading
import time

ROW = struct.Struct("<4sI4sIIHH")
KEY = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "VideoVoice" / "lan.key"


def windows_interfaces():
    """Read unicast IPv4 addresses and masks without sending packets or invoking PowerShell."""
    if os.name != "nt":
        return []
    get_table = ctypes.windll.iphlpapi.GetIpAddrTable
    size = ctypes.c_ulong(0)
    for _ in range(3):
        data = ctypes.create_string_buffer(size.value) if size.value else None
        status = get_table(data, ctypes.byref(size), 0)
        if status == 122:
            continue
        if status != 0 or data is None:
            raise OSError(status, "GetIpAddrTable")
        rows = []
        count = struct.unpack_from("<I", data)[0]
        for n in range(count):
            raw, index, mask, _, _, _, flags = ROW.unpack_from(data, 4 + ROW.size*n)
            addr = ipaddress.IPv4Address(raw)
            if flags & 0x48 or addr.is_unspecified or addr.is_link_local or addr.is_loopback:
                continue
            rows.append((index, str(addr), socket.inet_ntoa(mask)))
        return rows
    raise OSError("WLAN address list changed")


def answer(query, source, addr, network, key):
    if len(query) != 56 or query[:4] != b"VQ01":
        return None
    peer = ipaddress.IPv4Address(source)
    if peer not in network or query[20:24] != peer.packed:
        return None
    if not hmac.compare_digest(query[24:], hmac.digest(key, query[:24], "sha256")):
        return None
    body = b"VA01" + query[4:20] + socket.inet_aton(addr)
    return body + hmac.digest(key, body, "sha256")


class VoiceLan:
    """Keep the TCP service on the same WLAN adapter across DHCP changes."""
    def __init__(self, address, port, server_factory):
        self.address, self.port = address, port
        self.make = server_factory
        self.stop_event = threading.Event()
        self.server = None
        self.udp = None
        self.worker = None
        self.network = None
        self.index = None
        self.key = KEY.read_bytes() if KEY.exists() else None
        if self.key is not None and len(self.key) != 32:
            raise ValueError("语音板配对文件无效")

    def bind(self, address, mask):
        if self.server:
            self.server.shutdown()
            self.server.server_close()
            self.server = None
        if address is None:
            print("WLAN 暂时断开，等待原网卡重新获得地址", flush=True)
            return
        self.server = self.make((address, self.port))
        self.address = address
        self.network = ipaddress.IPv4Network((address, mask), strict=False)
        threading.Thread(target=self.server.serve_forever, args=(.15,), daemon=True).start()
        print(f"程序 3 和 5 局域网语音服务就绪 {address}:{self.port}", flush=True)

    def __enter__(self):
        matched = next((row for row in windows_interfaces() if row[1] == self.address), None)
        self.index, _, mask = matched or (None, self.address, "255.255.255.0")
        try:
            if self.key:
                self.udp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
                if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
                    self.udp.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
                self.udp.bind(("", self.port))
                self.udp.settimeout(.4)
            self.bind(self.address, mask)
            self.worker = threading.Thread(target=self.run, daemon=True)
            self.worker.start()
        except Exception:
            self.close()
            raise
        return self

    def update(self, rows):
        match = next((r for r in rows if r[0] == self.index), None)
        if not match:
            if self.server:
                self.bind(None, None)
        elif not self.server or match[1] != self.address:
            self.bind(match[1], match[2])
        else:
            self.network = ipaddress.IPv4Network(match[1:], strict=False)

    def run(self):
        check = 0
        last = None
        while not self.stop_event.is_set():
            try:
                if self.index and time.monotonic() >= check:
                    check = time.monotonic() + 2
                    self.update(windows_interfaces())
                if not self.udp:
                    self.stop_event.wait(.6)
                    continue
                query, source = self.udp.recvfrom(64)
                if self.server:
                    payload = answer(query, source[0], self.address, self.network, self.key)
                    if payload:
                        self.udp.sendto(payload, source)
                        pair = (source[0], self.address)
                        if pair != last:
                            print(f"已匹配板子 {pair[0]} 与语音电脑 {pair[1]}", flush=True)
                            last = pair
            except (TimeoutError, ConnectionResetError):
                continue
            except (OSError, ValueError) as exc:
                print(f"WLAN 地址检查稍后重试 {exc}", flush=True)
                self.stop_event.wait(.7)

    def close(self):
        self.stop_event.set()
        if self.worker and self.worker.is_alive():
            self.worker.join(2)
        if self.udp:
            self.udp.close()
        if self.server:
            self.server.shutdown()
            self.server.server_close()

    def __exit__(self, *_):
        self.close()

