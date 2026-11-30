"""엔진 없이 도는 검사: 자모 비교 · 단어장 읽기 · 힌트 고르기 · 받아쓴 뒤 고치기.

    .venv\\Scripts\\python -m unittest discover -s tests
"""
import shutil
import tempfile
import unittest
from pathlib import Path

from glossary_stt import defaults, jamo
from glossary_stt.correct import Corrector, apply, to_pieces, pieces_text
from glossary_stt.glossary import Glossary, Entry
from glossary_stt.hints import plan_hints


def g(*rows):
    return Glossary("t", [Entry(term=r[0], aliases=list(r[1:])) for r in rows]).clean()


class Jamo(unittest.TestCase):
    def test_same_is_zero(self):
        self.assertEqual(jamo.distance("임베딩", "임베딩"), 0)

    def test_similar_sound_is_cheap(self):
        # ㄷ/ㅌ 는 비슷한 소리라 절반만 다르다
        self.assertLess(jamo.distance("임베딩", "임베팅"), jamo.distance("임베딩", "임베징"))

    def test_squash(self):
        self.assertEqual(jamo.squash("라지 에다, "), "라지에다")


class Csv(unittest.TestCase):
    def test_roundtrip_korean_headers(self):
        src = Glossary("x", [Entry("라디에이터", ["라지에다", "라지에타"], "냉각", True, 3)])
        back = Glossary.from_csv("x", src.to_csv())
        self.assertEqual(back.entries[0].term, "라디에이터")
        self.assertEqual(back.entries[0].aliases, ["라지에다", "라지에타"])
        self.assertTrue(back.entries[0].pinned)
        self.assertEqual(back.entries[0].hits, 3)

    def test_english_headers_and_dupes(self):
        text = "term,aliases\n펜더,휀다\n펜더,휀더\n\n#메모줄,무시\n"
        back = Glossary.from_csv("x", text)
        self.assertEqual(len(back.entries), 1)
        self.assertEqual(back.entries[0].aliases, ["휀다", "휀더"])

    def test_plain_list(self):
        self.assertEqual([e.term for e in Glossary.from_text_lines("x", "a, b\nc").entries], ["a", "b", "c"])


class Hints(unittest.TestCase):
    def test_budget_and_pinned_first(self):
        gl = Glossary("t", [Entry(f"낱말{i:03d}") for i in range(100)] + [Entry("고정낱말", pinned=True)])
        plan = plan_hints(gl, "회의 녹음입니다.")
        self.assertEqual(plan.included[0], "고정낱말")
        self.assertLessEqual(plan.tokens, plan.budget)
        self.assertTrue(plan.excluded)
        self.assertTrue(plan.hotwords.startswith("회의 녹음입니다."))

    def test_boost_goes_before_hits(self):
        gl = Glossary("t", [Entry("가나다", hits=9), Entry("라마바")])
        plan = plan_hints(gl, boost=["라마바"])
        self.assertEqual(plan.included[:2], ["라마바", "가나다"])


class Correct(unittest.TestCase):
    def test_alias_replaced(self):
        c = Corrector(g(("라디에이터", "라지에다")))
        text = "라지에다 하나 주세요"
        fixes = c.find(text)
        self.assertEqual(apply(text, fixes), "라디에이터 하나 주세요")

    def test_alias_with_spacing_error(self):
        c = Corrector(g(("라디에이터", "라지에다")))
        self.assertEqual(apply("라지 에다요", c.find("라지 에다요")), "라디에이터요")

    def test_spacing_of_term(self):
        c = Corrector(g(("타이밍벨트",)))
        self.assertEqual(apply("타이밍 벨트 교체", c.find("타이밍 벨트 교체")), "타이밍벨트 교체")

    def test_short_alias_needs_particle(self):
        c = Corrector(g(("엔진마운트", "미미")))
        self.assertEqual(apply("미미 두 개요", c.find("미미 두 개요")), "엔진마운트 두 개요")
        self.assertEqual(apply("미미하다", c.find("미미하다")), "미미하다")  # 다른 낱말이면 안 바꾼다

    def test_longer_match_first(self):
        c = Corrector(g(("엔진마운트", "엔진미미", "미미")))
        self.assertEqual(apply("엔진미미를", c.find("엔진미미를")), "엔진마운트를")

    def test_sound_auto_for_long_close_term(self):
        c = Corrector(g(("타이로드엔드",)))
        fixes = c.find("타이로드앤드 하나")
        self.assertEqual(len(fixes), 1)
        self.assertEqual(fixes[0].kind, "sound")
        self.assertTrue(fixes[0].auto)
        self.assertEqual(apply("타이로드앤드 하나", fixes), "타이로드엔드 하나")

    def test_sound_suggestion_not_auto_for_short(self):
        c = Corrector(g(("어텐션",)))
        fixes = c.find("어탠션을 봅시다")
        self.assertEqual([f.after for f in fixes], ["어텐션"])

    def test_unrelated_text_untouched(self):
        c = Corrector(g(("트랜스포머",), ("임베딩",), ("토크나이저",)))
        text = "오늘은 날씨가 좋아서 산책을 했습니다"
        self.assertEqual(c.find(text), [])

    def test_already_correct(self):
        c = Corrector(g(("임베딩", "임배딩")))
        self.assertEqual(c.find("임베딩 차원"), [])

    def test_english_alias_not_inside_word(self):
        c = Corrector(g(("GPT", "gbt")))
        self.assertEqual(apply("gbt를", c.find("gbt를")), "GPT를")
        self.assertEqual(apply("gbts", c.find("gbts")), "gbts")

    def test_merged_after_known_term(self):
        c = Corrector(g(("쏘렌토",), ("라디에이터", "라지에다")))
        self.assertEqual(apply("쏘렌토라지에다 하나", c.find("쏘렌토라지에다 하나")), "쏘렌토 라디에이터 하나")

    def test_pieces(self):
        c = Corrector(g(("라디에이터", "라지에다")))
        text = "앞 라지에다 주세요"
        pieces = to_pieces(text, c.find(text))
        self.assertEqual(pieces_text(pieces), "앞 라디에이터 주세요")
        self.assertEqual("".join(p["t"] for p in pieces), text)


class TestEvaluateConditions(unittest.TestCase):
    """효과 재기는 이웃한 두 줄이 한 가지만 달라야 차이가 어디서 왔는지 안다(태림 리뷰 · PR #48)."""

    def test_neighbors_differ_in_one_thing(self):
        from glossary_stt.evaluate import CONDITIONS
        opts = [o for _, _, o in CONDITIONS]
        for a, b in zip(opts[1:], opts[2:]):   # 단어장 없이 → 첫머리는 단어장 · 힌트가 같이 켜지므로 뺀다
            changed = [k for k in a if a[k] != b[k]]
            self.assertEqual(len(changed), 1, (a, b))

    def test_prompt_and_hotwords_both_single_pass(self):
        from glossary_stt.evaluate import CONDITIONS
        by_key = {k: o for k, _, o in CONDITIONS}
        self.assertEqual(by_key["prompt"]["two_pass"], "off")
        self.assertEqual(by_key["hotwords1"]["two_pass"], "off")


EXAMPLES = Path(__file__).resolve().parents[1] / "glossary_stt" / "examples"


class DefaultGlossary(unittest.TestCase):
    """처음부터 들어 있는 「자동차부품-기본」 단어장(2026-11-30 현장 의견 · #88)."""

    def setUp(self):
        self.gl = Glossary.load(EXAMPLES / "자동차부품-기본.csv")

    def test_loads_and_has_no_customer_names(self):
        self.assertGreaterEqual(len(self.gl.entries), 100)
        self.assertFalse([e.term for e in self.gl.entries if "거래처" in e.note])

    def test_alias_never_another_term(self):
        terms = {jamo.squash(e.term): e.term for e in self.gl.entries}
        owner = {}
        for e in self.gl.entries:
            for a in e.aliases:
                s = jamo.squash(a)
                self.assertNotIn(s, terms, (e.term, a))
                self.assertEqual(owner.setdefault(s, e.term), e.term, a)
                self.assertGreaterEqual(len(s), 2, a)

    def test_field_words_fixed(self):
        text = "쇼바 두 짝이랑 라지에다 하나, 미미도요. 밧데리 하나, 아반대 년식은 18년식이고 앗세이로 주세요."
        self.assertEqual(apply(text, Corrector(self.gl).find(text)),
                         "쇼크업소버 두 짝이랑 라디에이터 하나, 엔진마운트도요. 배터리 하나, 아반떼 연식은 18년식이고 ASSY로 주세요.")

    def test_plain_talk_not_auto_changed(self):
        c = Corrector(self.gl)
        for text in ("그 차이는 미미해서 상관없어요.", "아침에 모닝커피 마시고 출발했어요.", "레이저 프린터로 뽑아 드릴게요.",
                     "브레이크 밟을 때 소리가 나요.", "타이밍이 안 맞아서 못 받았어요.", "보닛 열어 보니까 냉각수가 없더라고요."):
            self.assertEqual(apply(text, c.find(text)), text)


class Seed(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.ex = self.tmp / "examples"
        self.ex.mkdir()
        (self.ex / "자동차부품-기본.csv").write_text("낱말\n펜더\n", encoding="utf-8-sig")
        (self.ex / "가짜예시.csv").write_text("낱말\n임베딩\n", encoding="utf-8-sig")
        self.gd = self.tmp / "glossaries"

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)

    def test_fresh_install_gets_all_and_default_selected(self):
        s = {"glossary": ""}
        self.assertTrue(defaults.seed(self.gd, self.ex, s))
        self.assertEqual(sorted(p.name for p in self.gd.glob("*.csv")), ["가짜예시.csv", "자동차부품-기본.csv"])
        self.assertEqual(s["glossary"], "자동차부품-기본")
        self.assertEqual(s["seededGlossaries"], ["자동차부품-기본"])

    def test_existing_pc_gets_default_but_keeps_choice(self):
        self.gd.mkdir()
        (self.gd / "내 단어장.csv").write_text("낱말\n가나다\n", encoding="utf-8-sig")
        s = {"glossary": "내 단어장"}
        self.assertTrue(defaults.seed(self.gd, self.ex, s))
        self.assertTrue((self.gd / "자동차부품-기본.csv").is_file())
        self.assertFalse((self.gd / "가짜예시.csv").exists())   # 예시는 처음 깔 때만
        self.assertEqual(s["glossary"], "내 단어장")

    def test_never_overwrites_same_name(self):
        self.gd.mkdir()
        mine = self.gd / "자동차부품-기본.csv"
        mine.write_text("낱말\n내가 고친 낱말\n", encoding="utf-8-sig")
        defaults.seed(self.gd, self.ex, {"glossary": ""})
        self.assertIn("내가 고친 낱말", mine.read_text(encoding="utf-8-sig"))

    def test_deleted_default_stays_deleted(self):
        s = {"glossary": ""}
        defaults.seed(self.gd, self.ex, s)
        (self.gd / "자동차부품-기본.csv").unlink()
        s["glossary"] = ""
        self.assertFalse(defaults.seed(self.gd, self.ex, s))
        self.assertFalse((self.gd / "자동차부품-기본.csv").exists())
        self.assertEqual(s["glossary"], "")


class WordTimes(unittest.TestCase):
    """낱말을 누르면 그 자리부터 듣기 — 엔진의 낱말 시각을 받아쓴 글의 글자 자리에 맞춘다(#86)."""

    @staticmethod
    def w(word, start, end):
        from types import SimpleNamespace
        return SimpleNamespace(word=word, start=start, end=end)

    def test_align_words_to_text(self):
        from glossary_stt.engine import align_words
        text = "브레이크 패드 앞쪽 두 세트요."
        words = [self.w(" 브레이크", 12.0, 12.4), self.w(" 패드", 12.41, 12.8), self.w(" 앞쪽", 12.9, 13.2),
                 self.w(" 두", 13.3, 13.4), self.w(" 세트요.", 13.5, 14.0)]
        got = align_words(text, words)
        self.assertEqual([text[a:b] for _, _, a, b in got], ["브레이크", "패드", "앞쪽", "두", "세트요."])
        self.assertEqual(got[1][:2], [12.41, 12.8])

    def test_unmatched_word_skipped_and_repeats_in_order(self):
        from glossary_stt.engine import align_words
        text = "하나 둘 하나"
        got = align_words(text, [self.w(" 하나", 0, 1), self.w(" 없는말", 1, 2), self.w(" 둘", 2, 3), self.w(" 하나", 3, 4)])
        self.assertEqual([(a, b) for _, _, a, b in got], [(0, 2), (3, 4), (5, 7)])

    def test_words_only_on_last_pass(self):
        from unittest import mock
        from types import SimpleNamespace
        from glossary_stt import pipeline
        from glossary_stt.engine import Segment
        calls = []

        def fake(engine, audio, plan, language, hint_mode, progress=None, cancel=None, words=False):
            calls.append(words)
            return [Segment(0.0, 2.0, "라지에다 하나", [[0.0, 0.8, 0, 4], [0.9, 1.5, 5, 7]] if words else [])], \
                {"elapsed": 1.0}
        big = Glossary("t", [Entry(f"낱말{i:03d}") for i in range(80)] + [Entry("라디에이터", ["라지에다"])])
        eng = SimpleNamespace(tokenizer=None, device="cuda")
        with mock.patch.object(pipeline, "transcribe", side_effect=fake):
            res = pipeline.run(eng, [0.0] * 16000, big, words=True)
        self.assertEqual(calls, [False, True])          # 두 번 들을 때는 마지막에만 낱말 시각
        seg = res["segments"][0]
        self.assertEqual(seg["words"][1], [0.9, 1.5, 5, 7])
        self.assertEqual("".join(p["t"] for p in seg["pieces"]), seg["raw"])   # 화면이 글자 자리를 맞출 수 있다
        with mock.patch.object(pipeline, "transcribe", side_effect=fake):
            res = pipeline.run(eng, [0.0] * 16000, big)
        self.assertNotIn("words", res["segments"][0])  # 효과 재기 등은 낱말 시각을 받지 않는다


class BrokenUpload(unittest.TestCase):
    """여러 개를 올릴 때 깨진 파일 하나는 알아듣는 말로 실패하고, 올린 파일은 치운다(#87)."""

    def test_broken_file_message_and_cleanup(self):
        from unittest import mock
        from app import server
        tmp = Path(tempfile.mkdtemp())
        try:
            bad = tmp / "깨진.m4a"
            bad.write_bytes(b"not audio")
            with mock.patch.object(server, "UPLOAD_DIR", tmp), \
                 mock.patch.object(server.eng, "load_audio", side_effect=RuntimeError("Invalid data C:\\경로")):
                with self.assertRaises(ValueError) as cm:
                    server.App._read_audio(bad)
            self.assertIn("녹음 파일을 읽지 못했어요", str(cm.exception))
            self.assertNotIn("경로", str(cm.exception))
            self.assertFalse(bad.exists())
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_unfinished_job_drops_only_upload(self):
        from unittest import mock
        from app import server
        tmp = Path(tempfile.mkdtemp())
        try:
            up, kept = tmp / "a.wav", tmp / "notes-a.wav"
            up.write_bytes(b"x")
            kept.write_bytes(b"x")
            with mock.patch.object(server, "UPLOAD_DIR", tmp):
                server.App._drop_upload({"audio": str(up)})
                server.App._drop_upload({"audio": str(Path(tempfile.gettempdir()) / "다른곳.wav")})
                server.App._drop_upload({})
            self.assertFalse(up.exists())
            self.assertTrue(kept.exists())
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
