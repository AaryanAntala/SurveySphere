# Fallbacks, timeouts and API keys

What happens when a provider has no key, times out or fails, what the user sees, and how keys are kept on the server.

Line numbers refer to the files as they are in this tree. All paths are under `server/src/` unless they start with `web/` or are at the repo root.

## Rules shared by every chain

- A provider without a key is skipped. `has()` (`providers.ts:5-9`) counts a key as set only when it is non-empty and is not an unchanged `.env.example` placeholder of the form `your-...-here`.
- Each call runs under `withTimeout` (`http.ts:6-14`), which aborts the request when the time is up.
- An error or a timeout moves on to the next provider. Logs hold only the provider name, a status code or fixed word, and the time taken (`logProvider`, `http.ts:30-36`).

## Timeouts

| What | Time | Where |
|---|---|---|
| Default per provider call (`PROVIDER_TIMEOUT_MS`) | 8 s, or the env value | `http.ts:3` |
| Speech-to-text, per provider per clip | 8 s (the default) | `stt/index.ts:217` |
| Language model, per provider (`LLM_TIMEOUT_MS`) | 4 s, or the env value | `extract/index.ts:199` |
| Form filling (`extract`) | 4 s + 8 ms per transcript character, at most +20 s | `extract/index.ts:357-358` |
| Claude client's own limit (no retries) | 8 s | `extract/index.ts:212`, `:221` |
| Form draft | 15 s | `extract/forms-ai.ts:177` |
| Transcript labelling | 45 s | `transcript.ts:143` |
| Whole-recording diarisation (ElevenLabs Scribe) | 180 s | `transcript.ts:68` |
| Sarvam text-to-speech | 8 s (the default) | `tts.ts:87` |
| ElevenLabs text-to-speech | 12 s, one retry after 700 ms on a 429 | `tts.ts:58`, `tts.ts:69-74` |
| Realtime token request | 5 s | `app.ts:381` |
| Self-hosted Whisper health check | 3 s, at most every 30 s | `providers.ts:13`, `providers.ts:20-23` |

The Claude client keeps its own 8 s limit, so a long form-filling call that has a larger budget still stops waiting for Claude after 8 s and moves on.

## 1. Speech-to-text, per clip

`transcribe` (`stt/index.ts:205-228`) tries the providers in the order given by `chainFor` (`stt/index.ts:196-201`). `chainFor` reorders the default list `providers` (`stt/index.ts:75-187`) by the respondent's language:

| Respondent language | Order |
|---|---|
| Indian languages other than English: `hi bn kn ml mr pa ta te gu as ur ne or` | Sarvam Saaras → ElevenLabs Scribe → self-hosted Whisper → Gemini → Groq Whisper |
| English (`en`) | Sarvam Saaras → ElevenLabs Scribe → self-hosted Whisper → Groq Whisper → Gemini |
| Any other language, or none | ElevenLabs Scribe → self-hosted Whisper → Sarvam Saaras → Groq Whisper → Gemini |

The language list is `SARVAM_LANGS` plus `or` (`stt/index.ts:39`, `:198`). Sarvam gets rank 0, Groq Whisper rank 2 except for English, and the rest keep their order (`stt/index.ts:199-200`). The header comment at `stt/index.ts:5-7` shows only the default order.

The language that picks the order is the session's language for live turns (`sessions.ts:438`), the language sent with the clip for `POST /api/stt` (`app.ts:364`), and the session's language for the after-interview transcript (`transcript.ts:97`).

- An empty transcript counts as silence: the chain stops there and asks no other provider (`stt/index.ts:203-204`, `:221`).
- When no provider returns words, `transcribe` returns `null` (`stt/index.ts:227`). A live turn then fails with 422 "Could not hear anything. Please try again, or type the answer." (`sessions.ts:446`); `POST /api/stt` fails with 422 "Could not hear anything" (`app.ts:365`). The audio of a failed turn is not kept (`sessions.ts:445-448`).
- The self-hosted Whisper is only tried when `LOCAL_STT_URL` is set (`stt/index.ts:105`). `/api/health` marks it unreachable when its `/health` check fails (`providers.ts:17-43`).

No-AI end: the browser's own speech recognition (`web/src/lib/listener.ts:41-43`, `:143-160`). The app picks it once, when listening starts, and only when `/api/health` reports no ready speech-to-text provider (`web/src/screens/Interview.tsx:619-620`). Its text is sent as the transcript and the turn records `browser` as the provider (`sessions.ts:447`). The start screen then says "No speech key set: using Chrome’s built-in speech recognition" (`web/src/screens/Start.tsx:134`). If the browser has no speech recognition either, the app shows "This browser can’t listen. Use Chrome, or tap values to type answers." (`web/src/screens/Interview.tsx:621`).

The browser recognition is not a per-clip fallback: when the server chain fails on one clip, that clip is not re-tried in the browser.

After the interview, the whole recording is split by voice with ElevenLabs Scribe (`transcript.ts:48-84`), then each turn is re-transcribed with the chain above (`transcript.ts:97`). If that fails for a turn, Scribe's text stays (`transcript.ts:98-100`).

## 2. Realtime speech-to-text token

`POST /api/stt/token` (`app.ts:372-386`):

- needs a login or a share-link respondent (`app.ts:374`, `app.ts:243-244`), and is rate-limited (`app.ts:375`);
- returns 404 "ElevenLabs key not set" when there is no key (`app.ts:377`);
- asks ElevenLabs for a single-use realtime token, with a 5 s limit (`app.ts:378-382`), and returns 502 if that fails (`app.ts:383`);
- sends the browser only the token and the model name (`app.ts:384`). The API key stays on the server.

In the browser, `RealtimeListener.token()` returns `null` on any failed response (`web/src/lib/realtime.ts:47-50`) and `start()` then returns `false` (`web/src/lib/realtime.ts:53-56`). The interview screen falls back to recording clips at each pause and sending them to the server chain, or to browser speech recognition when no server provider is ready (`web/src/screens/Interview.tsx:611-624`). The page's Content-Security-Policy allows connections only to this server and `api.elevenlabs.io` (`app.ts:109`).

## 3. Form filling (extraction)

`extractWith` (`extract/index.ts:339-355`) tries the language models in the order of `jsonLlms` (`extract/index.ts:207-302`), then the rule extractor:

| Step | Provider | Tried when | Model |
|---|---|---|---|
| 1 | Claude | `ANTHROPIC_API_KEY` is set (`extract/index.ts:210`) | `claude-haiku-5-5` unless `LLM_MODEL` is set (`extract/index.ts:215`) |
| 2 | Groq | `GROQ_API_KEY` is set (`extract/index.ts:231`) | rotates `qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b` (`extract/index.ts:233`); a model that answers 429 rests for `retry-after` or 10 s (`extract/index.ts:254-258`) |
| 3 | Self-hosted (`team-llm`, OpenAI-compatible) | `LOCAL_LLM_URL` is set (`extract/index.ts:269`); the code notes it is not running for the demo (`extract/index.ts:265-266`) | `qwen3:8b` unless `LOCAL_LLM_MODEL` is set (`extract/index.ts:276`) |
| 4 | Gemini | `GEMINI_API_KEY` is set (`extract/index.ts:292`) | `gemini-3.1-flash-lite` unless `GEMINI_MODEL` is set (`http.ts:43`) |
| 5 | Rule extractor, no key | always | `extractRules` (`extract/rules.ts:233`) |

- A provider fails on an error, a timeout, a Claude `refusal` or `max_tokens` stop (`extract/index.ts:223`), or JSON that does not parse. The next one is tried (`extract/index.ts:347-349`).
- The rule extractor is loaded at run time. If it cannot load, the result is "no updates" with no provider (`extract/index.ts:333-337`, `:351-352`). `/api/health` always lists `rules` as ready (`providers.ts:59`).
- Before any model, a bare command ("agla sawaal", "haan" on review) is matched by `detectCommand` (`commands.ts:89`), and a question read aloud fills nothing. Both skip the language model and work with no keys (`sessions.ts:452-459`).
- If `extract` throws, the turn keeps its transcript and fills nothing (`sessions.ts:476`).
- Every result, from a model or the rules, goes through `verifyUpdates` (`sessions.ts:477`). See `docs/PROMPTS.md`.
- The turn response names the provider that answered: `sttProvider` and `llmProvider` (`sessions.ts:518-519`).

## 4. Translation, transcript labelling and form drafting

`askJson` (`extract/index.ts:305-318`) uses the same four language models in the same order, with no rule step. It returns `null` when none answers.

| Task | Timeout per provider | When no model answers |
|---|---|---|
| Question translation, `translateForm` | 4 s | Missing text falls back to the form's language (`extract/forms-ai.ts:82-88`). The incomplete result is not cached, so the next request tries again (`extract/forms-ai.ts:89-90`). The interview screen ignores the error and reads the form's own labels (`web/src/screens/Interview.tsx:143-151`). |
| Short text translation, `translateText` | 4 s | `POST /api/translate` returns 503 "No model could translate right now" (`app.ts:349`). The consent is read in English (`web/src/screens/Start.tsx:49-50`). A free-text answer keeps the respondent's own words (`sessions.ts:139-140`). |
| Form draft, `draftForm` | 15 s | `POST /api/forms/draft` returns 503 "No AI provider is set up or answering, so a draft is not available" (`app.ts:188`). The editor shows that message (`web/src/screens/FormEditor.tsx:652`). |
| Transcript labelling, `label` | 45 s | Roles come from Scribe's own `agent`/`customer` labels (`transcript.ts:161`), else the voice that asks the most questions is the interviewer (`transcript.ts:162-168`). Lines get no translation and no question links. |

## 5. Text-to-speech

Server, `speak` (`tts.ts:30-44`):

| Language | Order |
|---|---|
| `hi bn ta te gu kn ml mr pa or en` (`tts.ts:6`) | Sarvam Bulbul → ElevenLabs (`tts.ts:37`) |
| Any other language | ElevenLabs only (`tts.ts:38`) |

- Audio is cached in memory, up to 300 clips (`tts.ts:10-12`, `:39-42`). A cached clip skips the rate limit (`app.ts:329`).
- When no provider returns audio, `POST /api/tts` returns 404 "TTS key not set" (`app.ts:334`). This also happens when keys are set but both providers failed.

No-AI end: the browser's `speechSynthesis`, in `web/src/lib/speak.ts:16-52`.

- A 404 from `/api/tts` switches the page to the browser voice until it is reloaded (`web/src/lib/speak.ts:27`).
- Any other failed response or network error uses the browser voice for that one call (`web/src/lib/speak.ts:28-44`).
- The browser voice gets the language tag, and a different pitch for interviewer and respondent (`web/src/lib/speak.ts:44-51`). A browser without `speechSynthesis` stays silent (`web/src/lib/speak.ts:44`).

## What the user sees

| Situation | What shows | Where |
|---|---|---|
| Server unreachable when the app loads | banner "Can’t reach the server. Check the connection, then reload." | `web/src/App.tsx:44`, `:57-61` |
| No speech-to-text key on the server | "No speech key set: using Chrome’s built-in speech recognition" | `web/src/screens/Start.tsx:134` |
| No server speech-to-text and no browser recognition | toast "This browser can’t listen. Use Chrome, or tap values to type answers." | `web/src/screens/Interview.tsx:621` |
| Nothing heard in a clip (422) | no message | `web/src/screens/Interview.tsx:277` |
| Turn route missing (404) or a local-only session | toast "Answer filling isn’t connected. Tap a value to type it." | `web/src/lib/api.ts:82`, `:91`; `web/src/screens/Interview.tsx:274-276` |
| A turn fails after retries | toast "One answer couldn’t be processed. It’s kept and retried when you finish." The turn is kept for retry. | `web/src/screens/Interview.tsx:254-257`, `:277` |
| Filling after the interview fails | toast "Couldn’t fill the form from the conversation. Tap values to fill them by hand." | `web/src/screens/Interview.tsx:804`, `:832` |
| Form draft fails | the server's message in the editor | `web/src/screens/FormEditor.tsx:652` |
| Server text-to-speech fails | the browser voice, no message | `web/src/lib/speak.ts:27-44` |
| A backup provider answered | nothing | see below |

The server sends `sttProvider` and `llmProvider` with every turn (`sessions.ts:518-519`) and the web app declares them (`web/src/lib/types.ts:95-96`), but no screen shows them. There is no provider chip and no "via backup" label in `web/src`. The `/api/health` provider list is used only to choose how to listen (`web/src/screens/Interview.tsx:609-620`) and for the start-screen message above.

## API keys

- Keys are read only on the server, from `process.env`, at the moment of each call: for example `extract/index.ts:212`, `:242`, `stt/index.ts:94`, `:135`, `:155`, `tts.ts:52`, `:92`, `http.ts:40`, `app.ts:377-380`. With Docker Compose, `.env` is passed as an optional `env_file` (`docker-compose.yml:7-9`).
- `has()` treats an empty key, or an unchanged `.env.example` placeholder (`your-...-here`), as not set (`providers.ts:5-9`).
- `.env` and `.env.*` are git-ignored; only `.env.example` is tracked (`.gitignore:3-5`).
- The web bundle reads no env vars: `web/src` has no `import.meta.env`, `process.env` or `VITE_` reference.
- `/api/health` returns only provider names, a `ready` flag and a `reason` (`no-key` or `unreachable`), never key values (`providers.ts:3`, `:35-36`, `:45-64`; route at `app.ts:149-155`).
- The ElevenLabs key never goes to the browser: realtime speech-to-text uses a single-use token (`app.ts:370-386`).
- The error handler logs only the error class and code, never request bodies (`app.ts:393-394`).

### Rate limits that protect the paid keys

`rateLimit` (`ratelimit.ts:13-39`) counts requests in fixed one-minute windows, in memory. Each caller gets a share (by account when logged in, by IP otherwise; the shared demo account counts by IP), and a global cap applies to everyone (`ratelimit.ts:25-29`). Over the limit, the server answers 429 with `Retry-After` (`ratelimit.ts:30-33`). Limits can be raised with env values (`ratelimit.ts:42`).

| Limiter | Per caller / global, per minute | Routes |
|---|---|---|
| `turns` (`ratelimit.ts:46`) | 240 / 1200 | `/api/sessions/:id/turns`, `/recording`, `/said`, `/api/stt` (`app.ts:256`, `:270`, `:284`, `:359`) |
| `tts` (`ratelimit.ts:47`) | 60 / 600 | `/api/tts` (not for cached audio), `/api/translate`, `/api/stt/token` (`app.ts:329`, `:343`, `:375`) |
| `sessions` (`ratelimit.ts:48`) | 30 / 300 | `POST /api/sessions` (`app.ts:245`) |
| `forms-ai` (`app.ts:174`) | 20 / 200 | `/api/forms/draft`, `/api/forms/:id/translate` (`app.ts:183`, `:194`) |
| `auth` (`auth.ts:123`) | 60 / 200 | login and signup |

The server trusts `X-Forwarded-For` only from a proxy on the same machine or private network (`app.ts:131-133`), so a client cannot fake its IP to get a new share. `/api/tts` and `/api/sessions/:id/turns` need no login: the rate limits are their guard (`app.ts:254-258`, `:325-329`).
