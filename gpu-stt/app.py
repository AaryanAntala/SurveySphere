"""Local speech-to-text: faster-whisper behind one endpoint, for when the cloud STT keys are missing or down.

POST /transcribe  multipart: audio (any format ffmpeg reads), language (optional, e.g. "hi")  ->  {"text", "language", "ms"}
GET  /health      -> {"ok": true, "model", "device", "beam"}
"""
import os, tempfile, time

from fastapi import FastAPI, Form, HTTPException, UploadFile
from faster_whisper import WhisperModel

MODEL = os.environ.get("WHISPER_MODEL", "large-v3")
DEVICE = os.environ.get("WHISPER_DEVICE", "cuda")
COMPUTE = os.environ.get("WHISPER_COMPUTE", "int8_float16")  # int8 weights fit a 4 GB GPU
BEAM = int(os.environ.get("WHISPER_BEAM", "1"))  # 1 = greedy: about twice as fast as 5, so long segments stay under the 8 s timeout

model = WhisperModel(MODEL, device=DEVICE, compute_type=COMPUTE, download_root=os.environ.get("MODEL_DIR", "/models"))
app = FastAPI()


@app.get("/health")
def health():
    return {"ok": True, "model": MODEL, "device": DEVICE, "beam": BEAM}


@app.post("/transcribe")
def transcribe(audio: UploadFile, language: str | None = Form(None)):
    start = time.perf_counter()
    with tempfile.NamedTemporaryFile(suffix=os.path.splitext(audio.filename or "")[1] or ".webm") as f:
        f.write(audio.file.read())
        f.flush()
        try:
            segments, info = model.transcribe(f.name, language=language or None, beam_size=BEAM, vad_filter=True)
            text = "".join(s.text for s in segments).strip()
        except Exception as e:  # bad or empty audio: report it, never log the content
            raise HTTPException(400, f"could not transcribe: {type(e).__name__}")
    return {"text": text, "language": info.language, "ms": round((time.perf_counter() - start) * 1000)}
