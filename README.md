<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/banner-dark.svg">
  <img src="docs/assets/banner.svg" alt="SurveySphere. Talk to the respondent. The form fills itself, in any Indian language, with their voice as proof." width="100%">
</picture>

[![CI](https://img.shields.io/github/actions/workflow/status/AaryanAntala/SurveySphere/ci.yml?branch=main&label=CI)](https://github.com/AaryanAntala/SurveySphere/actions/workflows/ci.yml)
[![Live demo](https://img.shields.io/badge/live_demo-try_it-ff5a4e)](https://13-235-169-251.sslip.io/demo)
[![Indian languages](https://img.shields.io/badge/Indian_languages-15_%2B_Hinglish-94610f)](web/src/lib/languages.ts)
[![Tests](https://img.shields.io/badge/tests-133_passing-1f7a4d)](#tests)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Node.js](https://img.shields.io/badge/Node.js_24-5FA04E?logo=nodedotjs&logoColor=white)

SurveySphere is a web app for field interviewers. The interviewer talks with the respondent in Hindi, Tamil, Bengali or any of 15 Indian languages, or in Hinglish, and the questionnaire fills itself from the conversation. Every answer keeps the respondent's exact words and their voice clip, so a supervisor can check it from the desk. It runs in the phone's browser, starts with no API keys, and every speech and AI service has a backup that needs no key. Built for the Scaler x Wispr Flow *India Runs on Voice* hackathon, theme Public infrastructure and civic services.

**[Try the live demo](https://13-235-169-251.sslip.io/demo)**, no account needed. Or log in as `Aaryan` / `demo123` to see the forms, responses and dashboard.

<p align="center">
  <img src="docs/assets/demo.gif" width="800" alt="The live demo at 3x speed: a Hindi ration-check interview plays, the form fills with the respondent's quoted Hindi words, the app flags a contradiction, the interviewer settles it by voice, and the interview is saved with 13 of 13 answers.">
</p>
<p align="center"><sub>The live <code>/demo</code>, sped up about 3x: a Hindi ration (PDS) check, the form filling with quoted words, a contradiction settled by voice, then the save.</sub></p>

## Contents

- [The problem](#the-problem)
- [What it does, step by step](#what-it-does-step-by-step)
- [Works with your tools](#works-with-your-tools)
- [How it works](#how-it-works)
- [Fallbacks](#fallbacks)
- [Security and privacy](#security-and-privacy)
- [Accuracy](#accuracy)
- [Budget and hardware](#budget-and-hardware)
- [Run it locally](#run-it-locally)
- [Tests](#tests)
- [Project structure](#project-structure)
- [Team](#team)
- [Licence](#licence)

## The problem

Field interviewers at survey agencies, NGOs, research projects and government programmes (ration checks, ASHA and anganwadi health visits, census) type every answer by hand. The agency that runs the survey pays for it.

- Typing is slow. A World Bank field trial measured 80 minutes per household interview across 1,840 households.
- India has 121 languages (Census 2011), but a form is written in one, so the interviewer translates on the spot.
- Interviews get faked. In South Africa's national panel survey, 1 in 10 interviewers faked interviews (World Bank, 2014).
- Survey answers are personal data under India's DPDP Act, with fines up to ₹250 crore.
- In Jharkhand, about 20% of the ration value families were owed never reached them (India Policy Forum, 2021). Only a survey with proof shows where it went missing.

<details>
<summary>Who uses it</summary>

| | What they survey |
|---|---|
| NGOs and field programmes | Baselines, beneficiary follow-ups, impact studies |
| Government departments | Household and welfare surveys, ration (PDS) and scheme checks |
| Hospitals and health workers | Patient intake, ASHA home visits, community health surveys |
| Colleges and schools | Student, parent and alumni surveys, campus studies |
| Students, PhD and research scholars | Field interviews and questionnaires with consent and recordings |
| Market and social research teams | Interviews across states and languages |

</details>

## What it does, step by step

<table>
<tr>
<td width="25%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screens/04-templates-dark.png"><img src="docs/assets/screens/04-templates-light.png" alt="Templates sheet showing the pregnancy check-up (ANC) and anganwadi templates"></picture></td>
<td width="25%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screens/01-conversation-dark.png"><img src="docs/assets/screens/01-conversation-light.png" alt="Demo interview partway through: live Hindi transcript with English glosses above the form"></picture></td>
<td width="25%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screens/02-review-dark.png"><img src="docs/assets/screens/02-review-light.png" alt="Filled form where each value quotes the Hindi words it came from, with one conflicting answer flagged"></picture></td>
<td width="25%"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/assets/screens/03-forms-dark.png"><img src="docs/assets/screens/03-forms-light.png" alt="Forms list with interview, share link and edit buttons on each form"></picture></td>
</tr>
<tr>
<td><sub>Step 1. Pick a form: templates, including 5 government ones</sub></td>
<td><sub>Step 3. Talk: a live Hindi transcript with English glosses</sub></td>
<td><sub>Step 4. Proof: each value quotes its words, and a conflict is flagged</sub></td>
<td><sub>Forms list with interview, share link and edit buttons</sub></td>
</tr>
</table>

1. **Pick a form.** Build one by speaking or typing, start from a template, or share a form by link so anyone can give their own interview (the respondent must enter a name). The templates include 5 government ones: pregnancy check-up (ANC), anganwadi child growth, household tap water, MGNREGA worker verification and self-help group (SHG).
2. **Consent first.** The consent line, in English or Hindi, names every service the voice goes to (Sarvam, ElevenLabs, Groq, Gemini, Claude). It tells the respondent they can stop at any time, and that the recording and answers are then deleted.
3. **Talk.** The interviewer and respondent speak in any of the 15 Indian languages or Hinglish, and the form fills live from the conversation. In "The app asks" mode, the app reads each question aloud in the respondent's language.
4. **Every answer keeps its proof.** Each answer stores the respondent's voice clip and exact words. A value must quote words that were actually said, or the server drops it. Plain code checks for contradictions, and unsure answers ("pata nahi, shayad") stay blank and get asked again.
5. **Read-back, then "haan" to save.** The app reads the key answers back and the respondent confirms by voice. Hands-free commands work in 9 languages ("bas, khatam karo" finishes the interview).
6. **Back-check.** Every saved interview is marked OK or Back-check, with the reasons: the respondent barely spoke, answers came from the interviewer's words, answers came too fast, answers were typed with no clip, or speaker labels were changed by hand.
7. **Export and review.** Download a CSV that opens in Excel or Google Sheets with Indian scripts intact, JSON, or a ZIP with one audio clip per answer. There is an analytics dashboard, a profile with interviewer defaults, dark mode, and an accessibility audit with axe against WCAG 2.2 AA.

In review in PR #125: voice cues (tones, vibration, captions and screen-reader announcements), offline recording that syncs later, and a "via backup" chip when a fallback provider answered.

<details>
<summary>Every feature, in detail</summary>

**Build a form**
- Type questions like in Google Forms. The answer type is guessed from the wording (how many: number, do you: yes/no, when: date).
- Or describe the survey in a sentence, by typing or speaking, and get a draft to edit.
- Or start from a template: household amenities (NFHS-style), ASHA newborn home visit, ration (PDS) entitlement check, a research interview with consent, and the 5 government templates above.

**Run the interview**
- Pick the respondent's language, record consent, tap the mic once and talk.
- Who asks: the interviewer, or the app, which reads each question aloud in the respondent's language, listens, and moves on once the answer is in.
- When it fills: live while you talk, or after the interview from the full recording.
- Answers in any language are stored in the form's language. Each value quotes the words it came from, with ▶ to replay that clip.
- Before finishing, the app lists what's missing or contradictory, so it can be asked while you're still with the respondent.
- Hands-free finish: when the app asks, it re-asks missing, contradictory or unsure answers aloud in the respondent's language, reads back the key answers and asks "sahi hai?". "Haan" saves. Saying a correction fixes that field.
- Voice commands (next, finish, undo, confirm) work in Hindi, English, Tamil, Telugu, Bengali, Marathi, Kannada, Gujarati and Punjabi. The screen shows what you can say.
- "Pata nahi", "shayad" and "not sure" leave the answer blank so it gets asked again, never guessed.

**Review and share**
- Each response shows the full conversation (who said what, in their own script, with translations), the filled form and every clip.
- Interview check: every response is marked OK or Back-check from its own recording, with the reasons listed above. Plain code, no AI. Survey agencies re-visit 10-20% of respondents to catch made-up interviews. This checks every interview from the desk.
- Analytics: interviews per day, completion, languages spoken and interviewer stats.
- Export a CSV (one row per interview, with the exact words and a clip link per answer) or a ZIP with every conversation and audio clip.

</details>

## Works with your tools

SurveySphere moves data out by export and share link. It does not sync live into other survey systems.

- **Spreadsheets and dashboards.** The CSV opens in Excel and Google Sheets with Indian scripts intact, and loads into Power BI or any survey system. JSON is there for your own scripts.
- **Audio archive.** The ZIP holds every conversation and one audio clip per answer.
- **Share links.** Send a form link on WhatsApp, and the respondent gives their own interview.
- **Speech and AI providers.** Sarvam (Saaras speech-to-text, Bulbul voices), ElevenLabs (Scribe speech-to-text, voices), Groq Whisper, Google Gemini, and Anthropic Claude for form filling. Each one is optional.
- **Self-hosted speech.** Optional Whisper on your own GPU ([`gpu-stt/`](gpu-stt)) for data that must stay in-house.

## How it works

The AI listens and suggests. Validation, contradictions and skip logic are plain code driven by the form. Every AI-filled value must quote words that appear in the transcript, or the server drops it.

**System.** One Docker container serves the web app and the API.

```mermaid
flowchart LR
  subgraph Phone["Interviewer's phone, Chrome"]
    UI["React web app<br/>mic, live form, read-back"]
    BR["Browser speech recognition<br/>and speechSynthesis"]
  end
  subgraph Server["Node and Express server"]
    API["API routes<br/>login, rate limits"]
    STT["Speech-to-text chain"]
    FILL["Form-filling chain"]
    TTS["Text-to-speech chain"]
    RULES["Rules engine<br/>evidence check, contradictions,<br/>skip logic, Back-check"]
    DB[("SQLite<br/>forms, answers, logs")]
    CLIPS[("Audio clips<br/>/data volume")]
  end
  subgraph Providers["Speech and AI providers"]
    SARVAM["Sarvam<br/>Saaras, Bulbul"]
    ELEVEN["ElevenLabs<br/>Scribe, voices"]
    GPU["Self-hosted Whisper<br/>optional GPU box"]
    GEMINI["Google Gemini"]
    GROQ["Groq<br/>Whisper, LLMs"]
    CLAUDE["Anthropic Claude<br/>claude-haiku-5-5"]
  end
  UI -- "audio clip per answer" --> API
  API --> STT
  API --> FILL
  API --> TTS
  STT --> SARVAM & ELEVEN & GPU & GEMINI & GROQ
  FILL --> CLAUDE & GROQ & GEMINI
  TTS --> SARVAM & ELEVEN
  FILL --> RULES
  RULES --> DB
  API --> CLIPS
  UI -. "no key, or every provider failed" .-> BR
```

**One answer, from voice to saved value.**

```mermaid
sequenceDiagram
  autonumber
  actor R as Respondent
  participant P as Phone app
  participant S as Server
  participant T as Speech-to-text chain
  participant L as Form-filling chain
  R->>P: Speaks an answer in their language
  P->>S: Audio clip of the answer
  S->>T: Transcribe, Sarvam first
  T-->>S: Exact words
  Note over S: Mask Aadhaar, PAN and phone numbers (in review, PR 128)
  S->>L: Words and the questionnaire
  L-->>S: Suggested values, each with the words it quotes
  Note over S: Evidence check drops any value whose quote was not said
  Note over S: Rules check types, ranges, contradictions and skip logic. Unsure answers stay blank
  S->>S: Save the voice clip with the answer
  S-->>P: The form updates live
  P-->>R: Read-back at the end, "haan" saves
  Note over S: Back-check scores the whole interview when it is saved
```

**The fallback ladder.** Each service tries providers top to bottom and skips one that has no key, fails, or misses its timeout. The last step of every ladder needs no AI key.

```mermaid
flowchart LR
  subgraph STT["Speech to text, Indian languages"]
    direction TB
    s1["Sarvam Saaras"] --> s2["ElevenLabs Scribe"] --> s3["Self-hosted Whisper"] --> s4["Google Gemini"] --> s5["Groq Whisper"] --> s6["Browser speech recognition<br/>no key"]
  end
  subgraph FILL["Form filling"]
    direction TB
    f1["Claude claude-haiku-5-5"] --> f2["Groq"] --> f3["Google Gemini"] --> f4["Built-in rule extractor<br/>no key"]
  end
  subgraph VOICE["Speaking questions"]
    direction TB
    v1["Sarvam Bulbul"] --> v2["ElevenLabs"] --> v3["Browser speechSynthesis<br/>no key"]
  end
```

<details>
<summary>Architecture notes</summary>

- The browser cuts audio at pauses and sends each piece as a turn (an Opus clip, or the browser's own transcript when there is no speech-to-text key).
- One multi-stage Dockerfile builds `web/` and copies it into the server image. `docker-compose.yml` runs one service on port 3000 with a volume at `/data`.
- With no key at all the app still starts. `/api/health` reports which providers are off, and Settings shows "Key not set".
- More in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

</details>

## Fallbacks

Every chain ends with something that works with no AI key. Each provider has its own timeout.

| Service | Order |
|---|---|
| Speech to text, Indian languages | Sarvam → ElevenLabs Scribe → self-hosted Whisper → Gemini → Groq Whisper → the browser's speech recognition |
| Speech to text, English | Sarvam → ElevenLabs Scribe → self-hosted Whisper → Groq Whisper → Gemini → browser |
| Speech to text, other languages | ElevenLabs Scribe → self-hosted Whisper → Groq Whisper → Gemini → browser |
| Form filling | Claude (claude-haiku-5-5) → Groq → Gemini → keyless rule extractor ([`server/src/extract/rules.ts`](server/src/extract/rules.ts)) |
| Speaking questions | Sarvam Bulbul → ElevenLabs → the browser's speechSynthesis |

The speech-to-text order is in `chainFor` in [`server/src/stt/index.ts`](server/src/stt/index.ts). Every failure case is in [`docs/FALLBACKS.md`](docs/FALLBACKS.md).

## Security and privacy

- Passwords are hashed with scrypt. Sessions use an httpOnly cookie.
- Rate limits per user and per IP guard the paid calls ([`server/src/ratelimit.ts`](server/src/ratelimit.ts)).
- Each account sees only its own forms, responses and audio. The shared demo account cannot change its name or password.
- API keys live only on the server, in a git-ignored `.env` (in AWS SSM Parameter Store on the live server). The browser never receives them.
- The evidence check guards against made-up and injected answers: the server keeps a value only if its quoted words appear in the transcript.
- Speaker relabels are recorded as an audit trail, and Back-check reads them.
- Nothing is recorded before consent. Withdrawing deletes the interview and every clip.
- Server logs hold ids, provider names and timings, never respondent answers.
- In review (PR #128): Aadhaar, PAN and phone numbers are masked before the text reaches the form-filling model.

Details in [`SECURITY.md`](SECURITY.md). The system prompts and how they resist prompt injection are in [`docs/PROMPTS.md`](docs/PROMPTS.md).

## Accuracy

Real human speech: Google FLEURS, 120 clips in 8 Indian languages, clean audio. Results in [`eval/real`](eval/real).

| Speech to text | Words wrong | Sentences with every number right | Median time per clip |
|---|---:|---:|---:|
| Sarvam Saaras v4 (first choice) | 25.1% (Hindi 16.1%) | 19 of 22 | 0.7 s |
| Gemini | 18.8% | 15 of 22 | 2.0 s |
| Groq Whisper | 62.4% | 5 of 22 | 0.7 s |

- Sarvam comes first because it keeps more numbers right and answers faster. Its word error is higher partly because it writes foreign names and loanwords in Latin script, and each one counts as wrong.
- Sarvam scored 118 of the 120 clips: its API refuses clips over 30 s, and the app then moves to the next provider. Its column comes from a second run after its key was topped up (PR #126).
- Live test of the real site: a full Hindi interview, 13 of 13 answers right on the first try, saved in 171 s.
- Synthetic voices: 98% of fields right in heavy noise.
- Not measured yet: noisy field audio for Sarvam and ElevenLabs.

<details>
<summary>Earlier tests: synthetic voices and spoken answers</summary>

Spoken answers in 11 Indian languages plus Hinglish: 24/24 filled correctly, and 12/12 transcripts in the right language and script. With the app asking the questions itself (Hindi, Tamil, Punjabi, Bengali, Gujarati): 20/20. See [`eval/voice`](eval/voice).

Text test set (40 answers in Hindi, Hinglish, Kannada and Tamil, at three noise levels), from [`eval/results.md`](eval/results.md):

| Speech to text → form filling | Clean | Noisy (10 dB) | Very noisy (3 dB) | Wrong fills |
|---|---:|---:|---:|---:|
| ElevenLabs Scribe → built-in rules | 98% | 98% | 98% | 0 |
| Groq Whisper → built-in rules | 83% | 80% | 76% | 7 |
| Exact transcript → Gemini | 100% | 100% | 100% | 0 |
| Exact transcript → built-in rules (no key at all) | 94% | 94% | 94% | 0 |

The test voices are synthetic, so real field recordings will score lower. Low-confidence values aren't counted as filled, and the app asks again.

</details>

## Budget and hardware

| | |
|---|---|
| Price | ₹1.10 a minute, about ₹11 per 10-minute interview |
| API cost, deck estimate | About ₹8 per 10-minute interview: Sarvam speech-to-text ₹3.7, ElevenLabs Scribe ₹3.9, Claude form filling ₹0.1, speaker labels ₹0.2, read-back voice ₹0.4 |
| API cost today | About ₹12, above the price. The after-interview transcript sends every turn to Sarvam again (about ₹3.7 more). Reusing the live text there brings it back to about ₹8. |
| No-key path | ₹0 in API fees: self-hosted Whisper, built-in rules, browser speech |
| Server | One small AWS EC2 server in Mumbai. Every green push to `main` deploys through GitHub Actions and AWS SSM. |

The costs are estimates from list prices read on 13 Dec 2026 (arithmetic in the comment on slide 11 of [`deck/pitch/surveysphere-pitch.tex`](deck/pitch/surveysphere-pitch.tex)), not a bill.

Hardware: any Android phone with Chrome and a microphone, since SurveySphere is a website. An earphone mic helps in noisy places. A GPU box for self-hosted Whisper is optional.

## Run it locally

No keys needed.

```bash
docker compose up --build
```

Open **http://localhost:3000**.

- **Watch a demo interview** (no account): a field worker checks a household's ration (PDS) entitlement in Hindi, played through the real pipeline with both voices and a live transcript. When the conversation ends, the form fills from all of it: one answer picks two problem categories, "pichhle hafte" (last week) becomes a date, "paanch kilo kam" becomes 5 kg short, the app flags that this contradicts "yes, full ration", the interviewer settles it by voice, and confirms by voice.
- **Create an account** to build your own forms. Every account starts with civic forms: the ration (PDS) check, a household health survey, an ASHA newborn visit and an NGO follow-up.

Every API key is optional. Without keys the app uses its built-in rule extractor and the browser's speech recognition, and Settings (gear icon) shows "Key not set" for each cloud provider. To use the cloud models, copy `.env.example` to `.env` and fill in any keys.

Self-hosted Whisper on a GPU: `docker compose --profile gpu up`.

## Tests

```bash
npm ci --prefix server
npm --prefix server test   # 133 tests, Node's built-in test runner through tsx
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) runs the server typecheck, these tests and the web build on every push and pull request. A second job starts the app with `docker compose` and no `.env`, the way a judge would, and checks that it answers. Accuracy harnesses live in [`eval/`](eval).

## Project structure

```
web/              React app: forms, builder, interview, responses, analytics
server/src/
  stt/            speech-to-text chain
  extract/        form-filling chain and the keyless rule extractor
  rules/          validation, contradictions, skip logic
  integrity.ts    Back-check
  sessions.ts     interview turns and the evidence check
  tts.ts          spoken questions
  store/          SQLite
survey/           sample questionnaires and the demo script
eval/             test sets and accuracy harnesses (eval/real: FLEURS)
gpu-stt/          optional self-hosted Whisper
deck/             pitch deck
docs/             architecture and design notes
```

## Team

Team Badmosi:

- Aaryan Antala, [AaryanAntala](https://github.com/AaryanAntala)
- Kanav Bhardwaj, [Paradox-73](https://github.com/Paradox-73)
- Nirbhay Sharma, [NirbhaySharma504](https://github.com/NirbhaySharma504)

## Licence

No licence chosen yet: the repository has no `LICENSE` file.
