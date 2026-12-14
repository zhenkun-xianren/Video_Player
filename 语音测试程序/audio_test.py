"""Windows 板载麦克风录音、波形、降噪转写和双端回放。"""

from array import array
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
import os
import sys
import time
import tkinter as tk
from tkinter import ttk
import wave
import winsound

from audio_denoise import denoise_pcm
from audio_files import find_saved, read_wav, save_wav, write_pcm_wav
from swd_link import Command, FirmwareRequired, LinkError, MAX_SAMPLES, RATE, RecordingChanged, State, StatusBusy, SwdLink
from voice_activity import TranscriptionSession


DIRECTORY = Path(__file__).resolve().parent / "录音"
STOP_TAIL_SECONDS = 0.40
BG = "#EAF0F4"
INK = "#18313E"
SUBTLE = "#4F6875"
WHITE = "#FFFFFF"
TEAL = "#086E64"
GRAPH = "#142F3A"
TRACE = "#74E6CD"
CLEAN_TRACE = "#9FBFFF"
GRID = "#30505A"
ALARM = "#A53E2F"


def pcm_samples(pcm):
    samples = array("h")
    samples.frombytes(pcm)
    if sys.byteorder != "little":
        samples.byteswap()
    return samples


class Waveform(tk.Canvas):
    def __init__(self, parent, trace, placeholder):
        super().__init__(parent, background=GRAPH, highlightthickness=0, height=190)
        self.trace = trace
        self.placeholder = placeholder
        self.samples = array("h")
        self.bounds = (-16, 16)
        self.resize_job = None
        self.bind("<Configure>", self._on_resize)

    def _on_resize(self, _event):
        if self.resize_job is not None:
            self.after_cancel(self.resize_job)
        self.resize_job = self.after(65, self.draw)

    def load(self, samples, bounds, placeholder):
        self.samples = samples
        self.bounds = bounds
        self.placeholder = placeholder
        if self.resize_job is not None:
            self.after_cancel(self.resize_job)
        self.resize_job = None
        self.draw()

    def draw(self):
        self.resize_job = None
        self.delete("all")
        w, h = self.winfo_width(), self.winfo_height()
        if w < 150 or h < 100:
            return
        if not self.samples:
            self.create_text(w / 2, h / 2, text=self.placeholder, width=w - 40,
                             fill="#A9C8CF", font=("Microsoft YaHei UI", 11))
            return

        left, top, right, bottom = 65, 20, w - 24, h - 33
        plot_width = right - left
        plot_height = bottom - top
        lo, hi = self.bounds
        span = hi - lo
        seconds = len(self.samples) / RATE
        font = ("Consolas", 9)
        for tick in range(5):
            y = top + plot_height * tick / 4
            self.create_line(left, y, right, y, fill=GRID)
            self.create_text(left - 7, y, text=f"{hi - span * tick / 4:.0f}", anchor="e", fill="#B9D0D6", font=font)
        for tick in range(6):
            x = left + plot_width * tick / 5
            self.create_line(x, top, x, bottom, fill=GRID)
            self.create_text(x, bottom + 15, text=f"{seconds * tick / 5:.2f}", fill="#B9D0D6", font=font)
        self.create_text(w - 8, h - 9, text="s", anchor="se", fill="#B9D0D6", font=font)
        if lo < 0 < hi:
            zero = top + plot_height * hi / span
            self.create_line(left, zero, right, zero, fill="#668D95", dash=(4, 4))

        # 每个显示列画出原样本的上下界。这个操作只影响绘图。
        count = len(self.samples)
        if count == 1:
            y = top + plot_height * (hi - self.samples[0]) / span
            self.create_oval(left - 2, y - 2, left + 2, y + 2, fill=self.trace, outline="")
        elif count < plot_width:
            points = []
            for i, sample in enumerate(self.samples):
                points.extend((left + (plot_width * i / (count - 1)), top + plot_height * (hi - sample) / span))
            self.create_line(points, fill=self.trace)
        else:
            for x in range(plot_width):
                values = self.samples[x * count // plot_width:(x + 1) * count // plot_width]
                upper = top + plot_height * (hi - max(values)) / span
                lower = top + plot_height * (hi - min(values)) / span
                self.create_line(left + x, upper, left + x, max(upper + 1, lower), fill=self.trace)


class AudioTestWindow:
    def __init__(self, root, directory=DIRECTORY):
        self.root = root
        self.directory = directory
        self.link = SwdLink()
        self.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="swd")
        self.audio_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="audio")
        self.transcript_worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="transcript")
        self.transcriber = TranscriptionSession()
        self.pending = None
        self.connected = False
        self.status = None
        self.next_poll = 0.0
        self.auto_attempted = None
        self.stop_at = None
        self.files = []
        self.selected = None
        self.selected_pcm = b""
        self.denoise_job = None
        self.denoised_audio = None
        self.denoise_error = ""
        self.transcript_job = None
        self.pc_waiting_denoise = False
        self.pc_preview_dir = None
        self.pc_play_until = 0.0
        self._build_window()
        self.transcript_worker.submit(self.transcriber.prepare)
        self._refresh_library()
        self.root.protocol("WM_DELETE_WINDOW", self.close)
        self.root.after(80, self._tick)

    def _build_window(self):
        root = self.root
        root.title("板载麦克风测试")
        root.geometry("1120x760")
        root.minsize(940, 650)
        root.configure(background=BG)
        root.option_add("*Font", ("Microsoft YaHei UI", 10))
        style = ttk.Style(root)
        style.theme_use("clam")
        style.configure("TButton", padding=(9, 7))
        style.configure("Capture.TButton", foreground=WHITE, background=TEAL)
        style.map("Capture.TButton", background=[("active", "#0B8176"), ("disabled", "#BACDD0")])
        style.configure("Playback.TRadiobutton", background=WHITE, foreground=INK)
        style.configure("Board.Horizontal.TProgressbar", troughcolor="#DFE9EC", background=TEAL,
                        lightcolor=TEAL, darkcolor=TEAL, bordercolor="#DFE9EC")

        top = tk.Frame(root, bg=BG, padx=22, pady=17)
        top.pack(fill="x")
        tk.Label(top, text="板载麦克风测试", bg=BG, fg=INK,
                 font=("Microsoft YaHei UI", 21, "bold")).pack(anchor="w", side="left")
        self.connection = tk.StringVar(value="未连接")
        self.connection_button = ttk.Button(top, text="连接板子", command=self._connect_or_disconnect)
        self.connection_button.pack(side="right")
        tk.Label(top, textvariable=self.connection, bg=BG, fg=SUBTLE, padx=12).pack(side="right")

        main = tk.Frame(root, bg=BG)
        main.pack(fill="both", expand=True, padx=20, pady=(0, 12))
        main.columnconfigure(0, minsize=260)
        main.columnconfigure(1, weight=1)
        main.rowconfigure(0, weight=1)

        library = tk.Frame(main, bg=WHITE, padx=13, pady=12)
        library.grid(row=0, column=0, sticky="nsew", padx=(0, 12))
        library.columnconfigure(0, weight=1)
        library.rowconfigure(1, weight=1)
        tk.Label(library, text="电脑上的 WAV", bg=WHITE, fg=INK,
                 font=("Microsoft YaHei UI", 13, "bold")).grid(row=0, column=0, sticky="w", pady=(0, 10))
        self.history = tk.Listbox(library, width=24, height=12, relief="flat", activestyle="none", exportselection=False,
                                  bg="#F1F6F7", fg=INK, selectbackground=TEAL, selectforeground=WHITE)
        self.history.grid(row=1, column=0, sticky="nsew")
        scroll = ttk.Scrollbar(library, command=self.history.yview)
        scroll.grid(row=1, column=1, sticky="ns")
        self.history.configure(yscrollcommand=scroll.set)
        self.history.bind("<<ListboxSelect>>", self._select_file)
        playback = tk.Frame(library, bg=WHITE)
        playback.grid(row=2, column=0, columnspan=2, sticky="ew", pady=(10, 4))
        self.pc_mode = tk.StringVar(value="original")
        for mode, label in (("original", "原声"), ("denoised", "降噪")):
            ttk.Radiobutton(playback, text=label, variable=self.pc_mode, value=mode,
                            command=self._switch_pc_mode, style="Playback.TRadiobutton").pack(
                                side="left", padx=(0, 14))
        self.pc_button = ttk.Button(library, text="电脑播放", command=self._toggle_pc)
        self.pc_button.grid(row=3, column=0, columnspan=2, sticky="ew", pady=(0, 5))
        ttk.Button(library, text="打开录音文件夹", command=self._open_wav_folder).grid(
            row=4, column=0, columnspan=2, sticky="ew")

        work = tk.Frame(main, bg=WHITE, padx=15, pady=12)
        work.grid(row=0, column=1, sticky="nsew")
        control = tk.Frame(work, bg=WHITE)
        control.pack(fill="x")
        self.start_button = ttk.Button(control, text="开始录音", style="Capture.TButton",
                                       command=lambda: self._send(Command.START))
        self.stop_button = ttk.Button(control, text="停止录音", command=self._request_stop)
        self.board_button = ttk.Button(control, text="板载喇叭回放", command=lambda: self._send(Command.PLAY))
        self.fetch_button = ttk.Button(control, text="重读板上录音", command=self._request_download)
        for button in (self.start_button, self.stop_button, self.board_button, self.fetch_button):
            button.pack(side="left", padx=(0, 7))

        self.board_line = tk.StringVar(value="板上最近录音 · 未连接")
        tk.Label(work, textvariable=self.board_line, bg=WHITE, fg=SUBTLE).pack(anchor="w", pady=(13, 4))
        self.progress = ttk.Progressbar(work, style="Board.Horizontal.TProgressbar", maximum=MAX_SAMPLES)
        self.progress.pack(fill="x")
        chart_font = ("Microsoft YaHei UI", 10, "bold")

        transcription = tk.Frame(work, bg=WHITE)
        transcription.pack(side="bottom", fill="x", pady=(12, 0))
        transcription.columnconfigure(0, weight=1)
        tk.Label(transcription, text="降噪转写", bg=WHITE, fg=INK, font=chart_font).grid(
            row=0, column=0, sticky="w", pady=(0, 6))
        self.transcript = tk.Text(transcription, width=1, height=3, wrap="word", relief="flat",
                                  padx=9, pady=5, background="#F1F6F7", foreground=INK)
        self.transcript.grid(row=1, column=0, sticky="ew")
        transcript_scroll = ttk.Scrollbar(transcription, command=self.transcript.yview)
        transcript_scroll.grid(row=1, column=1, sticky="ns")
        self.transcript.configure(yscrollcommand=transcript_scroll.set)
        self._show_transcript("选择录音后自动转写。")

        charts = tk.Frame(work, bg=WHITE)
        charts.pack(fill="both", expand=True, pady=(12, 0))
        charts.columnconfigure(0, weight=1)
        charts.rowconfigure(1, weight=1, uniform="waveform")
        charts.rowconfigure(3, weight=1, uniform="waveform")

        self.file_line = tk.StringVar(value="原始波形")
        tk.Label(charts, textvariable=self.file_line, bg=WHITE, fg=INK, anchor="w",
                 font=chart_font).grid(row=0, column=0, sticky="ew", pady=(0, 6))
        self.waveform = Waveform(charts, TRACE, "选择录音查看原始波形")
        self.waveform.grid(row=1, column=0, sticky="nsew")
        self.denoise_line = tk.StringVar(value="降噪波形")
        tk.Label(charts, textvariable=self.denoise_line, bg=WHITE, fg=INK, anchor="w",
                 font=chart_font).grid(row=2, column=0, sticky="ew", pady=(11, 6))
        self.denoised_waveform = Waveform(charts, CLEAN_TRACE, "选择录音查看降噪波形")
        self.denoised_waveform.grid(row=3, column=0, sticky="nsew")

        self.notice = tk.Label(root, text="连接板子录音，或选择已有 WAV 用电脑播放。", anchor="w", padx=20,
                               bg=BG, fg=SUBTLE)
        self.notice.pack(fill="x", pady=(0, 10))
        self._enable_controls()

    def _message(self, text, error=False):
        self.notice.configure(text=text, fg=ALARM if error else SUBTLE)

    def _show_transcript(self, text, color=SUBTLE):
        self.transcript.configure(state="normal", foreground=color)
        self.transcript.delete("1.0", "end")
        self.transcript.insert("1.0", text)
        self.transcript.configure(state="disabled")

    def _connect_or_disconnect(self):
        if self.connected:
            self._submit("disconnect", self.link.close, self._disconnected)
            return
        self._message("正在连接 ST-LINK…")
        self._submit("connect", self.link.connect, self._connected)

    def _connected(self, _result):
        self.connected = True
        self.auto_attempted = None
        self.next_poll = 0.0
        self._message("ST-LINK 已连接，正在检查板端测试固件。")

    def _disconnected(self, _result):
        self.connected = False
        self.status = None
        self.board_line.set("板上最近录音 · 未连接")
        self.progress.configure(value=0)
        self._message("已断开板子。电脑上的 WAV 仍可播放。")

    def _submit(self, kind, operation, callback):
        if self.pending is None or (self.pending[0] == "poll" and kind != "poll"):
            self.pending = (kind, self.worker.submit(operation), callback)
            self._enable_controls()

    def _send(self, action):
        labels = {Command.START: "正在启动板载麦克风…", Command.STOP: "正在停止并保存板上录音…",
                  Command.PLAY: "正在启动板载喇叭…"}
        self._message(labels[action])
        self._submit("command", lambda: self.link.command(action), self._handle_status)

    def _request_stop(self):
        if self.stop_at is None and self.status is not None and self.status.state == State.RECORDING:
            self.stop_at = time.monotonic() + STOP_TAIL_SECONDS
            self._message("正在收录句尾…")
            self._enable_controls()

    def _handle_status(self, status):
        previous = self.status
        self.status = status
        saved = f"{status.samples / RATE:.2f} 秒" if status.samples else "空"
        labels = {State.IDLE: "待机", State.RECORDING: "正在录音", State.PLAYING: "板载喇叭播放中",
                  State.UNAVAILABLE: "初始化失败"}
        progress = f" · {status.progress / RATE:.2f} 秒" if status.state in (State.RECORDING, State.PLAYING) else ""
        self.board_line.set(f"板上最近录音 · {saved}    {labels[status.state]}{progress}")
        self.progress.configure(maximum=status.samples if status.state == State.PLAYING else MAX_SAMPLES,
                                value=status.progress)
        if status.error and (previous is None or previous.error != status.error or previous.ack != status.ack):
            self._message(status.error_text, error=True)
        elif status.state == State.RECORDING and (previous is None or previous.state != status.state):
            self._message("板载麦克风正在采样。")
        elif status.state == State.PLAYING and (previous is None or previous.state != status.state):
            self._message("板载喇叭正在播放 STM32 保存的最近一段。")
        elif previous is not None and previous.state == State.PLAYING and status.state == State.IDLE and not status.error:
            self._message("板载喇叭回放完成。")
        elif previous is None and status.state == State.IDLE and not status.error:
            self._message("板子已就绪，可以开始录音。")

        if status.state == State.IDLE and status.samples and status.recording != self.auto_attempted:
            self.auto_attempted = status.recording
            self._download(status)

    def _request_download(self):
        if self.status and self.status.samples:
            self._download(self.status, force=True)

    def _download(self, status, force=False):
        def read_and_save():
            if not force:
                existing = find_saved(self.directory, status.recording)
                if existing is not None:
                    return existing
            pcm = self.link.fetch(status)
            return save_wav(self.directory, status.recording, pcm)

        self._message("板上录音已保存，正在读取并核对 WAV 副本…")
        self._submit("download", read_and_save, self._download_done)

    def _download_done(self, path):
        self._refresh_library(path)
        self._message(f"已保存 {path.name}")

    def _refresh_library(self, select=None):
        self.files = sorted(self.directory.glob("*.wav"), reverse=True)
        self.history.delete(0, "end")
        for path in self.files:
            prefix, _, remainder = path.stem.partition("板载录音_")
            label = remainder[:19].replace("_", " ") if not prefix and remainder else path.stem
            if not prefix and remainder:
                label = f"{label}  ·  {path.stem.split('_')[-2][-4:]}"
            self.history.insert("end", label)
        if self.files:
            index = self.files.index(select) if select in self.files else 0
            self.history.selection_set(index)
            self.history.see(index)
        self._select_file()

    def _select_file(self, _event=None):
        index = self.history.curselection()
        path = self.files[index[0]] if index and index[0] < len(self.files) else None
        previous = self.selected
        previous_pcm = self.selected_pcm
        self.selected = None
        self.selected_pcm = b""
        if path is not None:
            try:
                self.selected_pcm = read_wav(path)
            except (EOFError, OSError, ValueError, wave.Error) as exc:
                self._message(f"打开 WAV 失败。{exc}", error=True)
            else:
                self.selected = path
        if self.selected == previous and self.selected_pcm == previous_pcm:
            return

        if self.denoise_job is not None:
            self.denoise_job.cancel()
            self.denoise_job = None
        if self.transcript_job is not None:
            self.transcript_job.cancel()
            self.transcript_job = None
        if self.pc_waiting_denoise and self.selected is not None:
            self._message(f"已选择 {self.selected.name}")
        self.pc_waiting_denoise = False
        self.denoised_audio = None
        self.denoise_error = ""
        title = "原始波形"
        placeholder = "选择录音查看降噪波形"
        transcript_status = "选择录音后自动转写。"
        if self.selected is not None:
            title += f"   {len(self.selected_pcm) / (2 * RATE):.2f} 秒   16 kHz   16 位   单声道"
            placeholder = "正在生成降噪波形…"
            transcript_status = "正在等待降噪完成…"
            self.denoise_job = self.audio_worker.submit(denoise_pcm, self.selected_pcm)
        self.file_line.set(title)
        self.denoise_line.set("降噪波形")
        self._show_waveforms(b"", placeholder)
        self._show_transcript(transcript_status)
        self._enable_controls()

    def _show_waveforms(self, filtered_pcm, placeholder):
        raw = pcm_samples(self.selected_pcm)
        filtered = pcm_samples(filtered_pcm)
        lo = min(0, min(raw, default=0), min(filtered, default=0))
        hi = max(0, max(raw, default=0), max(filtered, default=0))
        margin = max(16, (hi - lo) // 12)
        limits = max(-32768, lo - margin), min(32767, hi + margin)
        self.waveform.load(raw, limits, "选择录音查看原始波形")
        self.denoised_waveform.load(filtered, limits, placeholder)

    def _can_start_pc(self):
        board_busy = self.status is not None and self.status.state in (State.RECORDING, State.PLAYING)
        command_pending = self.pending is not None and self.pending[0] != "poll"
        return self.selected is not None and not board_busy and not command_pending

    def _stop_pc(self):
        self.pc_waiting_denoise = False
        if self.pc_play_until:
            winsound.PlaySound(None, 0)
            self.pc_play_until = 0.0

    def _play_pc(self, path, label):
        winsound.PlaySound(str(path), winsound.SND_FILENAME | winsound.SND_ASYNC | winsound.SND_NODEFAULT)
        self.pc_play_until = time.monotonic() + len(self.selected_pcm) / (2 * RATE) + 0.20
        self._message(f"电脑正在播放{label} · {self.selected.name}")

    def _start_pc(self):
        if not self._can_start_pc():
            return
        if self.pc_mode.get() == "original":
            self._play_pc(self.selected, "原声")
            return
        if self.denoise_error:
            raise RuntimeError(self.denoise_error)
        if self.denoised_audio is None:
            self.pc_waiting_denoise = True
            self._message("等待降噪处理完成…")
            return

        if self.pc_preview_dir is None:
            self.pc_preview_dir = TemporaryDirectory(prefix="microphone-preview-", ignore_cleanup_errors=True)
        path = Path(self.pc_preview_dir.name) / "preview.wav"
        with path.open("wb") as stream:
            write_pcm_wav(stream, self.denoised_audio.pcm)
        self._play_pc(path, "降噪版")

    def _switch_pc_mode(self):
        if self.pc_play_until or self.pc_waiting_denoise:
            try:
                self._stop_pc()
                self._start_pc()
            except (OSError, RuntimeError, wave.Error) as exc:
                self._message(f"切换播放失败。{exc}", error=True)
        self._enable_controls()

    def _toggle_pc(self):
        try:
            if self.pc_play_until or self.pc_waiting_denoise:
                was_preparing = self.pc_waiting_denoise
                self._stop_pc()
                self._message("已取消降噪试听。" if was_preparing else "电脑播放已停止。")
            else:
                self._start_pc()
        except (OSError, RuntimeError, wave.Error) as exc:
            self._message(f"电脑扬声器播放失败。{exc}", error=True)
        self._enable_controls()

    def _update_denoise(self):
        future = self.denoise_job
        if future is not None:
            if not future.done():
                return
            self.denoise_job = None
            try:
                self.denoised_audio = future.result()
            except (RuntimeError, ValueError) as exc:
                self.denoise_error = str(exc)
                self._show_waveforms(b"", f"降噪波形生成失败。{exc}")
                self._show_transcript("降噪失败，无法转写这段录音。", ALARM)
            else:
                self.denoise_line.set(f"降噪波形 · {self.denoised_audio.voice_status}")
                self._show_waveforms(self.denoised_audio.pcm, "")
                self._show_transcript("正在识别降噪后的音频…")
                self.transcript_job = self.transcript_worker.submit(
                    self.transcriber.transcribe, self.denoised_audio.pcm, original_pcm=self.selected_pcm,
                    speech_intervals=self.denoised_audio.speech_intervals,
                )

        if not self.pc_waiting_denoise or (self.pending is not None and self.pending[0] != "poll"):
            return
        self.pc_waiting_denoise = False
        try:
            self._start_pc()
        except (OSError, RuntimeError, wave.Error) as exc:
            self._message(f"降噪试听失败。{exc}", error=True)

    def _update_transcript(self):
        future = self.transcript_job
        if future is None or not future.done():
            return
        self.transcript_job = None
        try:
            text = future.result()
        except (RuntimeError, ValueError) as exc:
            self._show_transcript(f"语音转写失败。{exc}", ALARM)
        else:
            if text:
                self._show_transcript(text, INK)
            else:
                self._show_transcript("未识别到文字。")

    def _open_wav_folder(self):
        try:
            self.directory.mkdir(parents=True, exist_ok=True)
            os.startfile(self.directory)
        except OSError as exc:
            self._message(f"无法打开录音文件夹。{exc}", error=True)

    def _enable_controls(self):
        status = self.status
        idle = status is not None and status.state == State.IDLE
        recording = status is not None and status.state == State.RECORDING
        available = status is not None and status.samples > 0
        command_pending = self.pending is not None and self.pending[0] != "poll"
        computer_busy = self.pc_play_until or self.pc_waiting_denoise
        self.connection_button.configure(text="断开" if self.connected else "连接板子")
        self.connection.set("ST-LINK 已连接" if self.connected else "未连接")
        self.connection_button.state(["disabled" if command_pending or self.stop_at is not None else "!disabled"])
        self.start_button.state(["!disabled" if idle and not command_pending and not computer_busy else "disabled"])
        self.stop_button.state(["!disabled" if recording and not command_pending and self.stop_at is None else "disabled"])
        self.board_button.state(["!disabled" if idle and available and not command_pending and not computer_busy else "disabled"])
        self.fetch_button.state(["!disabled" if idle and available and not command_pending else "disabled"])
        text = "电脑播放"
        if self.pc_waiting_denoise:
            text = "取消降噪试听"
        elif self.pc_play_until:
            text = "停止电脑播放"
        self.pc_button.configure(text=text)
        self.pc_button.state(["!disabled" if computer_busy or self._can_start_pc() else "disabled"])

    def _tick(self):
        if self.pc_play_until and time.monotonic() >= self.pc_play_until:
            self.pc_play_until = 0.0
            self._message("电脑播放完成。")
        if self.pending is not None:
            kind, future, callback = self.pending
            if future.done():
                self.pending = None
                try:
                    result = future.result()
                except FirmwareRequired as exc:
                    self.status = None
                    self.board_line.set("板上最近录音 · 等待测试固件")
                    self.progress.configure(value=0)
                    self._message(str(exc))
                except StatusBusy as exc:
                    if kind != "poll":
                        self._message(str(exc), error=True)
                except (LinkError, RecordingChanged, OSError, ValueError, wave.Error) as exc:
                    if isinstance(exc, LinkError) and self.link.socket is None:
                        self.connected = False
                        self.status = None
                        self.board_line.set("板上最近录音 · 连接已中断")
                        self.progress.configure(value=0)
                        self.worker.submit(self.link.close)
                    elif isinstance(exc, LinkError) and kind == "poll":
                        self.status = None
                        self.board_line.set("板上最近录音 · 正在等待状态")
                        self.progress.configure(value=0)
                    if kind == "download":
                        self._message(f"电脑副本保存失败。可以重读板上录音。{exc}", error=True)
                    else:
                        self._message(str(exc), error=True)
                else:
                    callback(result)
        self._update_denoise()
        self._update_transcript()
        if self.stop_at is not None:
            if not self.connected or (self.status is not None and self.status.state != State.RECORDING):
                self.stop_at = None
            elif (self.status is not None and time.monotonic() >= self.stop_at
                  and (self.pending is None or self.pending[0] == "poll")):
                self.stop_at = None
                self._send(Command.STOP)
        if self.connected and self.pending is None and time.monotonic() >= self.next_poll:
            self.next_poll = time.monotonic() + (0.19 if self.status is not None else 0.8)
            self._submit("poll", self.link.snapshot, self._handle_status)
        self._enable_controls()
        self.root.after(80, self._tick)

    def close(self):
        try:
            self._stop_pc()
        finally:
            self.audio_worker.shutdown(wait=False, cancel_futures=True)
            if self.transcript_job is not None:
                self.transcript_job.cancel()
            self.transcript_worker.submit(self.transcriber.close)
            self.transcript_worker.shutdown(wait=False)
            if self.pc_preview_dir is not None:
                self.pc_preview_dir.cleanup()
            if self.stop_at is not None and self.connected:
                self.worker.submit(self.link.command, Command.STOP)
            self.worker.submit(self.link.close)
            self.worker.shutdown(wait=False)
            self.root.destroy()


if __name__ == "__main__":
    app = tk.Tk()
    AudioTestWindow(app)
    app.mainloop()
