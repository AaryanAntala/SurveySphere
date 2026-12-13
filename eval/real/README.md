# Real-speech check: Google FLEURS

Every other accuracy number in this repo uses synthetic voices (Microsoft Edge and Sarvam text-to-speech) reading sentences the team wrote. This folder measures the app's speech-to-text on recordings nobody on the team made: real people reading sentences from Google's FLEURS dataset.

Results: [`results.md`](results.md).

## What is measured

- **Word error rate (WER)** and **character error rate (CER)**: the edits (insertions, deletions, substitutions) needed to turn the transcript into the reference, divided by the length of the reference. Lower is better. Rates are pooled per cell: all errors over all reference words.
- Every provider the app uses that has a key in `.env`: Sarvam Saaras v4, ElevenLabs Scribe, Groq Whisper large-v3 and Gemini. The team GPU Whisper is left out. Each is called through the app's own code (`server/src/stt/index.ts`, `providers[].run`), with the same request fields the server sends, Opus audio like the browser records, and the language the interviewer would pick as the hint (`hi`, `ta`, …).
- Noise: each clip is also mixed with household or street sounds at 10 dB and 3 dB signal-to-noise, using the noise bed and mixer from `eval/make_testset.py`. Only the provider the app tries first for Indian languages gets the noisy clips (`chainFor`: Sarvam, or the next provider when Sarvam's key is refused).
- **Numbers kept**: on clips whose reference has digits, whether every number came back as digits with the same value.

Normalisation, the same on both sides: Unicode NFC, punctuation, symbols and zero-width joiners replaced by spaces, lowercase, repeated spaces collapsed. Numbers are left as written. If the reference has "1940" and the transcript has the year in words, that counts as errors.

## What it is not

- **Read speech.** FLEURS speakers read Wikipedia sentences aloud, mostly in quiet rooms. Survey answers are spontaneous, short, and recorded on a phone in a house or street.
- **Not Hinglish or code-mixed.** The references are written fully in each language's own script, including English loanwords. A provider that writes an English word in Latin script (Sarvam's `codemix` mode does this on purpose, Scribe sometimes) is counted wrong for it.
- **Harder vocabulary than a survey.** The sentences have place names, foreign names and technical terms. Survey answers are numbers, yes/no and a few known choices.
- **Small.** 15 clips per language. One clip moves a language's WER by several points.

So this is a check that the speech-to-text works on real human voices, not a forecast of field accuracy.

## Dataset

[Google FLEURS](https://huggingface.co/datasets/google/fleurs), test split, licence [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/). Conneau et al., "FLEURS: Few-shot Learning Evaluation of Universal Representations of Speech", 2022, [arXiv:2205.12446](https://arxiv.org/abs/2205.12446).

Languages: Hindi `hi_in`, Tamil `ta_in`, Bengali `bn_in`, Telugu `te_in`, Marathi `mr_in`, Kannada `kn_in`, Gujarati `gu_in`, Punjabi `pa_in`. For each, the recordings of the 15 lowest sentence ids in the test split, one recording per id (the lowest dataset row). FLEURS sentences are translations of each other, so most ids are the same sentence in every language.

[`clips.json`](clips.json) lists every clip: language, FLEURS sentence id, dataset row, length, speaker gender, noise type, and the reference transcript (`raw_transcription`, unchanged from FLEURS). The audio is not in git.

## What ran on 13 December 2026

- **Sarvam Saaras v4: not measured.** The key in `.env` gets HTTP 402 from Sarvam ("No credits available"). The live app gets the same error and falls through to the next provider, so until the key is topped up, Sarvam is not part of the app's speech-to-text either.
- **ElevenLabs Scribe: skipped** with `SKIP_STT=elevenlabs`. The key is on the free tier, with about 1,450 of its 10,000 monthly credits left. A 14-second clip cost 44 to 89 credits (the counter moved 89 after one or two test calls), so the 26 minutes here would need 4,900 to 9,800. With Sarvam out, Scribe is the provider the app uses first, so its credits were kept for the app.
- **Team GPU Whisper: not run.** Its `/health` answered 404.
- **The noise rows use Groq Whisper**, the next provider in `chainFor` order with a working key. That is not the provider the app would use with every key funded (Sarvam).
- **Gemini: 18.8% WER overall.** Its Tamil figure (36.0%) includes 2 clips (ids 1660 and 1666) where it wrote the sentence twice; the other 13 Tamil clips have 1% to 12% character errors.
- **Groq Whisper: 62.4% WER overall.** It writes the right script, but misspells many words by sound. Character error (26.6%) is much lower than word error because one wrong letter makes the whole word wrong.
- **Groq rate limits:** 14 call attempts got HTTP 429 (too many requests) during the run. Each clip succeeded on its second or third try, so no clip is missing.
- **Numbers:** 22 clips have digits in the reference. Gemini kept every number on 15, Groq on 5. Some references add digits nobody says, such as "இரண்டு (2)" ("two (2)"), so neither provider can reach 22.

## Rerun

Needs Python with numpy, ffmpeg on `PATH`, Node, and `npm install` done in `server/`. From the repo root:

```bash
python -I eval/real/fetch_fleurs.py ../fleurs-audio     # ~15 min: downloads 120 WAVs (~95 MB) outside the repo, writes clips.json
npx --prefix server tsx eval/real/run.mts ../fleurs-audio  # ~20 min: calls the providers, writes results.md
```

Prefix the second command with `SKIP_STT=elevenlabs` (comma-separated provider names) to leave providers out. Before the run, `run.mts` sends one clip to each provider; a provider whose key is refused (HTTP 401, 402 or 403) is left out and named in `results.md`. It reads the keys from `.env` and never prints them. Transcripts are cached in `eval/real/out/` (git-ignored), so a rerun only calls the providers for clips that failed or are new. Delete `eval/real/out/<provider>.json` to re-run a provider. Groq and Gemini calls are spaced out to stay under their free-tier rate limits.

Cost per full run: 25.7 minutes of audio per provider on clean audio, and three times that (77 minutes) for the first-choice provider (clean, 10 dB, 3 dB). Groq is paced at 20 requests a minute, so a full run takes about 20 minutes.
