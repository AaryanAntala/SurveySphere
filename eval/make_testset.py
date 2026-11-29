"""Rebuild the eval audio from eval/testset.json. Audio is never committed (eval/audio/ is git-ignored).

For each item it writes three Opus clips (the format the app records):
  eval/audio/<id>.clean.webm   TTS voice, no noise
  eval/audio/<id>.low.webm     + household or street noise at 10 dB SNR
  eval/audio/<id>.high.webm    + the same noise at 3 dB SNR
Team recordings: put <id>.clean.webm in eval/audio/team/, add the item with "voice": "team"; noise is mixed the same way.

Needs: pip install edge-tts numpy, and ffmpeg on PATH. Noise clips come from ESC-50 (CC BY-NC 3.0, Piczak 2015).
Run: python eval/make_testset.py   (about 2 minutes; re-runs skip files that exist)
"""
import asyncio, csv, io, json, subprocess, sys, urllib.request, zlib
from pathlib import Path

import numpy as np

ROOT = Path(__file__).parent
AUDIO = ROOT / "audio"
NOISE_DIR = AUDIO / "_noise"
SR = 16000
LEVELS = {"low": 10.0, "high": 3.0}  # SNR in dB: lower is noisier
ESC = "https://raw.githubusercontent.com/karolpiczak/ESC-50/master"
NOISE_CATEGORIES = {
    "household": ["crying_baby", "washing_machine", "pouring_water", "door_wood_knock", "clock_tick",
                  "vacuum_cleaner", "laughing", "dog", "hen", "coughing"],
    "street": ["car_horn", "engine", "siren", "train", "footsteps", "crow", "dog", "rooster", "wind", "helicopter"],
}
CLIPS_PER_CATEGORY = 3


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def encode_opus(x: np.ndarray, out: Path) -> None:
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-",
                    "-c:a", "libopus", "-b:a", "32k", str(out)], input=x.astype(np.float32).tobytes(), check=True)


def noise_bed(kind: str) -> np.ndarray:
    """Concatenate a fixed set of ESC-50 clips into one long noise track, cached on disk."""
    NOISE_DIR.mkdir(parents=True, exist_ok=True)
    rows = list(csv.DictReader(io.StringIO(urllib.request.urlopen(f"{ESC}/meta/esc50.csv").read().decode())))
    parts = []
    for cat in NOISE_CATEGORIES[kind]:
        for row in [r for r in rows if r["category"] == cat][:CLIPS_PER_CATEGORY]:
            f = NOISE_DIR / row["filename"]
            if not f.exists():
                urllib.request.urlretrieve(f"{ESC}/audio/{row['filename']}", f)
            clip = decode(f)
            if np.sqrt(np.mean(clip**2)) > 1e-4:  # ESC-50 pads some clips with silence; skip all-silent ones
                parts.append(clip / (np.sqrt(np.mean(clip**2)) + 1e-9))
    # Interleave categories so any slice of the bed has a mix of sounds.
    order = sorted(range(len(parts)), key=lambda i: (i % CLIPS_PER_CATEGORY, i))
    return np.concatenate([parts[i] for i in order])


def mix(speech: np.ndarray, bed: np.ndarray, snr_db: float, seed: int) -> np.ndarray:
    start = np.random.default_rng(seed).integers(0, len(bed) - len(speech))
    noise = bed[start:start + len(speech)]
    p_speech = np.mean(speech[np.abs(speech) > 0.01] ** 2)  # power of the voiced part, not the pauses
    noise = noise * np.sqrt(p_speech / (np.mean(noise**2) * 10 ** (snr_db / 10)))
    out = speech + noise
    return out / max(1.0, np.abs(out).max() / 0.99)  # avoid clipping


async def tts(text: str, voice: str, out: Path) -> None:
    import edge_tts
    await edge_tts.Communicate(text, voice).save(str(out))


def main() -> None:
    items = json.loads((ROOT / "testset.json").read_text(encoding="utf-8"))["items"]
    AUDIO.mkdir(exist_ok=True)
    beds = {k: noise_bed(k) for k in NOISE_CATEGORIES}
    for it in items:
        clean = AUDIO / f"{it['id']}.clean.webm"
        if it["voice"] == "team":
            src = AUDIO / "team" / clean.name
            if not src.exists():
                print(f"skip {it['id']}: missing {src}", file=sys.stderr)
                continue
            speech = decode(src)
        else:
            mp3 = AUDIO / f"{it['id']}.tts.mp3"
            if not mp3.exists():
                asyncio.run(tts(it["text"], it["voice"], mp3))
            speech = decode(mp3)
        speech = np.concatenate([np.zeros(SR // 2, np.float32), speech, np.zeros(SR // 2, np.float32)])
        if not clean.exists():
            encode_opus(speech, clean)
        seed = zlib.crc32(it["id"].encode())
        for level, snr in LEVELS.items():
            out = AUDIO / f"{it['id']}.{level}.webm"
            if not out.exists():
                encode_opus(mix(speech, beds[it["noise"]], snr, seed), out)
        print("ok", it["id"])


if __name__ == "__main__":
    main()
