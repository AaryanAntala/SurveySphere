// Real human speech (Google FLEURS read sentences) → the app's own speech-to-text providers → WER and CER.
// Run from the repo root, after python -I eval/real/fetch_fleurs.py <dir>:
//   npx --prefix server tsx eval/real/run.mts <dir>        (writes eval/real/results.md; transcripts cached in eval/real/out/)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chainFor, providers } from '../../server/src/stt/index.ts'

const ROOT = import.meta.dirname
const ENV = path.join(ROOT, '../../.env')
if (existsSync(ENV)) process.loadEnvFile(ENV)
const AUDIO = process.argv[2]
if (!AUDIO || !existsSync(AUDIO)) throw new Error('usage: tsx eval/real/run.mts <audio dir from fetch_fleurs.py>')

type Clip = { lang: string; id: number; seconds: number; reference: string }
type Result = { text: string; ms: number }
const clips: Clip[] = JSON.parse(readFileSync(path.join(ROOT, 'clips.json'), 'utf8'))
const LANG_NAMES: Record<string, string> = { hi: 'Hindi', ta: 'Tamil', bn: 'Bengali', te: 'Telugu', mr: 'Marathi', kn: 'Kannada', gu: 'Gujarati', pa: 'Punjabi' }
const NAMES: Record<string, string> = { sarvam: 'Sarvam Saaras v4', elevenlabs: 'ElevenLabs Scribe', 'groq-whisper': 'Groq Whisper', gemini: 'Gemini' }
const PACE_MS: Record<string, number> = { 'groq-whisper': 3_100, gemini: 4_500 } // free tiers: 20 and ~15 requests a minute
const LEVELS = { clean: 'clean', low: '10 dB', high: '3 dB' } as const
type Level = keyof typeof LEVELS
const code = (c: Clip) => c.lang.split('_')[0]
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
// Error text goes to the console; make sure no key can ride along in it.
const secrets = ['SARVAM_API_KEY', 'ELEVENLABS_API_KEY', 'GROQ_API_KEY', 'GEMINI_API_KEY'].map((k) => process.env[k]?.trim()).filter(Boolean) as string[]
const redact = (s: string) => secrets.reduce((a, k) => a.split(k).join('***'), s).slice(0, 160)

// SKIP_STT=elevenlabs,… leaves providers out of a run (to save a nearly used-up free quota, say).
const skip = (process.env.SKIP_STT ?? '').split(',').filter((n) => n in NAMES)
const stt = providers.filter((p) => p.name in NAMES && p.ready() && !skip.includes(p.name))
// A key that is refused (401/402/403: wrong key, no credits) makes the app fall through to the next provider,
// so one probe call per provider decides which ones take part.
const refused: Record<string, string> = {}
const probe = readFileSync(path.join(AUDIO, clips[0].lang, `${clips[0].id}.clean.webm`))
for (const p of stt)
  await p.run(probe, 'audio/webm', code(clips[0]), AbortSignal.timeout(30_000)).catch((e) => {
    if (/failed: 40[123]$/.test((e as Error).message)) refused[p.name] = (e as Error).message
  })
const live = stt.filter((p) => !refused[p.name])
// The provider the app ends up using for each language: chainFor puts Sarvam first for Indian languages,
// then the next provider with a working key.
const first = Object.fromEntries([...new Set(clips.map(code))].map((l) => [l, chainFor(l, live)[0]?.name]))

mkdirSync(path.join(ROOT, 'out'), { recursive: true })
const cacheFile = (p: string) => path.join(ROOT, 'out', `${p}.json`)
const cache: Record<string, Record<string, Result>> = Object.fromEntries(
  stt.map((p) => [p.name, existsSync(cacheFile(p.name)) ? JSON.parse(readFileSync(cacheFile(p.name), 'utf8')) : {}]),
)
const failures: Record<string, string[]> = {}
// Rate limits are per provider, and up to three loops (noise levels) share one: each call books the next free slot.
const nextAt: Record<string, number> = {}
const pace = (p: string) => {
  const at = Math.max(Date.now(), nextAt[p] ?? 0)
  nextAt[p] = at + (PACE_MS[p] ?? 0)
  return sleep(at - Date.now())
}

// Same normalisation for reference and transcript: NFC, punctuation, symbols and zero-width marks to spaces,
// lowercase (only Latin letters have case here), collapse spaces. Numbers stay as written (digits vs words).
const norm = (s: string) => s.normalize('NFC').replace(/[\p{P}\p{S}\p{Cf}]/gu, ' ').toLowerCase().replace(/\s+/g, ' ').trim()
function edits<T>(a: T[], b: T[]): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}
// Numbers as values: digit groups with "1,000" → "1000", Indian-script digits (०-९, ০-৯, …) → ASCII.
const numbers = (s: string) =>
  (s.replace(/\p{Nd}/gu, (d) => (d >= '0' && d <= '9' ? d : String((d.codePointAt(0)! & 0x7f) - 0x66))).match(/\d(?:[\d,.]*\d)?/g) ?? []).map((n) => n.replace(/[,.]/g, ''))
const keptAll = (ref: string, hyp: string) => {
  const pool = numbers(hyp)
  return numbers(ref).every((n) => (pool.includes(n) ? (pool.splice(pool.indexOf(n), 1), true) : false))
}

assert(edits([...'kitten'], [...'sitting']) === 3 && norm('Hello, World।  “ok”') === 'hello world ok', 'scoring self-check')
assert(keptAll('१,२३४ लोग और 5', 'उनमें 1234 और ५ थे') && !keptAll('1940 में', 'उन्नीस सौ चालीस में'), 'numbers self-check')
function assert(ok: boolean, what: string) { if (!ok) throw new Error(what) }

// One sequential loop per provider and noise level, all loops at once. A failed call is retried on the next run;
// a clip that fails 3 times stops that loop, so a used-up daily quota is not hammered.
// CLEAN_ONLY=1 skips the noisy copies (to spend a provider's credits on clean audio only).
const levels = (Object.keys(LEVELS) as Level[]).filter((l) => l === 'clean' || !process.env.CLEAN_ONLY)
const jobs = live.flatMap((p) => levels.map((level) => ({ p, level })))
await Promise.all(
  jobs.map(async ({ p, level }) => {
    for (const c of clips) {
      if (level !== 'clean' && first[code(c)] !== p.name) continue
      const key = `${c.lang}/${c.id}.${level}`
      if (cache[p.name][key]) continue
      const audio = readFileSync(path.join(AUDIO, c.lang, `${c.id}.${level}.webm`))
      let ok = false, badClip = false
      for (let attempt = 1; attempt <= 3 && !ok && !badClip; attempt++) {
        await pace(p.name)
        const t0 = performance.now()
        try {
          const raw = await p.run(audio, 'audio/webm', code(c), AbortSignal.timeout(30_000)) // the app's language hint: the picked language
          cache[p.name][key] = { text: (typeof raw === 'string' ? raw : raw.text).trim(), ms: Math.round(performance.now() - t0) }
          writeFileSync(cacheFile(p.name), JSON.stringify(cache[p.name], null, 1))
          ok = true
        } catch (e) {
          const msg = redact((e as Error).message)
          console.error(p.name, key, `attempt ${attempt}:`, msg)
          badClip = /failed: 400$/.test(msg) // refused for this clip only (Sarvam: audio over 30 s), so skip it and go on
          if (attempt === 3 || badClip) (failures[p.name] ??= []).push(`${key}: ${msg}`)
          else await sleep(attempt * 10_000)
        }
      }
      if (!ok && !badClip) { (failures[p.name] ??= []).push(`stopped its ${level} loop after this clip`); break }
    }
  }),
)

type Score = { n: number; wErr: number; wRef: number; cErr: number; cRef: number; ms: number[]; numOk: number; numAll: number; long: number }
function score(p: string, level: Level, lang?: string): Score {
  const s: Score = { n: 0, wErr: 0, wRef: 0, cErr: 0, cRef: 0, ms: [], numOk: 0, numAll: 0, long: 0 }
  for (const c of clips.filter((x) => !lang || code(x) === lang)) {
    const r = cache[p]?.[`${c.lang}/${c.id}.${level}`]
    if (!r) continue
    const ref = norm(c.reference), hyp = norm(r.text)
    s.n++
    s.wErr += edits(ref.split(' '), hyp ? hyp.split(' ') : [])
    s.wRef += ref.split(' ').length
    s.cErr += edits([...ref], [...hyp])
    s.cRef += [...ref].length
    s.ms.push(r.ms)
    if ([...hyp].length > 1.5 * [...ref].length) s.long++ // the model repeated itself or added text
    if (numbers(c.reference).length) { s.numAll++; if (keptAll(c.reference, r.text)) s.numOk++ }
  }
  return s
}
const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : '—')
const cell = (s: Score, all: number) => (s.n ? `${pct(s.wErr, s.wRef)} / ${pct(s.cErr, s.cRef)}${s.n < all ? ` (${s.n}/${all})` : ''}` : 'not run')
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN)

const langs = [...new Set(clips.map(code))]
const perLang = (l: string) => clips.filter((c) => code(c) === l).length
const minutes = clips.reduce((a, c) => a + c.seconds, 0) / 60
const out: string[] = []
out.push('# Real speech results (Google FLEURS)', '')
out.push(`Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC by \`eval/real/run.mts\`: ${clips.length} clips (${langs.length} languages × ${clips.length / langs.length}), ${minutes.toFixed(1)} minutes of audio, sent to each provider the way the app sends it (Opus, the picked language as the hint). See [README.md](README.md) for what this measures and what it does not.`, '')
out.push('Each cell: **word error rate / character error rate**, lower is better. Rates are pooled over the clips (all errors / all reference words), after the same normalisation on both sides. A number after a cell, like (14/15), means some calls failed and were left out.', '')
out.push('## Clean audio', '', `| Language | ${stt.map((p) => NAMES[p.name]).join(' | ')} |`, `|---|${stt.map(() => '---:').join('|')}|`)
for (const l of langs) out.push(`| ${LANG_NAMES[l] ?? l} | ${stt.map((p) => cell(score(p.name, 'clean', l), perLang(l))).join(' | ')} |`)
out.push(`| **All** | ${stt.map((p) => `**${cell(score(p.name, 'clean'), clips.length)}**`).join(' | ')} |`, '')
for (const p of skip) out.push(`**${NAMES[p]} skipped** on this run (\`SKIP_STT\`).`, '')
for (const [p, msg] of Object.entries(refused))
  out.push(`**${NAMES[p]} did not run:** its key was refused on the probe call (\`${msg}\`). The app falls through to the next provider in that case, and so do the noise rows below.`, '')

out.push('## With noise (first-choice provider)', '', 'Household or street sounds mixed in at 10 dB and 3 dB signal-to-noise, with the same noise bed and mixer as `eval/make_testset.py`.', '')
out.push(`| Language | Provider | ${Object.values(LEVELS).join(' | ')} |`, `|---|---|${Object.keys(LEVELS).map(() => '---:').join('|')}|`)
for (const l of langs) out.push(`| ${LANG_NAMES[l] ?? l} | ${NAMES[first[l]]} | ${(Object.keys(LEVELS) as Level[]).map((lv) => cell(score(first[l], lv, l), perLang(l))).join(' | ')} |`)
const firsts = [...new Set(Object.values(first))]
if (firsts.length === 1) out.push(`| **All** | ${NAMES[firsts[0]]} | ${(Object.keys(LEVELS) as Level[]).map((lv) => `**${cell(score(firsts[0], lv), clips.length)}**`).join(' | ')} |`)
out.push('')

out.push('## Numbers and speed (clean audio)', '', '**Numbers kept** = clips whose reference has digits where every number came back as digits with the same value (Indian-script digits count). A number written out in words counts as lost; number words in the reference are not checked. **Too long** = transcripts more than 1.5 times the reference length: the model repeated a sentence or added text, which costs many errors at once.', '')
out.push('| Provider | Numbers kept | Too long | Median time per clip | Failed calls |', '|---|---:|---:|---:|---:|')
for (const p of stt) {
  const s = score(p.name, 'clean')
  out.push(`| ${NAMES[p.name]} | ${s.n ? `${s.numOk}/${s.numAll}` : '—'} | ${s.n ? `${s.long}/${s.n}` : '—'} | ${s.n ? `${(median(s.ms) / 1000).toFixed(1)} s` : '—'} | ${refused[p.name] ? 'key refused' : (failures[p.name] ?? []).filter((x) => !x.startsWith('stopped')).length} |`)
}
out.push('')
const failed = Object.entries(failures).flatMap(([p, xs]) => xs.map((x) => `- ${NAMES[p]} ${x}`))
if (failed.length) out.push('## Failed calls (this run)', '', ...failed, '')
writeFileSync(path.join(ROOT, 'results.md'), out.join('\n'))
console.log(out.join('\n'))
