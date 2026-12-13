"""Download the real-speech test clips from Google FLEURS (CC-BY-4.0) and build the noisy copies.

For each language it takes the test-split recordings with the 15 lowest sentence ids (one recording per id,
the lowest dataset row), via the Hugging Face datasets-server API, then writes three Opus clips next to each WAV:
  <dir>/<lang>/<id>.clean.webm   the FLEURS recording, re-encoded the way the app records (Opus, 16 kHz mono)
  <dir>/<lang>/<id>.low.webm     + household or street noise at 10 dB SNR (same noise bed and mixer as eval/make_testset.py)
  <dir>/<lang>/<id>.high.webm    + the same noise at 3 dB SNR
and the clip list with reference transcripts to eval/real/clips.json.

Needs numpy and ffmpeg on PATH. Run: python -I eval/real/fetch_fleurs.py <audio dir outside the repo>
"""
import json, sys, time, urllib.parse, urllib.request, zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))  # -I drops the script dir; we only need eval/make_testset.py
sys.dont_write_bytecode = True  # no eval/__pycache__ left behind
from make_testset import LEVELS, decode, encode_opus, mix, noise_bed  # noqa: E402

LANGS = ["hi_in", "ta_in", "bn_in", "te_in", "mr_in", "kn_in", "gu_in", "pa_in"]
PER_LANG = 15
API = "https://datasets-server.huggingface.co/filter"
UA = {"User-Agent": "fleurs-eval/1.0"}


def get(url: str, tries: int = 4) -> bytes:
    for i in range(tries):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read()
        except Exception as e:  # noqa: BLE001 - network hiccups and 429s: back off and retry
            if i == tries - 1:
                raise
            print(f"retry {url[:80]}: {e}", file=sys.stderr)
            time.sleep(3 * (i + 1))


def rows(lang: str) -> list[dict]:
    q = urllib.parse.urlencode({"dataset": "google/fleurs", "config": lang, "split": "test",
                                "orderby": '"id"', "offset": 0, "length": 100})
    out = json.loads(get(f"{API}?{q}"))["rows"]
    out.sort(key=lambda r: (r["row"]["id"], r["row_idx"]))
    picked, seen = [], set()
    for r in out:
        if r["row"]["id"] not in seen:
            seen.add(r["row"]["id"])
            picked.append(r)
    assert len(picked) >= PER_LANG, f"{lang}: only {len(picked)} distinct ids in the first 100 rows"
    return picked[:PER_LANG]


def main() -> None:
    root = Path(sys.argv[1]).resolve()
    repo = HERE.parent.parent
    assert root != repo and repo not in root.parents, "keep the audio outside the repo"
    beds = {k: noise_bed(k) for k in ("household", "street")}
    clips = []
    for lang in LANGS:
        d = root / lang
        d.mkdir(parents=True, exist_ok=True)
        for r in rows(lang):
            row = r["row"]
            wav = d / f"{row['id']}.wav"
            if not wav.exists():
                wav.write_bytes(get(row["audio"][0]["src"]))
            speech = decode(wav)
            clean = d / f"{row['id']}.clean.webm"
            if not clean.exists():
                encode_opus(speech, clean)
            seed = zlib.crc32(f"{lang}-{row['id']}".encode())
            kind = ("household", "street")[seed % 2]
            for level, snr in LEVELS.items():
                out = d / f"{row['id']}.{level}.webm"
                if not out.exists():
                    encode_opus(mix(speech, beds[kind], snr, seed), out)
            clips.append({"lang": lang, "id": row["id"], "row_idx": r["row_idx"], "seconds": round(len(speech) / 16000, 2),
                          "gender": ["male", "female", "other"][row["gender"]], "noise": kind,
                          "reference": row["raw_transcription"]})
        print("ok", lang, file=sys.stderr)
    (HERE / "clips.json").write_text(json.dumps(clips, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(clips)} clips, {sum(c['seconds'] for c in clips) / 60:.1f} min")


if __name__ == "__main__":
    main()
