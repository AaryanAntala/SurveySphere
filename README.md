# SurveySphere

**The conversation fills the form.** In India's field surveys (health, welfare, research), the interviewer stops typing. They talk with the respondent in any Indian language, and SurveySphere listens and fills the questionnaire live. Every answer keeps the respondent's exact words and an audio clip as evidence. Missing or contradictory answers are checked before the interviewer leaves the house.

Scaler × Wispr Flow *India Runs on Voice* hackathon, Round 2. Theme: **Healthcare access**.

## Try it in one minute (no keys needed)

```bash
docker compose up --build
```

Open **http://localhost:3000**:

- **Watch a demo** (no login): a scripted Hindi household-health interview plays through the real server pipeline. You'll see one answer fill several fields, a contradiction caught, the interviewer saying "बस, खत्म करो" (that's it, finish) to open the review, "हाँ" (yes) to confirm, and the CSV at the end.
- **Create an account** to build your own forms. Every new account starts with a copy of the sample health survey.

No API key is needed: without keys the app uses its built-in rule extractor and Chrome's speech recognition. The built-in extractor is tuned to the sample survey; on your own forms it fills choices, multiple choice and yes/no, and an LLM key fills the rest. To use the cloud models, copy `.env.example` to `.env` and add any of the keys. Every key is optional. Settings (the gear icon) shows which providers are live.

## What you can do

1. **Build a form** like Google Forms: type a question in one bar and the answer type is guessed from the wording (how many → number, do you… → yes/no, when → date). Short and long text, whole numbers and decimals, single and multiple choice, yes/no, dates and voice-note questions. Or describe the survey in a sentence and get an AI draft to edit.
2. **Run an interview:** pick the language (or let it be detected), enter interviewer and respondent, tick consent, and choose **who asks** (you, or **the app reads each question aloud** in the respondent's language and listens) and **when it fills** (live, or **after the interview** from the recording). Then tap the mic once and talk.
   - A **conversation log** shows who said what (Interviewer / Respondent), in their own words and script, with ▶ to replay each part. A wrongly labelled line flips with one tap.
   - The form fills in beside it. Each value quotes the words it came from.
   - **No interruptions while recording.** When the interviewer taps Finish, a "Before you finish" screen reads out what's missing or contradictory: **Continue interview** or **Finish anyway**.
   - Any question can be read aloud in the respondent's language.
3. **See the responses:** the dashboard shows interviews per day, completion, languages spoken and interviewers, plus every form with its response count. Each response shows its answers, the conversation and the clips.
4. **Download everything:** a CSV (one row per interview: the value in the form's language, the exact words, a clip link per question), or a ZIP with the CSV, every conversation and every audio clip.

## What runs where

| Step | Providers, in order (each skipped if not configured or slow, then the next) |
|---|---|
| Speech to text | **ElevenLabs Scribe** (speaker labels + language detection) → team GPU Whisper large-v3 → Sarvam → Groq Whisper → Gemini → browser speech recognition |
| Filling the form | Claude → Groq → Gemini → built-in rules (no key) |
| Reading questions aloud | Sarvam Bulbul (native voices, Indian languages) → ElevenLabs v3 (70+ languages) → browser voice |

The AI only listens and extracts. **Validation, contradictions and skip logic are plain code** driven by the form. Each AI value must quote words that really appear in the transcript, or it's dropped. Values are stored in the form's language (choice codes, digits, `YYYY-MM-DD`); free-text answers keep the original words and add a translation.

## Accuracy

40 test answers (Hindi, Hinglish, Kannada, Tamil) × 3 noise levels, from [`eval/results.md`](eval/results.md). Field accuracy is the share of expected fields filled with the right value; wrong fills are values the answer didn't contain.

| Speech to text → form filling | Clean | Noisy (10 dB) | Very noisy (3 dB) | Wrong fills | Speech-to-text time |
|---|---:|---:|---:|---:|---:|
| ElevenLabs Scribe → built-in rules | 98% | 98% | 98% | 0 | 0.7 s median |
| Team GPU Whisper large-v3 → built-in rules | 83% | 83% | 78% | 4 | 1.4 s median |
| Groq Whisper → built-in rules | 83% | 80% | 76% | 7 | 0.3 s median |
| Exact transcript → Gemini | 100% | 100% | 100% | 0 | — |
| Exact transcript → built-in rules (no key at all) | 94% | 94% | 94% | 0 | — |

The test voices are synthetic, so real field recordings will score lower. Low-confidence values aren't counted as filled: the app re-asks.

## Privacy

- **Accounts:** each user sees only their own forms, responses and audio. Passwords are scrypt-hashed; logins use an httpOnly cookie.
- **Consent first:** nothing is recorded until the respondent agrees, and an interview can be deleted with all its audio if they withdraw consent.
- **No respondent data in logs:** server logs hold ids, provider names and timings only. Paid AI calls are rate-limited.

## Deploy

Live at **https://16-4-158-202.sslip.io**: the same Docker image on an AWS server in Mumbai, close to field teams and to the speech providers. Every green push to `main` redeploys it (see the `deploy` job in `.github/workflows/ci.yml`). API keys are kept in AWS Parameter Store, never in the repo.

## Repo map

| Path | What |
|---|---|
| `web/` | React app: dashboard, form builder, interview, responses |
| `server/` | Accounts, forms, sessions, speech-to-text and LLM chains, rules engine, exports (`npm --prefix server test`) |
| `survey/` | The sample questionnaire and the demo script |
| `gpu-stt/` | Optional local Whisper service (`docker compose --profile gpu up`) |
| `eval/` | Test set and accuracy harness |
| `deck/` | Pitch deck |
| `docs/` | Architecture |

Team Badmosi: Aaryan Antala, Kanav Bhardwaj, Nirbhay Sharma.
