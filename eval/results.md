# Eval results

Generated 2026-11-29 18:04 UTC by `eval/run.mts` on 40 answers x 3 noise levels (`eval/testset.json`).

**Field accuracy** = expected fields filled with the right value / all expected fields. A range ("आठ-दस हज़ार") counts as right at its midpoint; a text field counts as right if it contains an accepted spelling.
**Wrong fills** = fields filled that the answer did not contain, or filled with a wrong value. These are worse than misses: the interviewer may not notice them.

## STT: reference text · extraction: rules (no key)

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 100% (17/17) | 100% (17/17) | 100% (17/17) | 0 |
| Hinglish | 100% (20/20) | 100% (20/20) | 100% (20/20) | 0 |
| Kannada | 89% (8/9) | 89% (8/9) | 89% (8/9) | 0 |
| Tamil | 75% (6/8) | 75% (6/8) | 75% (6/8) | 0 |
| **All** | **94%** | **94%** | **94%** | 0 |

Latency per answer: STT median 0 ms, p90 0 ms · extraction median 0.6 ms, p90 5.8 ms.

## STT: reference text · extraction: Groq LLM

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 94% (16/17) | 94% (16/17) | 94% (16/17) | 3 |
| Hinglish | 95% (19/20) | 95% (19/20) | 95% (19/20) | 0 |
| Kannada | 89% (8/9) | 89% (8/9) | 89% (8/9) | 3 |
| Tamil | 100% (8/8) | 100% (8/8) | 100% (8/8) | 0 |
| **All** | **94%** | **94%** | **94%** | 6 |

Latency per answer: STT median 0 ms, p90 0 ms · extraction median 861.0 ms, p90 1146.0 ms.

## STT: reference text · extraction: Gemini

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 100% (17/17) | 100% (17/17) | 100% (17/17) | 0 |
| Hinglish | 95% (19/20) | 95% (19/20) | 95% (19/20) | 0 |
| Kannada | 100% (9/9) | 100% (9/9) | 100% (9/9) | 0 |
| Tamil | 100% (8/8) | 100% (8/8) | 100% (8/8) | 0 |
| **All** | **98%** | **98%** | **98%** | 0 |

Latency per answer: STT median 0 ms, p90 0 ms · extraction median 1606.0 ms, p90 8975.0 ms.

## STT: local Whisper large-v3 (GPU) · extraction: rules (no key)

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 94% (16/17) | 88% (15/17) | 88% (15/17) | 2 |
| Hinglish | 95% (19/20) | 95% (19/20) | 95% (19/20) | 0 |
| Kannada | 44% (4/9) | 56% (5/9) | 56% (5/9) | 0 |
| Tamil | 88% (7/8) | 88% (7/8) | 50% (4/8) | 2 |
| **All** | **85%** | **85%** | **80%** | 4 |

Latency per answer: STT median 1376 ms, p90 1748 ms · extraction median 0.5 ms, p90 0.9 ms.

## STT: local Whisper large-v3 (GPU) · extraction: Groq LLM

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 94% (16/17) | 88% (15/17) | 88% (15/17) | 3 |
| Hinglish | 85% (17/20) | 90% (18/20) | 90% (18/20) | 0 |
| Kannada | 67% (6/9) | 67% (6/9) | 67% (6/9) | 5 |
| Tamil | 88% (7/8) | 75% (6/8) | 88% (7/8) | 3 |
| **All** | **85%** | **83%** | **85%** | 11 |

Latency per answer: STT median 1376 ms, p90 1748 ms · extraction median 833.0 ms, p90 1135.0 ms.

## STT: ElevenLabs Scribe · extraction: rules (no key)

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 100% (17/17) | 100% (17/17) | 100% (17/17) | 0 |
| Hinglish | 100% (20/20) | 100% (20/20) | 100% (20/20) | 0 |
| Kannada | 100% (9/9) | 100% (9/9) | 100% (9/9) | 0 |
| Tamil | 88% (7/8) | 88% (7/8) | 88% (7/8) | 0 |
| **All** | **98%** | **98%** | **98%** | 0 |

Latency per answer: STT median 666 ms, p90 896 ms · extraction median 0.5 ms, p90 1.1 ms.

## STT: ElevenLabs Scribe · extraction: Groq LLM

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 100% (17/17) | 100% (17/17) | 100% (17/17) | 0 |
| Hinglish | 100% (20/20) | 95% (19/20) | 95% (19/20) | 0 |
| Kannada | 89% (8/9) | 89% (8/9) | 89% (8/9) | 3 |
| Tamil | 100% (8/8) | 100% (8/8) | 100% (8/8) | 0 |
| **All** | **98%** | **96%** | **96%** | 3 |

Latency per answer: STT median 666 ms, p90 896 ms · extraction median 819.0 ms, p90 1084.0 ms.

## STT: Groq Whisper · extraction: rules (no key)

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 100% (17/17) | 94% (16/17) | 88% (15/17) | 2 |
| Hinglish | 90% (18/20) | 90% (18/20) | 90% (18/20) | 2 |
| Kannada | 44% (4/9) | 33% (3/9) | 56% (5/9) | 1 |
| Tamil | 88% (7/8) | 88% (7/8) | 50% (4/8) | 2 |
| **All** | **85%** | **81%** | **78%** | 7 |

Latency per answer: STT median 317 ms, p90 403 ms · extraction median 0.5 ms, p90 0.9 ms.

## Caveats

- GPU row: large-v3 on cuda, beam 1, through the team tunnel (network time included).
- Gemini is scored on the reference row only: it answered 503 (overloaded) on about half its calls. Claude is not run (no key in the eval). Gemini audio STT and Sarvam are not run.
- The clips are neural TTS voices with mixed-in noise, not field recordings. Real voices will score lower. Team recordings go in `eval/audio/team/` (see `eval/README.md`).
- Fields below 0.6 confidence are not counted as filled: the app shows them amber and re-asks.
