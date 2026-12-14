"""从本地工程准备本次发布的源码，在发布仓库中检查、提交和推送。"""
from pathlib import Path
import subprocess
import shutil

location = Path(__file__).resolve().parent
workspace = location.parent if location.name == 'Video_Player' else location
board = Path("D:/desktop/internship_program/Video/Video")
repo = workspace / "Video_Player"
original = workspace / "outputs/七宫聊天屏_20261210/七宫实时动作桌面版"
weather_tests = workspace / "outputs/程序5_北京时间与泰安天气_20261214/验证/test_weather.py"
remote = "https://github.com/zhenkun-xianren/Video_Player.git"


def git(*args):
    return subprocess.check_output(["git", "-C", str(repo), *args], encoding="utf8").strip()


if Path(git("rev-parse", "--show-toplevel")).resolve() != repo.resolve() or git("remote", "get-url", "origin") != remote:
    raise SystemExit("发布目录或远程仓库不符，停止同步。")
if git("status", "--porcelain", "-uno"):
    raise SystemExit("发布目录有未提交修改，请先检查，保留现有修改。")

files = {}
def add(file, name):
    if not file.is_file() or file.is_symlink() or file.resolve() != file.absolute():
        raise ValueError(f"请核查源文件 {file}")
    dst = repo / name
    if not dst.resolve().is_relative_to(repo.resolve()) or dst.is_symlink():
        raise ValueError(f"请核查发布路径 {name}")
    files[Path(name).as_posix()] = file


for file in ("AGENT.md", "同步版本源码.py", "启动程序5语音对话.cmd", "启动七宫陪伴.cmd"):
    add(workspace / file, file)
for file in (".mxproject", "Video.ioc", "引脚表.txt"):
    add(board / file, "Video/" + file)

ext = {".c", ".h", ".s", ".cpp", ".hpp", ".inc", ".cs", ".py", ".ps1", ".sh",
       ".mk", ".md", ".sct", ".uvprojx", ".scvd", ".template", ".fnt"}
names = {"Kconfig", "Kconfig.projbuild", "sdkconfig.defaults", "CMakeLists.txt", "COPYING", "LICENSE", "README"}
for folder in ("APP", "Device", "Inc", "Src", "Drivers", "Middleware", "MDK-ARM", "tools"):
    if not (board / folder).is_dir():
        raise SystemExit(f"缺少目录 {folder}")
    for file in (board / folder).rglob("*"):
        rel = file.relative_to(board)
        if folder == "MDK-ARM" and len(rel.parts) > 2 and rel.parts[1] != "RTE":
            continue
        if {"build", "__pycache__", ".git", ".venv", "backup", "private"}.intersection(rel.parts):
            continue
        if file.name in {"voice_pair.h", "secrets.h", "credentials.h", "sdkconfig.h"}:
            continue
        license_text = file.name.lower().endswith(("license.txt", "licence.txt"))
        if file.is_file() and (file.suffix.lower() in ext or file.name in names or license_text):
            add(file, Path("Video") / rel)

for base, subdirs in [(workspace/"语音测试程序", ("", "firmware", "firmware/tests")),
                      (workspace/"七宫陪伴桌面版", ("", "tests", "motion")),
                      (original, ("",))]:
    for sub in subdirs:
        for file in (base / sub).iterdir():
            if file.is_file() and file.suffix.lower() in {".py", ".js", ".mjs", ".cjs", ".html", ".css", ".cmd", ".c", ".sct"}:
                add(file, Path(base.name) / sub / file.name)

add(weather_tests, "tests/test_weather.py")
for name in ("Video/tools/voice/voice_chat5_weather.py", "Video/APP/src/app_chat.c",
             "Video/MDK-ARM/Voice_BootApp.uvprojx", "Video/tools/voice/esp32s3/main/voice_bridge.c"):
    if name not in files:
        raise SystemExit(f"缺少关键源码 {name}")
tracked = set(filter(None,git("ls-files","-z").split("\0")))
for name, src in files.items():
    dst = repo/name
    if dst.exists() and name not in tracked and src.read_bytes() != dst.read_bytes():
        raise SystemExit(f"未跟踪文件可能被覆盖，请检查 {name}")
for name, src in files.items():
    dest = repo / name
    dest.parent.mkdir(parents=True,exist_ok=True)
    if not dest.exists() or src.read_bytes() != dest.read_bytes():
        shutil.copyfile(src,dest)
print(f"同步了 {len(files)} 个源码和配置文件。发布目录为 {repo}")
for name in sorted(tracked - files.keys() - {"README.md", ".gitignore"}):
    print("本次未选中已跟踪文件，请核实是否应删除或加入同步清单", name)
