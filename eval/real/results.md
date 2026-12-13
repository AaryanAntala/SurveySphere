# Real speech results (Google FLEURS)

Generated 2026-12-13 07:05 UTC by `eval/real/run.mts`: 120 clips (8 languages × 15), 25.7 minutes of audio, sent to each provider the way the app sends it (Opus, the picked language as the hint). See [README.md](README.md) for what this measures and what it does not.

Each cell: **word error rate / character error rate**, lower is better. Rates are pooled over the clips (all errors / all reference words), after the same normalisation on both sides. A number after a cell, like (14/15), means some calls failed and were left out.

## Clean audio

| Language | Sarvam Saaras v4 | Groq Whisper | Gemini |
|---|---:|---:|---:|
| Hindi | 16.1% / 13.6% | 28.5% / 11.3% | 9.7% / 3.4% |
| Tamil | 40.1% / 24.5% | 49.6% / 13.7% | 36.0% / 18.9% |
| Bengali | 25.2% / 14.7% (14/15) | 75.1% / 38.5% | 15.1% / 4.2% |
| Telugu | 30.5% / 19.9% (14/15) | 69.5% / 30.4% | 18.1% / 7.7% |
| Marathi | 26.6% / 17.4% | 79.0% / 27.1% | 20.3% / 6.8% |
| Kannada | 23.2% / 15.3% | 62.9% / 18.9% | 14.7% / 3.5% |
| Gujarati | 26.9% / 17.9% | 64.7% / 41.6% | 13.0% / 3.2% |
| Punjabi | 19.0% / 16.2% | 77.9% / 36.0% | 26.8% / 15.1% |
| **All** | **25.1% / 17.6% (118/120)** | **62.4% / 26.6%** | **18.8% / 8.0%** |

**ElevenLabs Scribe skipped** on this run (`SKIP_STT`).

**Sarvam Saaras v4** was refused on this run (`sarvam failed: 402`, no credits), so the noise rows below use the next provider, Groq Whisper. Its column comes from a second run the same day, after the key was topped up, on the clean clips only (`SKIP_STT=elevenlabs,groq-whisper,gemini CLEAN_ONLY=1`), scored by the same script. Sarvam refused the 2 clips longer than 30 s (Bengali and Telugu id 1670, `sarvam failed: 400`): its speech-to-text API takes at most 30 s of audio.

## With noise (first-choice provider)

Household or street sounds mixed in at 10 dB and 3 dB signal-to-noise, with the same noise bed and mixer as `eval/make_testset.py`.

| Language | Provider | clean | 10 dB | 3 dB |
|---|---|---:|---:|---:|
| Hindi | Groq Whisper | 28.5% / 11.3% | 33.7% / 14.2% | 45.8% / 23.1% |
| Tamil | Groq Whisper | 49.6% / 13.7% | 68.4% / 28.1% | 69.5% / 28.5% |
| Bengali | Groq Whisper | 75.1% / 38.5% | 79.3% / 41.6% | 83.0% / 45.0% |
| Telugu | Groq Whisper | 69.5% / 30.4% | 69.1% / 26.5% | 75.7% / 34.7% |
| Marathi | Groq Whisper | 79.0% / 27.1% | 78.4% / 30.4% | 85.9% / 32.0% |
| Kannada | Groq Whisper | 62.9% / 18.9% | 70.3% / 26.3% | 74.5% / 33.0% |
| Gujarati | Groq Whisper | 64.7% / 41.6% | 61.9% / 34.0% | 66.2% / 35.4% |
| Punjabi | Groq Whisper | 77.9% / 36.0% | 78.2% / 36.2% | 80.2% / 39.7% |
| **All** | Groq Whisper | **62.4% / 26.6%** | **66.1% / 29.5%** | **71.6% / 33.7%** |

## Numbers and speed (clean audio)

**Numbers kept** = clips whose reference has digits where every number came back as digits with the same value (Indian-script digits count). A number written out in words counts as lost; number words in the reference are not checked. **Too long** = transcripts more than 1.5 times the reference length: the model repeated a sentence or added text, which costs many errors at once.

| Provider | Numbers kept | Too long | Median time per clip | Failed calls |
|---|---:|---:|---:|---:|
| Sarvam Saaras v4 | 19/22 | 2/118 | 0.7 s | 2 (over 30 s) |
| Groq Whisper | 5/22 | 0/120 | 0.7 s | 0 |
| Gemini | 15/22 | 2/120 | 2.0 s | 0 |
