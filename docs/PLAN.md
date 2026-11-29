# Survey Bol: build plan

**What we're building:** field interviewers stop typing. They talk with the respondent in any Indian language. The conversation fills the survey form, with the exact quoted words and an audio clip kept as evidence for every answer.

**Hard deadline:** 30 Nov 2026, 11:59 pm IST. **Our deadline:** submitted by **30 Nov, 6:00 pm**, so we have time to fix anything the automatic check bounces back.

**Team:**
- **Aaryan:** frontend, design, deploy, submission
- **Nirbhay:** backend, AI pipeline, deck
- **Kanav:** GPU work, evaluation, voice quality, demo video

Each person's Claude Code works from GitHub issues (see `CLAUDE.md`).

---

## 1. Deliverables (from the dashboard)

| # | Deliverable | Owner | Done when |
|---|---|---|---|
| 1 | **Code on GitHub** | Aaryan (repo), everyone (code) | Public repo. `docker compose up` with **no `.env`** shows the main screen on `http://localhost:3000`. `.env.example` lists every variable. 300+ lines of our own code. |
| 2 | **YouTube demo** | Kanav (record and edit), Aaryan (upload) | Public or unlisted, **≤ 3:00**, showing the product working by voice, end to end. |
| 3 | **Pitch deck PDF** | Nirbhay | ≤ 30 pages, ≤ 10 MB. **Text-first:** only the text is read, not images. Covers the problem and solution, users and market size, dependencies and their cost and outage risk, and the launch plan. |
| 4 | **Live link** (optional bonus) | Aaryan | Public HTTPS URL running the same build. The mic works on Android Chrome. |

## 2. Scope

### In: the Round 2 prototype
1. **Questionnaire:** a preloaded household health survey (`survey/health_household_v1.json`, 12 questions, English and Hindi labels).
2. **Consent:** a consent screen comes before any recording.
3. **One-tap continuous listening:** Start → the mic stays on, and the client cuts audio at natural pauses into turns (UX brief v2). Pause and Finish. Opus audio with noise suppression.
4. **Speech-to-text chain:** team GPU Whisper (`LOCAL_STT_URL`, tried first) → ElevenLabs Scribe → Sarvam Saaras → Groq Whisper → Gemini → browser Web Speech (needs no key).
5. **Multi-field extraction:** one answer can fill several fields. Claude Haiku with structured output, then Groq, then Gemini, then a rule-based extractor when there's no key.
6. **Evidence on every field:** the quoted source words, a confidence score and a playable audio clip.
7. **Prompts:**
   - missing required questions ("Vaccination ka sawaal baaki hai")
   - contradictions from the rules in the survey file
   - out-of-range values
8. **Voice corrections and commands:** "income 12 hazaar karo", "agla sawaal", "khatam karo".
9. **Review screen:** the interviewer reads everything back and confirms by voice ("haan") or a tap.
10. **Export:** CSV (codes, labels, evidence, clip URL) and JSON.
11. **Demo mode:** a scripted interview plays end to end with no mic and no keys, so judges always see the full flow.
12. **Key status:** a small indicator on screen shows which providers are live and which say "key not set".

### Out: kept for the finale
- importing ODK, SurveyCTO and Kobo forms
- continuous listening without the button
- offline sync
- supervisor dashboard
- fake-data detection
- logins

## 3. Timeline (IST)

| Phase | When | Goal | Exit check |
|---|---|---|---|
| **P0: scaffold and contracts** | 29 Nov, first 2 h | Repo, Docker, empty app on :3000, `/api/health`, API contract and survey file frozen | `docker compose up` shows the home screen and CI is green |
| **P1: parallel build** | 29 Nov, next ~8 h | Each owner builds their slice against the contract with mocks | Each slice runs on its own |
| **P2: integration (M1)** | 29 Nov, night | **The whole interview works by voice locally**, Hindi included | One full interview recorded and exported |
| **P3: polish and proof** | 30 Nov, 9 am–1 pm | Wispr-style polish, eval numbers, deploy, fresh-clone test | Live link works on a phone, and eval numbers are in `eval/results.md` |
| **P4: ship (M2)** | 30 Nov, 1 pm–6 pm | Record the demo, finish the deck, make the repo public, submit | Dashboard shows "verified" |

**Cut rule:** if M1 isn't working by 30 Nov at 9 am, cut, in this order:
1. server text-to-speech
2. voice commands, other than "haan"
3. the contradiction prompts beyond 2 rules

Never cut demo mode or the no-key start.

## 4. Task split

The task IDs match the GitHub issue titles.

### Aaryan: frontend, design, deploy, submission (`web/`)
| ID | Task | Phase | Depends on |
|---|---|---|---|
| A1 | Scaffold: `web/` (Vite, React, TS), `server/` (Express, TS), one Dockerfile, `docker-compose.yml` mapping 3000:3000, CI workflow | P0 | — |
| A2 | Design system per `docs/DESIGN.md`: tokens, fonts, Card, Button, StepBadge, FlowBar, FieldRow, Toast. **Run the design skills first** (see DESIGN.md) | P1 | A1 |
| A3 | Screens: Home, Consent, Interview, Review, Done/Export, Settings | P1 | A2 |
| A4 | Push-to-talk: MediaRecorder (Opus), hold or spacebar, live waveform in FlowBar, mic-permission errors | P1 | A1 |
| A5 | Browser fallbacks: Web Speech API transcript when there's no STT key; speechSynthesis for prompts | P1 | A4 |
| A6 | Demo mode: plays `survey/demo_script.json` turn by turn through the real UI | P2 | A3, N1 |
| A7 | Deploy to Render (Docker) with keys in host env; test the mic over HTTPS on Android Chrome | P3 | M1 |
| A8 | Submission: README for judges, make the repo public, upload to YouTube, submit the form | P4 | all |

### Nirbhay: backend, AI pipeline, deck (`server/`)
| ID | Task | Phase | Depends on |
|---|---|---|---|
| N1 | API exactly as in `docs/ARCHITECTURE.md` §4. Session store (SQLite via `node:sqlite`, file in `/data`), audio clip storage | P1 | A1 |
| N2 | Speech-to-text provider chain with 8 s timeouts and fallback; reports which provider served each turn | P1 | N1 |
| N3 | Extraction with Claude `claude-haiku-5-5` via `@anthropic-ai/sdk`, structured JSON output, evidence quotes; Groq LLM fallback | P1 | N1 |
| N4 | Rules engine in plain code: required, range, the consistency rules from the survey file, skip logic. Unit tests | P1 | — |
| N5 | Voice commands and corrections (intent in the extraction output) | P2 | N3 |
| N6 | Export to CSV and JSON | P2 | N1 |
| N7 | Pitch deck PDF (outline in §7) | P3–P4 | eval numbers from K2 |

### Kanav: GPU, evaluation, voice quality, demo video (`eval/`, `gpu-stt/`, `server/src/extract/rules.ts`)
| ID | Task | Phase | Depends on |
|---|---|---|---|
| K1 | Test set: about 40 answer clips (Hindi, Hinglish, plus Kannada or Tamil), recorded by the team and generated with text-to-speech, mixed with household and street noise; ground-truth JSON per clip | P1 (start now) | survey file |
| K2 | Eval harness: speech-to-text providers × extraction → field accuracy per language and noise level → `eval/results.md` (these numbers go in the deck) | P2–P3 | K1, N2, N3 |
| K3 | Local GPU speech-to-text service (`gpu-stt/`, faster-whisper large-v3 or IndicConformer), optional compose profile `gpu`, exposes `POST /transcribe` | P1 | — |
| K4 | No-key rule extractor for the demo survey: Hindi and English number words, choice keywords | P1 | survey file |
| K5 | Demo script and video: write `survey/demo_script.json`, act it (Kanav as respondent, Aaryan as interviewer), edit to ≤ 3:00 | P2–P4 | M1 |
| K6 | Fresh-clone test: clean machine, no `.env`, `docker compose up`, file issues for anything broken | P3 | A7 |

## 5. Keys and providers

| Variable | Used for | Required? |
|---|---|---|
| `ANTHROPIC_API_KEY` | Extraction (Claude Haiku), first choice | No. Falls back to Groq, then Gemini, then the rule extractor |
| `GEMINI_API_KEY` | Extraction fallback #1 and speech-to-text fallback (audio input) | No |
| `GEMINI_MODEL` | Gemini model id: set it to a current Flash model from Google's docs | No |
| `GROQ_LLM_MODEL` | Groq chat model id for extraction fallback #2 | No |
| `GROQ_API_KEY` | Whisper speech-to-text and the backup LLM | No |
| `SARVAM_API_KEY` | Saaras speech-to-text and Bulbul text-to-speech (best for Indian languages) | No |
| `LOCAL_STT_URL` | Team GPU Whisper (`gpu-stt/`), tried first. The URL is shared privately, never committed | No |
| `ELEVENLABS_API_KEY` | ElevenLabs Scribe speech-to-text and the spoken prompt voice | No |
| `LLM_MODEL` | Default `claude-haiku-5-5` | No |

**Yes, get the Claude API key.** Haiku is fast and cheap for per-turn extraction. Keys go only in your local `.env` and the Render dashboard. **Never in git.**

## 6. Deploy

- **Host:** Render web service built from the repo's Dockerfile, on a plan that doesn't sleep during judging, with HTTPS (the mic needs it).
- **Keys:** set as Render environment variables.
- **Smoke test after each deploy:** open the URL on an Android phone, run one Hindi turn, run demo mode, export a CSV.
- **Fallback host** if Render misbehaves: Railway or Fly.io, same Dockerfile.

## 7. Pitch deck outline (Nirbhay; plain text on every slide)

1. **Title:** "Survey Bol: the conversation fills the form."
2. **Problem:** India's in-person surveys (NFHS-4: about 6 lakh households, 789 field teams). Interviewers type while talking, which breaks rapport. Fatigue, rounding and fabricated answers are documented data-quality problems.
3. **Users:** survey interviewers, NGOs, research organisations, health programmes, students and PhD scholars, market research firms.
4. **Solution and flow:** push-to-talk turns, multi-field fill, evidence, prompts, export.
5. **Demo screenshots,** with captions written out as text.
6. **Proof:** eval numbers from `eval/results.md` (field accuracy by language and noise).
7. **Market:** who pays (research organisations, NGOs, market research firms already pay for survey tools), pricing per interviewer or per survey.
8. **Dependencies and risks:** Sarvam, Groq, Anthropic and browser APIs. What happens if each one fails or gets costly: fallback chain, local GPU Whisper, the rule extractor, a future on-device model.
9. **Competition:** typed survey tools (ODK, SurveyCTO, Kobo), AI phone-survey bots, audio auditors. We help the in-person interviewer, with any questionnaire.
10. **Launch plan:** pilot with one university fieldwork class and one NGO survey round, then the survey-agency partnerships, then support for importing ODK, SurveyCTO and Kobo forms.
11. **Privacy and consent:** consent screen, per-answer audio kept for checking, India's data protection law (DPDP).
12. **Team and the Wispr Flow note.**

## 8. Definition of done (check before submitting)

- [ ] `git clone` → `docker compose up` (no `.env`) → `localhost:3000` shows Home within 2 minutes
- [ ] Demo mode runs the full interview with no keys
- [ ] With keys: a Hindi interview works by voice, end to end, and exports a CSV
- [ ] `.env.example` complete. No secrets in the git history (`git log -p | grep -i "sk-"` is empty)
- [ ] Repo public, README has the run steps and the live link
- [ ] Video ≤ 3:00, unlisted or public on YouTube
- [ ] Deck PDF ≤ 10 MB, text-first
- [ ] Live link tested on a phone the same day
