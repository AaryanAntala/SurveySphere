# Voice audit

Checks the speech pipeline end to end against a running server, in many languages.

- `stt_audit.mjs`: respondent answers are spoken by Sarvam's native voices, sent as real interview turns, and
  checked for the detected language, the transcript and the filled value. Cases are in `cases.json`
  (language, voice, answer to "how many people", answer to "ration card?").
- `tts_audit.mjs`: each question is translated into a language, spoken by `/api/tts`, and Scribe says which
  language it hears. (Scribe mishears Punjabi as Hindi, so check `pa` by ear or with Sarvam.)

Needs a form with an int question and a yes/no question (default title "Village health check", or set `FORM`).

```bash
SURVEY_USER=you SURVEY_PASS=… node --env-file=.env eval/voice/stt_audit.mjs eval/voice/cases.json
SURVEY_USER=you SURVEY_PASS=… node --env-file=.env eval/voice/tts_audit.mjs hi,ta,te,pa,bn,mr,gu,kn,ml,or
```

Results on 30 Nov (main after #88): 24/24 filled, 12/12 transcripts in the right language and script.
