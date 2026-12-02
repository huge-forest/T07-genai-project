"""Read up to six seconds of 16 kHz PCM on stdin. No downloads, no files created."""
import json
import sys

import numpy as np
from faster_whisper import WhisperModel

raw = sys.stdin.buffer.read(192001)
if not 32000 <= len(raw) <= 192000 or len(raw) % 2:
    raise ValueError("Invalid PCM length")
audio = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
if float(np.sqrt(np.mean(audio**2))) < 0.003:
    print(json.dumps({"text": ""}))
    raise SystemExit(0)
model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", local_files_only=True, cpu_threads=4)
segments, _ = model.transcribe(audio, language="ko", beam_size=3, condition_on_previous_text=False, no_speech_threshold=0.55)
print(json.dumps({"text": " ".join(s.text.strip() for s in segments)}, ensure_ascii=False))
