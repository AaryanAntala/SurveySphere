# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two primary users, weighted equally:

- **Field interviewers (enumerators):** for NGOs, government and health programmes, and research organisations. They hold an Android phone while interviewing a respondent face to face, often in a village home, standing or sitting on the floor, in uneven light and with background noise.
- **Students and PhD researchers doing fieldwork:** they often use a laptop or tablet on a table between themselves and the respondent.

The respondent is present but doesn't operate the app. They give consent, speak their answers, and may hear prompts read aloud.

## Product Purpose

Interviewers stop typing during interviews. The respondent answers in their own language, and the spoken answers fill the survey form live. One answer can fill several fields.

**Success means:**
- a full interview is completed with the interviewer's attention on the person, not the screen
- every filled value can be checked against the exact words and the audio it came from
- clean data is exported in research-ready codes

## Positioning

Typed survey tools (ODK, SurveyCTO, Kobo) make the interviewer type. AI phone-survey bots replace the interviewer. This product **helps the in-person interviewer**:
- the conversation fills any questionnaire
- every value carries its evidence (a quote and an audio clip)
- missing and contradictory answers are flagged while the respondent is still there

## Operating Context

- **Interview:**
  - The interviewer asks a question aloud and holds push-to-talk (a button or the Space key) while the respondent answers.
  - Fields update within about 3 seconds.
  - Prompts appear for missing questions, out-of-range values and contradictions.
- **Review and export:** the interviewer reviews the form, reads it back, confirms by voice ("haan") or a tap, and exports to CSV.
- **Consent:** must be captured before any recording.
- **Network and keys:** the network may be weak. The prototype must start and run its demo with no API keys.

## Capabilities and Constraints

- **Questionnaires:** JSON files (`survey/*.json`). The current one is a 12-question household health survey with English and Hindi labels and consistency rules.
- **Speech-to-text chain:** team GPU Whisper → ElevenLabs Scribe → Sarvam → Groq Whisper → Gemini → browser Web Speech. Text-to-speech: ElevenLabs, then Sarvam, then browser speechSynthesis.
- **Extraction chain:** Claude Haiku → Gemini → Groq → rule-based extractor.
- **Logic:** validation and consistency logic is plain code. The AI only extracts.
- **Languages:** respondent speech and the language picker should cover **every language Wispr Flow supports** (100+). The quality of each depends on what the speech-to-text provider supports: Sarvam is strongest for Indian languages, and Whisper covers the long tail. Prompt text exists in English and Hindi today. Other languages fall back to English prompt text, spoken through text-to-speech where available.
- **Deploy:** must run with `docker compose up` on port 3000 with no `.env`, and on a public HTTPS host.
- **Out of scope for the prototype:** form import (ODK, SurveyCTO, Kobo), continuous listening, offline sync, supervisor dashboard, logins.

## Brand Commitments

- **Name:** "Survey Bol" is a **placeholder. The name isn't final.** Keep it easy to swap (one constant for the product name, no name baked into the artwork).
- **Wispr Flow is a style reference only.** Never use Wispr's name, logo or assets.

## Evidence on Hand

- **What we have:** the questionnaire (`survey/health_household_v1.json`) and research notes on survey data-quality problems: NFHS-4 covered about 6 lakh households with 789 field teams, and interviewer effects, fatigue and rounding are documented problems.
- **What we don't have yet:**
  - user testimonials
  - pilots or customers
  - accuracy numbers (eval in progress, `eval/results.md`)

Don't invent any of these.

## Product Principles

1. **Attention belongs to the respondent.** The screen should need only glances, never sustained reading during an answer.
2. **Every value shows where it came from.** No AI value without its quote and clip. Nothing changes silently.
3. **Never block on AI.** Every field can be edited by hand, and every provider failure degrades to a working fallback.
4. **Catch problems while the respondent is still there.** Missing and contradictory answers surface during the interview, not afterwards.

## Accessibility & Inclusion

- WCAG AA contrast.
- Tap targets of 48 px or more for one-handed phone use.
- Full keyboard use on laptops (Space for push-to-talk).
- Respect reduced motion.
- Prompts are both shown and spoken.
- Respondent-facing text (consent) is readable in the respondent's language.
