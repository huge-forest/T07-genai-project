"""단어장 점검(명령줄) — 엔진 없이 1초.

    .venv\\Scripts\\python tools\\check_glossary.py glossary_stt\\examples\\자동차부품-기본.csv --compare glossary_stt\\examples\\자동차부품-가짜예시.csv

보는 것:
1. 겹침 — 다르게 들리는 말이 다른 낱말과 같거나, 두 낱말에 같이 들어 있거나, 한 글자인 것
2. 멀쩡한 말을 잘못 고치나 — 일부러 만든 바른 문장 40개와 samples/ 의 정답 글을 넣어 자동 고침 · 제안 수를 센다
3. 현장말을 고치나 — 현장말을 섞은 문장 한 줄
4. 힌트 — 30초마다 엔진에 알려 줄 낱말 수(토크나이저 없이 어림)

문장은 모두 지어낸 것이다(2026-11-30 · #88 기본 단어장을 만들며 씀).
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from glossary_stt import jamo  # noqa: E402
from glossary_stt.correct import Corrector, apply  # noqa: E402
from glossary_stt.glossary import Glossary  # noqa: E402
from glossary_stt.hints import plan_hints  # noqa: E402

CLEAN = [
    "여보세요, 부품 좀 주문하려고요.",
    "그랜저 IG 앞 브레이크패드 한 세트하고 브레이크디스크 두 장이요.",
    "포터2 뒷범퍼 있어요? 없으면 내일 들어오나요?",
    "모닝 JA 헤드램프 좌측 하나, 레이 사이드미러 우측 하나요.",
    "스타리아 와이퍼 두 개, 엔진오일 네 통이요.",
    "카니발 KA4 에어컨필터랑 오일필터 같이 보내 주세요.",
    "차대번호 불러 드릴게요, 잠깐만요.",
    "품번 확인하고 다시 전화 드릴게요.",
    "순정품으로 해 주시고 없으면 대체품도 괜찮아요.",
    "오늘 오후 세 시까지 퀵으로 보내 주세요.",
    "그 차이는 미미해서 크게 상관없어요.",
    "아침에 모닝커피 마시고 출발했어요.",
    "레이저 프린터로 거래명세서 뽑아 드릴게요.",
    "이로써 주문은 끝났습니다.",
    "저보다 사장님이 더 잘 아시잖아요.",
    "다음 주 월요일에 재고 들어오면 연락 드릴게요.",
    "타이밍이 안 맞아서 전화를 못 받았어요.",
    "브레이크 밟을 때 소리가 나요.",
    "배터리 방전돼서 시동이 안 걸려요.",
    "에어컨 바람이 약하게 나와요.",
    "엔진 소리가 좀 커졌어요.",
    "앞 유리 와이퍼가 떨려요.",
    "견적서 보내 드릴게요, 문자로 확인해 주세요.",
    "카센터에서 다시 연락 온대요.",
    "통화 끝나고 바로 출고할게요.",
    "부가세 포함해서 십이만 원입니다.",
    "보닛 열어 보니까 냉각수가 없더라고요.",
    "클러치 밟으면 소리가 나요.",
    "미션 오일 새는 것 같아요.",
    "코너 돌 때 소리가 나요.",
    "니가 알아서 해 줘.",
    "라면 먹고 갈래요?",
    "토요일에는 쉽니다.",
    "말이 너무 빨라서 못 알아들었어요.",
    "트랙터 부품은 안 해요.",
    "티볼 경기 보러 가요.",
    "주소는 문자로 보내 주세요.",
    "범인이 누군지 모르겠네요.",
    "다마스크 무늬 커튼이요.",
    "아이고 또 늦었네.",
]
FIELD = ("쇼바 두 짝이랑 라지에다 하나, 휀다 우측이요. 미미도 갈아야 돼요. 밧데리 하나, 마후라 하나, "
         "브레끼빠드 한 세트, 세루모타도요. 아반대 년식은 18년식이고요, 앗세이로 주세요. 후론트밤바 하나요.")


def overlaps(gl: Glossary) -> list[str]:
    out = []
    terms = {jamo.squash(e.term): e.term for e in gl.entries}
    owner: dict[str, str] = {}
    for e in gl.entries:
        for a in e.aliases:
            s = jamo.squash(a)
            if s in terms:
                out.append(f"다르게 들리는 말이 다른 낱말과 같음: {e.term} · {a} = {terms[s]}")
            if owner.setdefault(s, e.term) != e.term:
                out.append(f"같은 말이 두 낱말에: {a} — {owner[s]} · {e.term}")
            if len(s) < 2:
                out.append(f"한 글자 말: {e.term} · {a}")
    return out


def clean_fixes(gl: Glossary) -> tuple[list[str], list[str]]:
    texts = list(CLEAN)
    for p in sorted((ROOT / "samples").glob("*/reference.txt")):
        texts += [line for line in p.read_text(encoding="utf-8").splitlines() if line.strip()]
    c = Corrector(gl)
    autos, suggs = [], []
    for s in texts:
        for f in c.find(s):
            if f.before.strip() == f.after.strip():
                continue
            (autos if f.auto else suggs).append(f"{f.before} → {f.after.strip()} ({f.kind})  ‹{s[:30]}›")
    return autos, suggs


def report(path: Path) -> None:
    gl = Glossary.load(path)
    print(f"## {path.name} — 낱말 {len(gl.entries)}개 · 다르게 들리는 말 {sum(len(e.aliases) for e in gl.entries)}개")
    ov = overlaps(gl)
    print(f"겹침: {len(ov)}곳")
    for x in ov:
        print("  ", x)
    autos, suggs = clean_fixes(gl)
    print(f"멀쩡한 문장 {len(CLEAN)}개 + 가짜 녹음 정답 글: 자동 고침 {len(autos)}곳 · 「고칠까요?」 제안 {len(suggs)}곳")
    for x in autos:
        print("   자동", x)
    for x in suggs:
        print("   제안", x)
    fixed = apply(FIELD, Corrector(gl).find(FIELD))
    print("현장말 원문:", FIELD)
    print("고친 글:   ", fixed)
    plan = plan_hints(gl, "자동차 부품 주문 전화입니다.")
    print(f"힌트(어림): {len(plan.included)}개 들어감 · {len(plan.excluded)}개 빠짐 · {plan.tokens}/{plan.budget} 토큰")
    print()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("glossary")
    ap.add_argument("--compare", action="append", default=[])
    args = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    for p in [args.glossary, *args.compare]:
        report(Path(p))


if __name__ == "__main__":
    main()
