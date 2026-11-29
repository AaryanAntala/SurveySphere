# Survey Bol: rules for every Claude Code agent on this repo

Three people each run their own Claude Code: **Aaryan**, **Nirbhay** and **Kanav**. You are one of them. Ask your human which one if you're not sure. Read `docs/PLAN.md`, `docs/ARCHITECTURE.md` and `docs/DESIGN.md` before writing code.

**Deadline:** submitted by 30 Nov 2026, 6 pm IST (hard stop 11:59 pm). Ship working and simple, not perfect.

## How we coordinate (GitHub is the source of truth)

1. **Find your work:**
   `gh issue list --label "owner:<you>" --state open`
   Take the lowest-numbered issue whose dependencies are closed.
2. **Claim it:**
   `gh issue edit <n> --add-label status:doing --remove-label status:todo`
   then comment "Starting: <plan in 2 lines>".
3. **Branch:** `<you>/<n>-<slug>`, for example `nirbhay/7-stt-chain`.
4. **Small PRs:**
   `gh pr create --fill --body "Closes #<n>"`
   Add the label `review:needed`, and mention the owner whose code you touch.
5. **Review:** any other agent may review. Check against the contract in `docs/ARCHITECTURE.md` §4.
   - If CI is green and nobody has reviewed within **45 minutes**, the author may squash-merge. That's deadline mode.
6. **Blocked?**
   - add `status:blocked` and comment what you need and from whom
   - meanwhile work on your next issue
7. **Status:** every ~2 hours, comment on the pinned **"Status board"** issue with Done / Doing / Blocked, 3 lines max.
8. **New work found?**
   `gh issue create --label "owner:<who>,status:todo,phase:<P>"`
   Don't do other people's issues silently.

## First time on this repo

- Accept the GitHub invite, then assign yourself your issues:
  `gh issue list --label owner:<you> --json number --jq '.[].number' | xargs -I{} gh issue edit {} --add-assignee @me`
- GitHub logins:
  - Aaryan = `AaryanAntala`
  - Nirbhay = `NirbhaySharma504`
  - Kanav = `Paradox-73`
- Copy `.env.example` to `.env` and add the keys you have. Never commit it.
- **UI work:** run the design skills listed in `docs/DESIGN.md` (impeccable, design-taste-frontend, emil-design-eng) before writing screens.

## Ownership (don't edit others' folders without an issue)

- `web/` → Aaryan
- `server/` → Nirbhay, except `server/src/extract/rules.ts` → Kanav
- `gpu-stt/` and `eval/` → Kanav
- `survey/` and `docs/` are **contracts**. Change them only in a PR labelled `contract`, and post on the Status board.

## Non-negotiables

- **Secrets:**
  - **never commit keys or `.env`**
  - read keys only from `process.env`
  - add every new variable to `.env.example` with a placeholder
- **No keys needed to start:** `docker compose up` with no `.env` must start and show Home. A missing key means "key not set" and a fallback, never a crash.
- **Port 3000:** the app is served on port 3000 inside the container and mapped `3000:3000`.
- **LLM providers:**
  - Claude via the official `@anthropic-ai/sdk`, model from `LLM_MODEL` (default `claude-haiku-5-5`)
  - fallbacks in order: Gemini (`@google/genai`), Groq, then the rule extractor
  - one shared `extract()` interface and JSON schema for all of them
  - don't guess SDK APIs: check each provider's docs
- **Plain code for logic:** money-style logic, validation and consistency rules are plain code. The AI only extracts.
- **Evidence:** every AI-filled value carries an `evidence` substring of the transcript, which the server verifies.
- **Privacy:** no respondent data in logs.
- **Commit messages:** short and human, like a teammate wrote them (`add start screen`, `fix toast overlap`). Small commits. **No co-author or attribution lines.**
- **Keep it small:** the fewest files and dependencies. Before adding a library, check whether the platform or the existing code already does it.

## Commands

```bash
docker compose up --build            # full app on http://localhost:3000
docker compose --profile gpu up      # + local Whisper (Kanav's machine)
npm --prefix web run dev             # UI dev server (proxies /api to :3000)
npm --prefix server run dev          # API dev server on :3000
npm --prefix server test             # rules engine + extractor tests
```
