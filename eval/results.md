# Eval results

Generated 2026-11-29 13:53 UTC by `eval/run.mts` on 40 answers x 3 noise levels (`eval/testset.json`).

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

Latency per answer: STT median 0 ms, p90 0 ms · extraction median 0.6 ms.

## STT: local Whisper large-v3 (GPU) · extraction: rules (no key)

| Language | clean | noise 10 dB | noise 3 dB | Wrong fills |
|---|---:|---:|---:|---:|
| Hindi | 94% (16/17) | 88% (15/17) | 88% (15/17) | 2 |
| Hinglish | 95% (19/20) | 95% (19/20) | 95% (19/20) | 0 |
| Kannada | 44% (4/9) | 56% (5/9) | 56% (5/9) | 0 |
| Tamil | 88% (7/8) | 88% (7/8) | 50% (4/8) | 2 |
| **All** | **85%** | **85%** | **80%** | 4 |

Latency per answer: STT median 1376 ms, p90 1748 ms · extraction median 0.5 ms.

## Caveats

- GPU row: large-v3 on cuda, beam 1, through the team tunnel (network time included).
- The clips are neural TTS voices with mixed-in noise, not field recordings. Real voices will score lower. Team recordings go in `eval/audio/team/` (see `eval/README.md`).
- Fields below 0.6 confidence are not counted as filled: the app shows them amber and re-asks.
