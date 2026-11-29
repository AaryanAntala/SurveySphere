# UX brief (impeccable · shape), v2

**Core idea:** *one tap starts the interview; the form fills itself while you talk.* There's no button to hold per answer.

## 1. Job and audience

- **Mode:** Operate.
- **Users, weighted equally:**
  - a field interviewer on a phone
  - a researcher on a laptop
- **Respondent:** sits opposite. They speak but never touch the app.
- **Job:** have a normal conversation, glance at the form now and then, fix gaps before leaving, and export clean data.

## 2. The flow: three screens, one button

```
 START                      INTERVIEW (the form)                 DONE
 ┌──────────────────┐       ┌─────────────────────────────┐      ┌──────────────┐
 │ Household health │       │ ● Listening  04:12  ⏸  Finish│      │      ✓       │
 │ 12 questions     │       │ Ask next: Drinking water?    │      │ 12/12 filled │
 │                  │  tap  │ ─────────────────────────────│ Fin- │ 0 issues     │
 │ Respondent speaks│ ────▶ │ ✓ Household size     6       │ ish  │ [Download CSV]│
 │ [ Hindi      ▾ ] │       │   "ghar mein chhe log" ▶     │ ───▶ │ [New interview]│
 │ ☐ Consent given  │       │ ✓ Children in school 2       │      └──────────────┘
 │                  │       │ ! Income  ₹9,000 (unsure) ▶  │
 │      ( 🎤 )      │       │ ○ Drinking water   —         │
 │  Start interview │       │ ○ Toilet           —         │
 │   Try a demo     │       │          ...                 │
 └──────────────────┘       └─────────────────────────────┘
```

1. **Start:**
   - survey name
   - respondent's language: a searchable list of every language Wispr supports, defaulting to Hindi
   - a consent checkbox, which must be ticked to start
   - **one big round mic button, "Start interview"**
   - "Try a demo", which plays a sample interview with no mic and no keys
2. **Interview:** the screen *is* the form.
   - **Top bar:** a live "Listening" dot with a small waveform, a timer, **Pause** and **Finish**.
   - **"Ask next" line:** the first unanswered question, in the interviewer's language and the respondent's. It helps the interviewer without forcing an order.
   - **The form:** every question is visible.
     - **Unanswered:** grey with "—".
     - **Answered:** the value, plus the respondent's exact words and a ▶ button to replay them.
     - **Uncertain:** amber.
     - **Contradiction:** red, with the reason shown, for example "6 people but 7 children".
   - **Highlight:** a field that just filled briefly glows, so a rambling answer visibly fills 2–3 fields at once.
   - **Editing:** tap any field to edit it by hand. The AI never blocks.
   - **Prompts:** missing, contradiction and unclear prompts show as a small toast at the top and are spoken once. They never cover the form.
3. **Finish → check → Done:**
   - **Finish:** the form re-sorts, with problems first and still-missing questions next.
   - **Confirm:** "Confirm" button, or the interviewer says "haan".
   - **Done:** a tick, a summary, Download CSV, and New interview.

**Settings** sit behind a small gear icon on Start: provider status ("key not set") and the interviewer's interface language.

## 3. How listening works (what makes one button possible)

- After Start, the mic stays on until Pause or Finish.
- The app **cuts the audio at natural pauses**: about 1.2 s of silence, or every 20 s at most. Each piece is sent as a "turn".
- Both voices are transcribed. The interviewer's question is useful context: it tells the AI which question is being answered.
- Answers fill whichever fields they cover, in any order. Evidence is checked against the transcript as before.
- **Pause** stops listening for side conversations, phone calls or tea.

## 4. Direction (visual)

- Follows the pinned `docs/DESIGN.md` look: warm off-white, near-black ink, flat, Figtree.
- **The one bold element:**
  - **on Start:** the big black round mic button
  - **during the interview:** the black listening bar
- **Motion is spent on two moments only:** the live waveform, and a field filling in.

## 5. Phone vs laptop

- **Phone:** a single column, with the listening bar pinned at the top and Finish reachable.
- **Laptop (≥ 1024 px):**
  - **left:** the form, wide
  - **right, narrow:** the live transcript and prompts history, so the researcher can follow along
  - **shortcuts:** Space = Pause or Resume, ⌘↵ = Finish

## 6. States

- **Before listening:** mic permission, mic denied ("Allow the mic in Chrome settings", plus a "type answers instead" link)
- **While listening:** silence for a long time ("Still listening…"), a piece that filled nothing (ignored quietly), a provider falling back (a quiet toast)
- **Keys and network:** no keys (Start suggests the demo; browser speech recognition is used), offline (the "Can't reach server" banner)
- **End:** all done, and Finish with gaps (the missing questions listed, with "Finish anyway")

## 7. Anti-goals

Chat bubbles, dashboards, card grids, modals for normal steps, emoji used as icons, and the Wispr name or logo.
