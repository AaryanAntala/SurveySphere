# SurveySphere

**Talk with the respondent. The form fills itself.**

India runs on surveys: household health checks, welfare and ration audits, NGO baselines, campus studies, PhD fieldwork. Most of them are still read off paper or a phone screen and typed in by hand, in a language the respondent may not speak. SurveySphere lets the interviewer simply have the conversation, in any Indian language, while the questionnaire fills in live. Every answer keeps the respondent's exact words and an audio clip as proof.

Built for the Scaler × Wispr Flow *India Runs on Voice* hackathon, theme **Public infrastructure and civic services**: the data that public services are planned on, collected faster, in people's own languages, and with evidence a reviewer can check.

## Who it's for

| | What they survey |
|---|---|
| **NGOs and field programmes** | Baselines, beneficiary follow-ups, impact studies |
| **Government departments** | Household and welfare surveys, ration (PDS) and scheme checks |
| **Hospitals and health workers** | Patient intake, ASHA home visits, community health surveys |
| **Colleges and schools** | Student, parent and alumni surveys, campus studies |
| **Students, PhD and research scholars** | Field interviews and questionnaires with consent and recordings |
| **Market and social research teams** | Interviews across states and languages |

## Run it (no keys needed)

```bash
docker compose up --build
```

Open **http://localhost:3000**.

- **Watch a demo interview** (no account): a field worker checks a household's ration (PDS) entitlement in Hindi, played through the real pipeline with both voices and a live transcript. When the conversation ends, the form fills from all of it: one answer picks two problem categories, "pichhle hafte" (last week) becomes a date, "paanch kilo kam" becomes 5 kg short, the app flags that this contradicts "yes, full ration", the interviewer settles it by voice, and confirms by voice.
- **Create an account** to build your own forms. Every account starts with civic forms: the ration (PDS) check, a household health survey, an ASHA newborn visit and an NGO follow-up.

Every API key is optional. Without keys the app uses its built-in rule extractor and the browser's speech recognition, and Settings (gear icon) shows "Key not set" for each cloud provider. To use the cloud models, copy `.env.example` to `.env` and fill in any keys.

## What it does

**Build a form**
- Type questions like in Google Forms; the answer type is guessed from the wording (how many → number, do you… → yes/no, when → date).
- Or describe the survey in a sentence, by typing or speaking, and get a draft to edit.
- Or start from a template: household amenities (NFHS-style), ASHA newborn home visit, ration (PDS) entitlement check, or a research interview with consent.

**Run the interview**
- Pick the respondent's language, record consent, tap the mic once and talk.
- **Who asks:** the interviewer, or the **app reads each question aloud in the respondent's language**, listens, and moves on once the answer is in.
- **When it fills:** live while you talk, or after the interview from the full recording.
- **No network:** the app opens offline with the forms it has seen. Start offers **Record offline**: consent is still required, the whole interview is saved on the phone (a reload loses nothing), and the outbox uploads it once the network is back. Each interview is uploaded once, even if the connection drops mid-upload, and the form fills from the recording as it does after the interview.
- Answers in any language are stored in the form's language; each value quotes the words it came from, with ▶ to replay that clip.
- Before finishing, the app lists what's missing or contradictory, so it can be asked while you're still with the respondent.
- **Hands-free finish:** when the app asks, it re-asks missing, contradictory or unsure answers aloud in the respondent's language, reads back the key answers and asks "sahi hai?". "Haan" saves; saying a correction fixes that field.
- Voice commands (next, finish, undo, confirm) work in Hindi, English, Tamil, Telugu, Bengali, Marathi, Kannada, Gujarati and Punjabi; the screen shows what you can say.
- "Pata nahi", "shayad" and "not sure" leave the answer blank so it gets asked again, never guessed.

**Review and share**
- Each response shows the full conversation (who said what, in their own script, with translations), the filled form and every clip.
- **Interview check:** every response is marked OK or Back-check from its own recording, with the reasons: the respondent barely spoke, answers came from the interviewer's own words, answers came too fast, answers were typed with nothing to replay, or speaker labels were changed by hand. Plain code, no AI. Survey agencies re-visit 10-20% of respondents to catch made-up interviews; this checks every interview from the desk.
- Analytics: interviews per day, completion, languages spoken and interviewer stats.
- Export a CSV (one row per interview, with the exact words and a clip link per answer) or a ZIP with every conversation and audio clip.

## How it works

| Step | Providers, tried in order (each skipped if not configured or slow) |
|---|---|
| Speech to text | **Sarvam Saaras** first for Indian languages, **ElevenLabs Scribe** otherwise → self-hosted Whisper (optional) → Gemini → Groq Whisper (Groq before Gemini for English and other languages) → browser speech |
| Filling the form | **Claude** → Groq → Gemini → built-in rules (no key) |
| Speaking questions | **Sarvam Bulbul** (native Indian voices) → ElevenLabs v3 (70+ languages) → browser voice |

The AI only listens and extracts. **Validation, contradictions and skip logic are plain code** driven by the form. Every AI-filled value must quote words that really appear in the transcript, or it is dropped.

## Accuracy

Spoken answers in 11 Indian languages plus Hinglish: **24/24 filled correctly**, 12/12 transcripts in the right language and script. With the app asking the questions itself (Hindi, Tamil, Punjabi, Bengali, Gujarati): **20/20**. See [`eval/voice`](eval/voice).

Text test set (40 answers in Hindi, Hinglish, Kannada and Tamil, at three noise levels), from [`eval/results.md`](eval/results.md):

| Speech to text → form filling | Clean | Noisy (10 dB) | Very noisy (3 dB) | Wrong fills |
|---|---:|---:|---:|---:|
| ElevenLabs Scribe → built-in rules | 98% | 98% | 98% | 0 |
| Groq Whisper → built-in rules | 83% | 80% | 76% | 7 |
| Exact transcript → Gemini | 100% | 100% | 100% | 0 |
| Exact transcript → built-in rules (no key at all) | 94% | 94% | 94% | 0 |

The test voices are synthetic, so real field recordings will score lower. Low-confidence values aren't counted as filled; the app asks again.

On real human speech (Google FLEURS, 15 read sentences × 8 Indian languages, 26 minutes), speech-to-text word error rate was 19% with Gemini (10–36% by language) and 62% with Groq Whisper; Sarvam and ElevenLabs Scribe, the app's first choices, were not measured because their keys lack the credits. This is read speech, not field interviews or Hinglish. See [`eval/real`](eval/real).

## Privacy

- **Consent first:** nothing is recorded until the respondent agrees, and an interview can be deleted with all its audio if they withdraw.
- **Your data stays yours:** each account sees only its own forms, responses and audio. Passwords are scrypt-hashed; sessions use an httpOnly cookie.
- **No respondent data in logs:** server logs hold ids, provider names and timings only. Paid AI calls are rate-limited.
- **Keys stay out of the code:** read only from the environment, never committed.

## Repo map

| Path | What |
|---|---|
| `web/` | React app: forms, builder, interview, responses, analytics |
| `server/` | Accounts, forms, sessions, speech and LLM chains, rules engine, exports (`npm --prefix server test`) |
| `survey/` | The sample questionnaire and the demo script |
| `eval/` | Test sets and accuracy harnesses |
| `gpu-stt/` | Optional self-hosted Whisper (`docker compose --profile gpu up`) |
| `deck/` | Pitch deck |
| `docs/` | Architecture |

Team Badmosi: Aaryan Antala, Kanav Bhardwaj, Nirbhay Sharma.
