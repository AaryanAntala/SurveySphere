# Survey Bol

**The conversation fills the form.** In India's field surveys (health, welfare, research), the interviewer stops typing. They talk with the respondent in any Indian language. Survey Bol listens and fills the questionnaire live. Every answer keeps the respondent's exact words and an audio clip as evidence, and missing or contradictory answers are flagged while the respondent is still there.

Scaler × Wispr Flow *India Runs on Voice* hackathon, Round 2. Theme: **Healthcare access**.

## Try it in one minute (no keys needed)

```bash
docker compose up --build
```

Open **http://localhost:3000**, then **Watch a demo interview**. A scripted Hindi household-health interview plays through the real server pipeline. You'll see:

- the form filling in as answers come
- one answer filling several fields
- a contradiction caught live
- a spoken "बस, खत्म करो" (that's it, finish) opening the review
- "हाँ" (yes) confirming
- a CSV download at the end

No API key is needed: without keys the app uses its built-in rule extractor and Chrome's speech recognition. Missing providers show "key not set" in Settings (the gear icon).

To use the cloud models, copy `.env.example` to `.env` and add any of the keys. Every key is optional.

## How an interview works

1. **Start:** pick the respondent's language (100+ in the list), tick consent, and tap the mic once.
2. **Interview:** just talk.
   - The app cuts the audio at natural pauses and fills whichever questions each answer covers.
   - Every value shows the respondent's own words, with ▶ to replay them.
   - An "Ask next" line suggests the next unanswered question.
   - Unsure values turn amber, and contradictions (e.g. "6 people but 7 children") turn red and are spoken aloud.
   - Tap any value to correct it by hand.
3. **Review:** problems first, then confirm by voice ("haan") or tap.
4. **Done:** one row per interview, as research-ready CSV (codes, evidence, clip links).

## What runs where

| Step | Providers, in order (each skipped if not configured, 4–8 s timeout, then the next) |
|---|---|
| Speech to text | Team GPU Whisper large-v3 → ElevenLabs Scribe → Sarvam → Groq Whisper → Gemini → browser speech recognition |
| Filling the form | Claude → Groq → Gemini → built-in rules (no key) |
| Spoken prompts | ElevenLabs → Sarvam → browser voice |

The AI only extracts. **Validation, contradictions and skip logic are plain code** driven by the survey file (`survey/health_household_v1.json`). Each AI value must quote words that really appear in the transcript, otherwise it's dropped.

## Accuracy so far

40 test answers (Hindi, Hinglish, Kannada, Tamil) × 3 noise levels, from `eval/results.md`. Field accuracy is the share of expected fields filled with the right value.

| Speech to text | Clean | Noisy (10 dB) | Very noisy (3 dB) |
|---|---:|---:|---:|
| Reference text, built-in rules | 94% | 94% | 94% |
| Team GPU Whisper large-v3, built-in rules | 85% | 85% | 80% |

The test voices are synthetic, so real field recordings will score lower. Low-confidence values aren't counted as filled: the app re-asks.

## Deploy

[`render.yaml`](render.yaml) is a Render blueprint (New → Blueprint → this repo). It uses the same Docker image as above. Fill in the secret keys when Render asks.

## Repo map

| Path | What |
|---|---|
| `web/` | React app (Start, Interview, Review, Done) |
| `server/` | API, speech-to-text and LLM chains, rules engine, export (`npm --prefix server test`) |
| `survey/` | The questionnaire and the demo script |
| `gpu-stt/` | Optional local Whisper service (`docker compose --profile gpu up`) |
| `eval/` | Test set and accuracy harness |
| `deck/` | Pitch deck |
| `docs/` | Plan, architecture and API contract, design, UX brief |

Team Badmosi: Aaryan Antala, Kanav Bhardwaj, Nirbhay Sharma.
