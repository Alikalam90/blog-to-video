import json
import sys
import wave
from pathlib import Path

import numpy as np
from kokoro_onnx import Kokoro


output, assets = map(Path, sys.argv[1:])
captions = json.loads((output / "captions.json").read_text(encoding="utf-8"))
model_path = assets / "kokoro-v1.0.onnx"
voices_path = assets / "voices-v1.0.bin"
if not model_path.is_file() or not voices_path.is_file():
    sys.exit("Kokoro model files are missing. Run scripts/setup-blog-short-kokoro.ps1.")

kokoro = Kokoro(str(model_path), str(voices_path))
for index, caption in enumerate(captions):
    samples, sample_rate = kokoro.create(caption, voice="af_heart", speed=1.0, lang="en-us")
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    with wave.open(str(output / f"{index}.wav"), "wb") as audio:
        audio.setparams((1, 2, sample_rate, 0, "NONE", "not compressed"))
        audio.writeframes(pcm.tobytes())
