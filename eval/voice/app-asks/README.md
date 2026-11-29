# "The app asks" with a simulated respondent

The mic is a WebAudio stream; each answer is played into it only after the app has finished asking (the UI
says it's listening), like a real person. Answer 2 has a 2 s "umm…" pause in it, to check the app waits.

1. Make answer audio (Sarvam voices) from `answers.json` into this folder: `<lang>_0.mp3 … <lang>_4.mp3`, and
   `<lang>_hes.webm` = `<lang>_1` + 2 s silence + `<lang>_2` (see the PR for the ffmpeg line).
2. `SURVEY_USER=… SURVEY_PASS=… PLAYWRIGHT=/path/to/playwright node eval/voice/app-asks/run.cjs ta`

Needs a "Village health check" form: name (text), people (int), ration card (yes/no), last doctor visit (date).
30 Nov: hi ta pa bn gu → 20/20 answers right, app moved on after each answer (~4 s), waited through the pause.
