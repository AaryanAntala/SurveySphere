// Contrast check for the light and dark tokens in src/styles/tokens.css (WCAG 2.x ratios).
// Run: node scripts/contrast.mjs   Exits 1 if any pair is below its minimum.
import fs from 'node:fs'

const css = fs.readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8')
const block = (sel) => css.slice(css.indexOf(sel)).split('}')[0]
const read = (src) => Object.fromEntries([...src.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]))
const light = read(block(':root {'))
const themes = { light, dark: { ...light, ...read(block(":root[data-theme='dark'] {")) } }

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
// color-mix(in srgb, a p%, b): what the CSS uses for tints on ink surfaces
const mix = (a, p, b) => hex(rgb(a).map((v, i) => v * p + rgb(b)[i] * (1 - p)))
const lum = (h) => {
  const [r, g, b] = rgb(h).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

// [foreground, background, minimum, what it is]. 7 = body text goal, 4.5 = text, 3 = UI edges/icons/focus.
const pairs = (t) => [
  [t.ink, t.bg, 7, 'body text on page'],
  [t.ink, t.surface, 7, 'body text on surface'],
  [t.ink, t['surface-2'], 7, 'body text on surface-2'],
  [t.ink, t.raised, 7, 'body text on menu/sheet'],
  [t['ink-2'], t.bg, 4.5, 'secondary text on page'],
  [t['ink-2'], t.surface, 4.5, 'secondary text on surface'],
  [t['ink-2'], t['surface-2'], 4.5, 'secondary text on surface-2'],
  [t['ink-3'], t.bg, 4.5, 'muted text on page'],
  [t['ink-3'], t.surface, 4.5, 'muted text on surface'],
  [t['ink-3'], t['surface-2'], 4.5, 'muted text on surface-2'],
  [t['ink-3'], t.raised, 4.5, 'muted text on menu/sheet'],
  [t.bg, t.ink, 7, 'text on ink (buttons, question card)'],
  [mix(t.bg, 0.78, t.ink), t.ink, 4.5, 'body text on ink panel (78% mix)'],
  [mix(t.bg, 0.64, t.ink), t.ink, 4.5, 'dim text on ink card (64% mix)'],
  [mix(t.bg, 0.62, t.ink), t.ink, 4.5, 'dimmest text on ink card (62% mix)'],
  [t['ok-on-ink'], t.ink, 4.5, '"got it" on ink card'],
  [t.ok, t.bg, 4.5, 'OK text on page'],
  [t.ok, t['ok-bg'], 4.5, 'OK badge'],
  [t.ink, mix(t.ok, 0.16, t.surface), 4.5, 'OK/back-check pill (16% ok tint)'],
  [t.warn, t.bg, 4.5, 'amber text on page'],
  [t.warn, t['warn-bg'], 4.5, 'amber badge (Required, Back-check)'],
  [t.danger, t.bg, 4.5, 'red text on page'],
  [t.danger, t['danger-bg'], 4.5, 'red badge'],
  [t.danger, t.surface, 4.5, 'live transcript text on surface'],
  [t.live, t.bg, 3, 'live dot on page'],
  [t.live, t.ink, 3, 'live dot on listening bar'],
  [t['field-line'], t.bg, 3, 'input edge on page'],
  [t['field-line'], t.surface, 3, 'input edge on surface'],
  [t.ink, t.bg, 3, 'focus ring on page'],
  [t.ink, t['surface-2'], 3, 'focus ring on surface-2'],
  [t.ink, t.bg, 3, 'chart bar (voice) on page'],
  [t['chart-mid'], t.bg, 3, 'chart bar (transcript) on page'],
  [t['ink-4'], t.bg, 0, 'decorative: empty badges, typed bar'],
  [t.line, t.bg, 0, 'decorative: card edges'],
]

let failed = 0
for (const [name, t] of Object.entries(themes)) {
  console.log(`\n${name.toUpperCase()}\n${'ratio'.padStart(6)}  min  ${'fg'.padEnd(8)} ${'bg'.padEnd(8)} pair`)
  const rows = pairs(t).map(([fg, bg, min, what]) => ({ fg, bg, min, what, r: ratio(fg, bg) }))
  for (const { fg, bg, min, what, r } of rows) {
    const bad = r < min
    failed += bad
    console.log(`${r.toFixed(2).padStart(6)}  ${String(min).padEnd(3)}  ${fg} ${bg} ${what}${bad ? '  <-- FAIL' : ''}`)
  }
  const low = rows.filter((x) => x.min > 0).sort((a, b) => a.r - b.r)[0]
  console.log(`lowest required pair: ${low.r.toFixed(2)} (${low.what})`)
}
console.log(failed ? `\n${failed} pair(s) below minimum` : '\nall pairs pass')
process.exit(failed ? 1 : 0)
