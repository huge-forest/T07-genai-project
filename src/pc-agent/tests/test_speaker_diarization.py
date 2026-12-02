import unittest
from types import SimpleNamespace as Turn
from speaker_diarization import label_segments


class TestDiarization(unittest.TestCase):
    def test_overlap_and_silence_are_not_assigned(self):
        turns = [Turn(start=0, end=2, speaker=8), Turn(start=3, end=6, speaker=4),
                 Turn(start=5, end=6.1, speaker=8), Turn(start=7, end=9, speaker=8)]
        segments = [dict(start=0.1,end=1.6),dict(start=3,end=4.8),dict(start=5,end=6),
                    dict(start=7.2,end=8.7),dict(start=9.1,end=10),
                    dict(start=1,end=1.2),dict(start=0,end=1,speaker="고객")]
        self.assertEqual([s.get("speaker") for s in label_segments(segments, turns)],
                         ["화자 1", "화자 2", None, "화자 1", None, None, "고객"])

    def test_overlapping_duplicates_cannot_inflate_coverage(self):
        turns = [Turn(start=0,end=0.4,speaker=1),Turn(start=0,end=0.4,speaker=1)]
        self.assertNotIn("speaker", label_segments([dict(start=0,end=1)],turns)[0])
