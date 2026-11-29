# Eval results

Generated 2026-11-29 18:21 UTC by `eval/run.mts` on 40 answers x 3 noise levels (`eval/testset.json`).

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

Latency per answer: STT median 0 ms, p90 0 ms · extraction median 0.7 ms, p90 5.3 ms.

## STT: reference text · extraction: Groq LLM

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | — | — | — | 0 |
| Hinglish | — | — | — | 0 |
| Kannada | — | — | — | 0 |
| Tamil | — | — | 100% (2/2) | 0 |
| **All** | **—** | **—** | **100%** | 0 |

Latency per answer: STT median 0 ms, p90 0 ms · extraction median 1776.0 ms, p90 1776.0 ms.

119 answers left out: the extractor failed 3 times (rate limit or timeout).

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
| Kannada | 33% (3/9) | 44% (4/9) | 44% (4/9) | 0 |
| Tamil | 88% (7/8) | 88% (7/8) | 50% (4/8) | 2 |
| **All** | **83%** | **83%** | **78%** | 4 |

Latency per answer: STT median 1376 ms, p90 1748 ms · extraction median 3.7 ms, p90 10.6 ms.

## STT: ElevenLabs Scribe · extraction: rules (no key)

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 100% (17/17) | 100% (17/17) | 100% (17/17) | 0 |
| Hinglish | 100% (20/20) | 100% (20/20) | 100% (20/20) | 0 |
| Kannada | 100% (9/9) | 100% (9/9) | 100% (9/9) | 0 |
| Tamil | 88% (7/8) | 88% (7/8) | 88% (7/8) | 0 |
| **All** | **98%** | **98%** | **98%** | 0 |

Latency per answer: STT median 666 ms, p90 896 ms · extraction median 1.7 ms, p90 2.4 ms.

## STT: Groq Whisper · extraction: rules (no key)

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 100% (17/17) | 94% (16/17) | 88% (15/17) | 2 |
| Hinglish | 90% (18/20) | 90% (18/20) | 90% (18/20) | 2 |
| Kannada | 33% (3/9) | 22% (2/9) | 44% (4/9) | 1 |
| Tamil | 88% (7/8) | 88% (7/8) | 50% (4/8) | 2 |
| **All** | **83%** | **80%** | **76%** | 7 |

Latency per answer: STT median 317 ms, p90 403 ms · extraction median 1.5 ms, p90 2.1 ms.

## Caveats

- GPU row: large-v3 on cuda, beam 1, through the team tunnel (network time included).
- LLMs (Groq, Gemini) are scored on the reference row only, with the v2 prompt (speakers + translations): Groq’s free tier allows 8k tokens a minute. With the v1 prompt, ElevenLabs → Groq scored 98 / 96 / 96% (#68). Claude is not run (no key in the eval). Gemini audio STT and Sarvam are not run.
- The clips are neural TTS voices with mixed-in noise, not field recordings. Real voices will score lower. Team recordings go in `eval/audio/team/` (see `eval/README.md`).
- Fields below 0.6 confidence are not counted as filled: the app shows them amber and re-asks.
