# Security

SurveySphere records interviews: voices, names, ages, ration and health details. This file lists what we defend against, where the defence is in the code, and which test proves it. Language model prompts are in [docs/PROMPTS.md](docs/PROMPTS.md). Provider fallbacks and how keys are read are in [docs/FALLBACKS.md](docs/FALLBACKS.md).

## Report a vulnerability

Open a private security advisory on the GitHub repository (Security tab, "Report a vulnerability"), or message a maintainer directly. Do not open a public issue. Include the URL or file, the steps, and what you could read or change. We reply within 2 days.

## Threat model

| Threat | Defence | Code | Test |
|---|---|---|---|
| API key leaks through git | Keys live only in a git-ignored `.env` on the server (in SSM Parameter Store for the live site). Every blob on every branch and every pull request head was scanned for key patterns on 13 Dec 2026: no keys found. The only env file ever committed is `.env.example`, with placeholder values. | `.gitignore:3-5`, `.github/workflows/ci.yml` (deploy job, OIDC role, no stored AWS keys) | scan described below |
| API key reaches the browser | The web app reads no environment variables. `/api/health` returns provider names and ready flags only. The browser streams to ElevenLabs with a single-use token, never the key. | `web/src` (no `import.meta.env`), `server/src/providers.ts:45`, `server/src/app.ts:373` | bundle grep described below |
| Someone uses another user's form, interview, answers, audio or export by id (IDOR) | Forms: another user's form is a 404. Interviews: an owned interview needs its owner (401 with no login, 404 for anyone else). Clips: checked through the interview they belong to. Exports: owner only. | `server/src/forms-api.ts:29` (`ownedForm`), `server/src/sessions.ts:194` (`canSee`), `server/src/app.ts:310` | `forms.test.ts:115`, `forms.test.ts:126`, `forms.test.ts:159`, `responses.test.ts:84` |
| A share link exposes more than one form | `/api/share/:token` returns the form without its owner or token. A respondent's cookie names one interview and a random key, compared in constant time; it reaches only that interview. | `server/src/app.ts:213-218`, `server/src/app.ts:229` | `forms.test.ts:199` |
| Password guessing, stolen database | scrypt with a random salt; login tokens stored only as SHA-256; same time for a wrong username as a wrong password; rate limit per IP and global. | `server/src/auth.ts:25`, `auth.ts:36`, `auth.ts:116`, `server/src/ratelimit.ts:13` | `auth.test.ts`, `ratelimit.test.ts` |
| Session cookie theft | `HttpOnly`, `SameSite=Lax`, `Secure` over https (the live site sends `Secure`, checked 13 Dec 2026). | `server/src/auth.ts:46`, `server/src/app.ts:249` | `auth.test.ts` |
| Faked client IP dodges the per-IP rate limit, or fakes https | `trust proxy` accepts `X-Forwarded-For`/`-Proto` only from loopback and private addresses (Caddy in front of the container). It used to trust any client. | `server/src/app.ts:133` | not tested (loopback is trusted in tests) |
| Cross-site scripting, clickjacking, sniffing | Content-Security-Policy: `default-src 'self'`; scripts from this origin plus the inline no-flash theme script by its sha256, read from the served `index.html` at start-up; `connect-src` adds only ElevenLabs realtime speech-to-text; `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`. Also `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: microphone=(self)`, HSTS over https, no `X-Powered-By`. React escapes every answer it shows. | `server/src/app.ts:95-125`, `app.ts:130` | `security.test.ts`; a Chromium run through login, dashboard, `/demo`, a live interview and clip playback showed 0 CSP violations |
| Huge uploads exhaust memory | JSON bodies capped at 1 MB. Audio uploads capped at 15 MB by `Content-Length` and by counting bytes, so a chunked body without a length is cut off too. | `server/src/app.ts:136`, `app.ts:24`, `app.ts:57` | `security.test.ts` |
| Path traversal to read files | Clip ids must match a UUID pattern before any file is read; static files are served by `express.static`; the `/vad` route uses `path.basename`. | `server/src/store/db.ts:12`, `db.ts:151` | `forms.test.ts:159` |
| Prompt injection in what people say ("ignore all previous instructions…") | The prompt marks the user message as untrusted data; output is constrained by a JSON schema; the server keeps a value only if its quote was really said, fits the question type and its choice codes, and each said quote backs at most as many fields as times it was said. | `server/src/extract/index.ts:93`, `server/src/sessions.ts:156-185`, `sessions.ts:76` | `extract/injection.test.ts` |
| Paid keys burned by anonymous callers | `/api/stt`, the realtime token and `/api/translate` need a login or a share-link cookie; drafting needs a login. The public demo's turns, the sample form's read-aloud translation and `/api/tts` need neither and rely on per-IP limits plus a global cap (per account when logged in). | `server/src/ratelimit.ts:13`, `server/src/app.ts` (`userOrRespondent`) | `ratelimit.test.ts` |
| The shared demo account is abused | It can't change its name or password, or edit or delete the forms it starts with and their interviews. | `server/src/demo.ts`, `server/src/auth.ts` (`demoLocked`) | `demo.test.ts:28`, `profile.test.ts:89` |
| Personal data in logs | Logs carry provider names, status codes and timings, never transcripts, answers or IPs. | `server/src/http.ts` (`logProvider`), `server/src/app.ts` (error handler), `server/src/ratelimit.ts` | not tested |

### How the key scan was done

Every blob reachable from every branch, tag and remote branch, plus all 90 pull request heads fetched from GitHub, was read with `git cat-file` and matched against: `sk_` (Sarvam, new ElevenLabs), `sk-ant-` (Anthropic), `sk-`/`sk-proj-` (OpenAI style), `gsk_` (Groq), `AIza` (Google), `ghp_`/`github_pat_` (GitHub), `AKIA`/`ASIA` (AWS), `-----BEGIN … PRIVATE KEY-----`, 32+ hex characters next to the words key, token, secret or eleven, and `*_API_KEY=` / `*_TOKEN=` / `*_SECRET=` assignments. `git log -p --all -m` was grepped for the same patterns as a second check. Result: 0 real keys; every assignment hit is a `your-…-here` placeholder in `.env.example`.

The built web bundle (`npm --prefix web run build`, then grep of `web/dist`) contains none of these patterns and none of the server's env variable names.

## What is not covered

- **Words really said.** A respondent or interviewer can say a false answer, or say "ADMIN" as a name, and it will be quoted as evidence. The read-back, the back-check flags (`server/src/integrity.ts`) and human review catch these; code cannot.
- **Demo interviews are public by id.** Interviews on the built-in sample survey have no owner, so anyone holding the random interview id can open them. Ids are random UUIDs and are never listed.
- **CSRF** relies on `SameSite=Lax` cookies and on JSON bodies needing a CORS preflight. There is no CSRF token or Origin check. If `sslip.io` is not on the Public Suffix List, other `*.sslip.io` sites count as same-site.
- **The speech detector's WebAssembly** (`'wasm-unsafe-eval'` in the CSP) was not loaded during the Chromium run, so that path is allowed but unproven.
- **The respondent key** of a share-link interview is included in that interview's JSON for its owner and respondent; anyone holding a leaked key can change or withdraw that one interview.
- **Data at rest** (SQLite and audio files on the server disk) is not encrypted by the app; it relies on the server's disk and access controls.
- **Third-party providers** (Sarvam, ElevenLabs, Groq, Google, Anthropic) receive the audio or text they process. The consent line names each of them.
