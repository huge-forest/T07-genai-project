"""Decode an utterance at a time on loopback. Keep the model, not the audio, warm."""
import base64
import json
import sys

import numpy as np
from faster_whisper import WhisperModel

model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8",
                     local_files_only=True, cpu_threads=4)


def transcribe(raw):
    if not 32000 <= len(raw) <= 192000 or len(raw) % 2:
        raise ValueError("Invalid PCM length")
    audio = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
    if float(np.sqrt(np.mean(audio**2))) < 0.003:
        return ""
    segments, _ = model.transcribe(audio, language="ko", beam_size=1,
                                   condition_on_previous_text=False, no_speech_threshold=0.55)
    return " ".join(s.text.strip() for s in segments)


while line := sys.stdin.buffer.readline(260000):
    text = transcribe(base64.b64decode(line.strip(), validate=True))
    print(json.dumps({"text": text[:1000]}, ensure_ascii=False), flush=True)
