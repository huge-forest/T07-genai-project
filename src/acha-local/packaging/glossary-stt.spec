# Windows 설치 프로그램과 macOS 앱에 같은 Python 코드와 화면을 넣는다.
# NVIDIA DLL은 Windows 앱에서 별도로 받는다.
import os
import sys
from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs, collect_submodules

ROOT = os.path.abspath(os.path.join(SPECPATH, ".."))
MAC = sys.platform == "darwin"

datas = [
    (os.path.join(ROOT, "app", "web"), "app/web"),
    (os.path.join(ROOT, "glossary_stt", "examples"), "glossary_stt/examples"),
]
for name in ("가짜-부품주문-전화", "가짜-AI수업-강의"):
    src = os.path.join(ROOT, "samples", name)
    for f in ("audio.wav", "reference.txt"):
        datas.append((os.path.join(src, f), f"samples/{name}"))
datas += collect_data_files("faster_whisper")
datas += collect_data_files("ctranslate2")
if MAC:
    datas += [(os.path.join(ROOT, filename), ".") for filename in ("LICENSE", "THIRD-PARTY.md")]
binaries = collect_dynamic_libs("ctranslate2")
hiddenimports = collect_submodules("faster_whisper") + ["app.server"]

a = Analysis(
    [os.path.join(ROOT, "app", "main.py")],
    pathex=[ROOT],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    excludes=["nvidia", "tkinter", "matplotlib", "IPython", "edge_tts", "PyInstaller", "PIL", "pytest"],
    noarchive=False,
)
pyz = PYZ(a.pure)
options = {}
if MAC:
    options["target_arch"] = "arm64"
elif sys.platform == "win32":
    options["icon"] = os.path.join(ROOT, "packaging", "icon.ico")
    options["version"] = os.path.join(ROOT, "packaging", "version.txt")
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="AchaLocal", console=False, **options)
coll = COLLECT(exe, a.binaries, a.datas, name="AchaLocal")
if MAC:
    sys.path.insert(0, ROOT)
    from glossary_stt import __version__

    app = BUNDLE(
        coll,
        name="AchaLocal.app",
        icon=os.path.join(ROOT, "packaging", "icon.ico"),
        bundle_identifier="io.github.iiankeum.achalocal",
        version=__version__,
        info_plist={
            "CFBundleDisplayName": "아차(로컬)",
            "CFBundleVersion": __version__,
            "LSMinimumSystemVersion": "14.0",
            "LSUIElement": True,
        },
    )
