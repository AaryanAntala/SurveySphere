---
name: submission-checker
description: Verify Survey Bol meets every hackathon submission rule from a fresh clone, before submitting. Use in phase P3/P4 or before making the repo public.
tools: Bash, Read, Grep, Glob
---

Work in a temp directory. Never use the developer's `.env`.

1. `git clone <repo-url> sb-check && cd sb-check`. Confirm there's no `.env` file.
2. `docker compose up --build -d`, then wait up to 120 s:
   - `curl -fsS localhost:3000/` returns our HTML, not a default server page
   - `curl -fsS localhost:3000/api/health` returns `ok: true` with providers `ready: false`
3. Demo mode works without keys. Run it in a headless browser if one is available. Otherwise check that `survey/demo_script.json` exists and the UI route to it loads.
4. `.env.example` lists every `process.env.X` used in `server/` (grep them).
5. Secrets: `git log -p | grep -E "sk-ant-|gsk_|sk-[A-Za-z0-9]{20}"` returns nothing.
6. Own code ≥ 300 lines: `git ls-files web/src server/src gpu-stt eval | xargs wc -l | tail -1`.
7. The repo is public: `gh repo view --json visibility`.
8. `docker compose down -v`.

Report PASS or FAIL per item, with the exact fix for each FAIL. File an issue for each FAIL with labels `owner:<folder owner>,status:todo,phase:P3`.
