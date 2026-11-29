# Eval test set

`testset.json` holds 40 respondent answers for the `health_household_v1` survey, each with the question the interviewer asked and the values the form should end up with.

| Group | Ids | Count | Spoken as |
|---|---|---|---|
| Hindi | `hi-01`…`hi-14` | 14 | Devanagari Hindi |
| Hinglish | `hg-01`…`hg-14` | 14 | Hindi mixed with English words (STT language `hi`) |
| Kannada | `kn-01`…`kn-06` | 6 | Kannada |
| Tamil | `ta-01`…`ta-06` | 6 | Tamil |

Two items (`hi-14`, `hg-14`) are chatter with `expect: {}`: the form should not change. Several answers fill two fields at once, and `hi-04` and `hg-13` give ranges ("आठ-दस हज़ार"), scored against the midpoint.

## Build the audio

Audio is not in git. Rebuild it in about 2 minutes:

```bash
pip install edge-tts numpy      # plus ffmpeg on PATH
python eval/make_testset.py
```

This writes 120 Opus clips to `eval/audio/`: `<id>.clean.webm`, `<id>.low.webm` (noise at 10 dB signal-to-noise) and `<id>.high.webm` (3 dB, loud). Voices are Microsoft Edge neural TTS. Noise is household or street sounds from [ESC-50](https://github.com/karolpiczak/ESC-50) (CC BY-NC 3.0).

## Team recordings

TTS voices are clean and predictable, so they flatter the STT providers. Real voices make the numbers honest:

1. Record an answer on your phone (any format ffmpeg reads) and save it as `eval/audio/team/<id>.clean.webm`, for example `team-hi-01`.
2. Add an item to `testset.json` with `"voice": "team"`, the words you said in `text`, and the expected values.
3. Run `python eval/make_testset.py`. It mixes noise into your clip the same way.

Share `eval/audio/team/` via the team Drive folder, never git.

## Run the eval

```bash
docker compose --profile gpu up -d gpu-stt     # optional: local Whisper on an NVIDIA GPU
npx --prefix server tsx eval/run.mts            # writes eval/results.md
```

Each speech-to-text provider runs once per clip and its transcripts are cached in `eval/out/`. Delete a cache file to re-run that provider. Providers with no key or no running service are listed as "Not run" in the results.
