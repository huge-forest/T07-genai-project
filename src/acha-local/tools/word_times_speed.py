"""낱말 시각(word_timestamps)을 받을 때와 안 받을 때 걸린 시간을 견준다(명령줄 · #86).

    .venv\\Scripts\\python tools\\word_times_speed.py samples\\가짜-부품주문-전화 glossary_stt\\examples\\자동차부품-기본.csv --device cpu

같은 녹음을 「안 받음 → 받음」 두 번 되풀이해 걸린 시간을 찍고, 받았을 때는 낱말이 받아쓴 글의
글자 자리를 얼마나 덮었는지도 찍는다. 다른 일을 같이 돌리면 숫자가 흔들리니 혼자 돌린다.
"""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from glossary_stt import engine as eng, pipeline  # noqa: E402
from glossary_stt.glossary import Glossary  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", help="audio.* 가 든 녹음 폴더")
    ap.add_argument("glossary")
    ap.add_argument("--model", default="large-v3-turbo")
    ap.add_argument("--device", default="auto")
    args = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    folder = Path(args.folder)
    audio_path = next(p for p in folder.iterdir() if p.stem == "audio")
    e = eng.load_engine(args.model, args.device)
    audio = eng.load_audio(str(audio_path))
    g = Glossary.load(Path(args.glossary))
    print(f"엔진: {e.label} · 녹음 {len(audio) / 16000:.1f}초 · {folder.name}")
    pipeline.run(e, audio[:16000 * 10], g, words=False)  # 데우기
    for words in (False, True, False, True):
        t = time.time()
        res = pipeline.run(e, audio, g, words=words)
        line = f"낱말 시각 {'받음' if words else '안 받음'}: {time.time() - t:.1f}초"
        if words:
            segs = res["segments"]
            n_w = sum(len(s.get("words", [])) for s in segs)
            chars = sum(len(s["raw"].replace(" ", "")) for s in segs)
            covered = sum(len(s["raw"][a:b].replace(" ", "")) for s in segs for _, _, a, b in s.get("words", []))
            line += f" · 문단 {len(segs)}개 · 낱말 {n_w}개 · 글자 {covered}/{chars} 가 낱말 자리에 맞음"
        print(line)


if __name__ == "__main__":
    main()
