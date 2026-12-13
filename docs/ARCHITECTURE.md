# Architecture

## 1. Shape

```
 Phone / laptop browser (React PWA, port 3000)
   │  Start → mic stays on → client cuts audio at pauses (~1.2 s silence, max 20 s)
   │  → each segment POSTed as a turn (Opus clip, or Web Speech transcript when no STT key)
   ▼
 Node server (Express, TS)  ── same container serves the built web app + /api
   ├─ STT chain:   Indian languages: Sarvam Saaras → ElevenLabs Scribe → self-hosted Whisper (LOCAL_STT_URL) → Gemini (audio) → Groq Whisper → browser speech; English: Sarvam first, then Groq Whisper before Gemini; other languages: Scribe first
   ├─ Extraction:  Claude claude-haiku-5-5 → Groq LLM → Gemini → rule extractor (no key)
   ├─ Rules:       required / range / consistency / skip  (plain code, no AI)
   ├─ TTS:         Indian languages: Sarvam Bulbul → ElevenLabs; other languages: ElevenLabs → (client falls back to speechSynthesis)
   └─ Store:       SQLite (node:sqlite) + audio files in /data volume
```

- One Dockerfile does a multi-stage build: it builds `web/`, then copies `web/dist` into the server image.
- `docker-compose.yml` runs one service, `app`, with `ports: ["3000:3000"]` and a volume at `/data`. An optional `gpu-stt` service runs under `profiles: ["gpu"]`.
- **No key at all → the app still starts.** `/api/health` reports which providers are off, the UI shows "key not set", and demo mode and the browser fallbacks keep the flow usable.

## 2. Folders and owners

```
web/                 React + Vite + TS UI                 → Aaryan
server/src/
  index.ts           Express app, static web, routes      → Nirbhay (A1 scaffolds)
  stt/               provider chain                       → Nirbhay
  extract/llm.ts     Claude/Groq extraction               → Nirbhay
  extract/rules.ts   no-key rule extractor + number words → Kanav
  rules/engine.ts    validation + prompts                 → Nirbhay
  store/             sqlite + clips                       → Nirbhay
gpu-stt/             optional local Whisper service       → Kanav
eval/                test set, harness, results.md        → Kanav
survey/              questionnaire + demo script (CONTRACT, shared)
docs/                plan, architecture, design (CONTRACT, shared)
```

## 3. Survey file format (`survey/*.json`)

```ts
type Survey = {
  id: string; title: { en: string; hi: string }; version: number;
  questions: Question[];
  consistency: { id: string; when: string; message: { en: string; hi: string } }[]; // `when` = JS-safe expression over answers, true = problem
};
type Question = {
  id: string;                       // snake_case, stable, used as CSV column
  label: { en: string; hi: string };
  type: "int" | "text" | "choice" | "yes_no";
  required: boolean;
  min?: number; max?: number;       // int only
  choices?: { code: string; en: string; hi: string; aliases: string[] }[];
  showIf?: string;                  // expression; hidden question is not required
};
```

The rules engine evaluates expressions with a tiny safe evaluator over `answers` (comparison and arithmetic only, never `eval`).

## 4. API contract (frozen at P0; changes need a `contract` PR)

All JSON. Errors look like `{ error: { code, message } }`.

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `/api/health` | — | `{ ok: true, providers: { stt: Provider[], llm: Provider[], tts: Provider[] } }` where `Provider = { name, ready: boolean }` |
| GET | `/api/surveys` | — | `[{ id, title }]` |
| GET | `/api/surveys/:id` | — | `Survey` |
| POST | `/api/sessions` | `{ surveyId, language: "hi"\|"en"\|"kn"\|"ta"\|..., consent: true }` | `Session` |
| GET | `/api/sessions/:id` | — | `Session` |
| POST | `/api/sessions/:id/turns` | multipart: `audio` (webm/opus, optional), `transcript` (string, optional: Web Speech/demo), `askedQuestionId` (optional) | `TurnResult` |
| PATCH | `/api/sessions/:id/answers/:questionId` | `{ value }` (manual edit) | `Session` |
| POST | `/api/sessions/:id/confirm` | — | `Session` (status `confirmed`) |
| DELETE | `/api/sessions/:id` | — | `204`: respondent withdrew consent; the session, its answers and every audio clip are deleted (`404` if unknown) |
| GET | `/api/sessions/:id/export.csv` | — | CSV (one session). All-sessions export moved to `/api/forms/:id/export.csv` and `.zip` |
| GET | `/api/clips/:clipId` | — | audio |
| POST | `/api/tts` | `{ text, language }` | audio, or `404` if no TTS key (client uses speechSynthesis) |

```ts
type Answer = {
  questionId: string; value: string | number | boolean; code?: string; // choice code
  evidence: string;          // exact words from the transcript, in original language
  confidence: number;        // 0..1 ; < 0.6 shown amber + re-ask
  clipId?: string; turn: number; source: "voice" | "manual";
};
type Prompt = {
  kind: "missing" | "contradiction" | "range" | "unclear" | "confirm";
  questionId?: string; ruleId?: string;
  text: { en: string; hi: string };  // shown + spoken
};
type Session = {
  id: string; surveyId: string; language: string; status: "active" | "review" | "confirmed";
  answers: Record<string, Answer>; prompts: Prompt[]; turns: number; createdAt: string;
};
type TurnResult = {
  transcript: string; sttProvider: string | null; llmProvider: string | null;
  backup: string[];                  // providers that answered because a ready one before them failed
  updates: Answer[];                 // fields filled/changed this turn
  command?: "next" | "finish" | "confirm" | "undo" | null;
  session: Session;                  // full state after applying updates + rules
};
```

## 4b. Continuous listening (UX brief v2)

- There's one Start button and **no push-to-talk**.
- The client keeps the mic open and runs a simple energy-based voice detector (Web Audio `AnalyserNode`). It closes a segment after about 1.2 s of silence, or at 20 s at most, and drops segments under 0.4 s or with no speech.
- **Each segment = one `POST /turns`.** Segments are sent in order, at most 2 at a time. The server applies them in arrival order using `turn` numbers.
- Both voices are transcribed. The extraction prompt says the transcript may contain the interviewer's question followed by the respondent's answer, and that **only the respondent's statements fill fields**.
- **Pause** stops capture. **Finish** flushes the last segment, then sets status to `review`.

## 5. Extraction (N3)

- **Input to the LLM:** survey questions (ids, types, choices with aliases), the current answers, `askedQuestionId`, the transcript and the language.
- **Output:** JSON schema `{ updates: [{questionId, value, code?, evidence, confidence}], command, unrelated: boolean }`.
- **Prompt rules:**
  - never guess: an unclear answer gets no update, or a confidence below 0.6
  - `evidence` must be a substring of the transcript (the server checks this and drops any update that fails)
  - convert number words in any language to digits
  - a range ("8–10 hazaar") becomes the midpoint, and the original words go in the evidence
  - corrections ("income 12 hazaar karo") overwrite the earlier value
  - chatter becomes `unrelated: true`
- **Code:** use the official `@anthropic-ai/sdk` with model `process.env.LLM_MODEL ?? "claude-haiku-5-5"`.
- **Fallbacks, in order:** Groq (OpenAI-compatible endpoint, model from `GROQ_LLM_MODEL`), then Gemini (official `@google/genai` SDK, model from `GEMINI_MODEL`), then the rule extractor. All four take the **same prompt and JSON schema** through one `extract()` interface, so swapping is one line. Skip any provider whose key is missing. 4 s timeout each (`LLM_TIMEOUT_MS`). Report the provider that answered as `llmProvider`.
- **Rules run after extraction, every turn.** The AI never decides validity.

## 6. Non-functional

- Turn latency target: **under 3 s** from releasing the button to the fields updating, with a provider timeout of 8 s.
- Clips are kept until export and served only by id.
- Consent is stored on the session.
- No respondent data goes into logs. Logs contain only ids, providers and timings.
