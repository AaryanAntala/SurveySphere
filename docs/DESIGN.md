# Design: Wispr-style, calm and professional

**Goal:** the app should feel like Wispr Flow. It's quiet, warm, airy and confident, and voice is the hero.

**Rule:** this is a style reference only. **Never** use Wispr's logo, name or wordmark, or copy their assets. Our brand is "Survey Bol".

## Process: run the design skills before writing UI

Whoever builds UI (mainly Aaryan's agent) uses the design skills installed in their Claude Code **before and after** coding:

1. **`impeccable`:** shape the direction and screens first (hierarchy, flow, empty and error states, copy). Then audit and polish after building.
2. **`design-taste-frontend`:** avoid template-looking UI, and run its pre-flight check before merging.
3. **`emil-design-eng`:** micro-interactions for the FlowBar (press, record, process), field fill highlight, toasts.

If a teammate doesn't have these skills, follow this file as written. The tokens and rules below are the baseline either way. Every UI PR description says which skills ran and what changed because of them.

## Tokens (CSS variables in `web/src/styles/tokens.css`)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#FFFFFF` | page |
| `--surface` | `#F5F5F0` | cards, panels (warm off-white) |
| `--surface-2` | `#ECEBE4` | hover, inputs |
| `--ink` | `#111111` | headings, primary buttons, step badges |
| `--ink-2` | `#55554F` | body text |
| `--ink-3` | `#A3A39B` | disabled, placeholders, inactive badges |
| `--line` | `#E4E3DC` | hairlines |
| `--ok` | `#1F7A4D` | confirmed field tick |
| `--warn` | `#B7791F` | uncertain or needs check (amber) |
| `--danger` | `#B42318` | contradiction |
| `--radius-card` | `20px` | cards |
| `--radius-pill` | `999px` | buttons, FlowBar |
| shadow | none, or `0 1px 2px rgb(0 0 0 / 4%)` | keep it flat |

- **Font:** Figtree (Google Fonts), falling back to system-ui. Headings 600, body 400.
- **Type scale:** 32 / 24 / 18 / 16 / 14.
- **Spacing:** 4-point grid; cards have 24 px padding.
- **Motion:** 150–200 ms ease-out. The waveform animates only while recording. Respect `prefers-reduced-motion`.

## Signature components

- **StepBadge:** a black circle with a white number (inactive: `--ink-3`), as in the dashboard screenshot.
- **Card:** `--surface` fill, 20 px radius, no border, title 18/600 and body 16 in `--ink-2`.
- **MicButton (Start screen):** a large black circle with a mic icon and the label "Start interview". It's the only bold element on that screen.
- **ListenBar (Interview):** a black bar pinned to the top: a live dot, a small white waveform, a timer, Pause/Resume and Finish. When paused, the waveform is flat and the bar reads "Paused". See `docs/UX_BRIEF.md` (v2) for the full flow, which replaces the push-to-talk FlowBar.
- **FieldRow:** question label, filled value (large), and the evidence quote in small italics with a ▶ button to play the clip. The status dot is green when filled, amber when uncertain and red for a contradiction. A newly filled row gently highlights for 1 s.
- **PromptToast:** a top-centre pill, e.g. "Vaccination ka sawaal baaki hai", spoken aloud once.
- **KeyStatus:** a tiny dot row in the header ("STT · LLM · TTS"). Grey with "key not set" on hover.

## Screens

1. **Home:** a title, one Card per survey, "Start interview" (black pill button) and "Try demo" (outline pill).
2. **Consent:** a large readable consent text in the respondent's language, read aloud with one tap. "Respondent agrees" button. Language picker.
3. **Interview:** the main screen.
   - **Left on desktop, top on mobile:** questions as numbered StepBadges with progress, current question highlighted.
   - **Right, or below on mobile:** live FieldRows.
   - **Bottom:** the FlowBar. The last transcript shows faintly above it.
4. **Review:** all answers with their evidence. Amber and red items are pinned on top. "Read back" button, then "Confirm (or say haan)".
5. **Done:** a tick, a summary, "Download CSV" and "New interview".
6. **Settings:** language, provider status, demo mode toggle.

## UX rules

- **Mobile first:** the interviewer holds a phone, so tap targets are at least 48 px and the FlowBar stays reachable with a thumb.
- **No dead ends:**
  - mic denied → instructions plus a "type instead" box
  - provider down → a quiet toast, then fallback
- **Never block on AI.** The interviewer can always edit a field by tapping it.
- **Every AI value shows where it came from** (the evidence quote and clip). Nothing is silently changed.
- **Accessibility:** WCAG AA contrast, visible focus rings, ARIA labels on FlowBar states.
