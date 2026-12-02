"""Optional offline 'who spoke when'; clusters are not people or business roles."""
from __future__ import annotations

import os
from pathlib import Path


def label_segments(segments, turns):
    """Use a label only for a clear single-cluster portion of the STT interval."""
    # Merge same-speaker overlapping intervals first so durations aren't double-counted.
    clusters = {}
    for row in turns:
        if row.end > row.start >= 0:
            clusters.setdefault(row.speaker, []).append((row.start, row.end))
    speakers = sorted(clusters, key=lambda key: (min(a for a, _ in clusters[key]), key))
    for key in speakers:
        merged = []
        for a, b in sorted(clusters[key]):
            if merged and merged[-1][1] >= a:
                merged[-1] = (merged[-1][0], max(merged[-1][1], b))
            else:
                merged.append((a, b))
        clusters[key] = merged
    for seg in segments:
        if seg.get("speaker"):
            continue
        start, end = seg["start"], seg["end"]
        duration = end - start
        if duration < 0.35:
            continue
        overlaps = sorted([
            (sum(max(0, min(end, b) - max(start, a)) for a, b in clusters[key]), i)
            for i, key in enumerate(speakers, 1)
        ], reverse=True)
        if not overlaps:
            continue
        coverage, number = overlaps[0]
        runner_up = overlaps[1][0] if len(overlaps) > 1 else 0
        if coverage >= 0.65 * duration and runner_up <= 0.15 * duration:
            seg["speaker"] = f"화자 {number}"
    return segments


class OfflineDiarizer:
    def __init__(self, segmentation, embedding):
        import sherpa_onnx as sherpa

        config = sherpa.OfflineSpeakerDiarizationConfig(
            segmentation=sherpa.OfflineSpeakerSegmentationModelConfig(
                pyannote=sherpa.OfflineSpeakerSegmentationPyannoteModelConfig(
                    model=str(segmentation), window_shift_ratio=0.1),
                num_threads=2, provider="cpu"),
            embedding=sherpa.SpeakerEmbeddingExtractorConfig(
                model=str(embedding), num_threads=2, provider="cpu"),
            clustering=sherpa.FastClusteringConfig(num_clusters=-1, threshold=0.5),
            min_duration_on=0.3, min_duration_off=0.5,
        )
        if not config.validate():
            raise ValueError("invalid local diarization configuration")
        self.engine = sherpa.OfflineSpeakerDiarization(config)
        if self.engine.sample_rate != 16000:
            raise ValueError("expected 16 kHz local diarization")

    @classmethod
    def configured(cls):
        seg = os.environ.get("ACHA_DIARIZATION_SEGMENTATION")
        emb = os.environ.get("ACHA_DIARIZATION_EMBEDDING")
        if not seg and not emb:
            return None
        if not seg or not emb or not Path(seg).is_file() or not Path(emb).is_file():
            raise ValueError("both local diarization model files are required")
        return cls(Path(seg), Path(emb))

    def apply(self, audio, segments):
        if not segments or len(audio) < 16000:
            return segments
        turns = self.engine.process(audio).sort_by_start_time()
        return label_segments(segments, turns)
