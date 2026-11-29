"""Local speech-to-text: faster-whisper behind one endpoint, for when the cloud STT keys are missing or down.

POST /transcribe  multipart: audio (any format ffmpeg reads), language (optional, e.g. "hi")  ->  {"text", "language", "ms"}
                  header X-STT-Token must match env STT_TOKEN when it is set (401 otherwise)
GET  /health      -> {"ok": true, "model", "device", "beam", "auth"}  (always open: no data, used for checks)
"""
import hmac, os, tempfile, time

from fastapi import FastAPI, Form, Header, HTTPException, UploadFile
from faster_whisper import WhisperModel

MODEL = os.environ.get("WHISPER_MODEL", "large-v3")
DEVICE = os.environ.get("WHISPER_DEVICE", "cuda")
COMPUTE = os.environ.get("WHISPER_COMPUTE", "int8_float16")  # int8 weights fit a 4 GB GPU
BEAM = int(os.environ.get("WHISPER_BEAM", "1"))  # 1 = greedy: ~10% faster than 5 on a 20 s clip (RTX 3050), same eval accuracy

TOKEN = os.environ.get("STT_TOKEN", "").strip()  # empty = no check, so `--profile gpu` works with no setup

model = WhisperModel(MODEL, device=DEVICE, compute_type=COMPUTE, download_root=os.environ.get("MODEL_DIR", "/models"))
app = FastAPI()


@app.get("/health")
def health():
    return {"ok": True, "model": MODEL, "device": DEVICE, "beam": BEAM, "auth": bool(TOKEN)}


@app.post("/transcribe")
def transcribe(audio: UploadFile, language: str | None = Form(None), x_stt_token: str | None = Header(None)):
    if TOKEN and not hmac.compare_digest((x_stt_token or "").encode(), TOKEN.encode()):
        raise HTTPException(401, "missing or wrong X-STT-Token")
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
