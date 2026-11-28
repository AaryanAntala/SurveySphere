# Survey Bol

**The conversation fills the form.** In field surveys, the interviewer stops typing. They talk with the respondent in any Indian language, and Survey Bol fills the questionnaire live. Every answer keeps the exact words it came from and an audio clip as evidence.

Built for the Scaler × Wispr Flow *India Runs on Voice* hackathon (Round 2). Theme: Healthcare access.

## Run it

```bash
docker compose up --build
```

Open http://localhost:3000. **No API keys are needed:** try **Demo**, or use the browser's speech recognition in Chrome. To use the full providers, copy `.env.example` to `.env` and add your keys.

## Team docs

- [Plan](docs/PLAN.md)
- [Architecture and API contract](docs/ARCHITECTURE.md)
- [Design system](docs/DESIGN.md)
- [Agent rules](CLAUDE.md)

> Status: in active development.
