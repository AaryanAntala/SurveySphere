// Eval harness: every test-set clip x noise level -> each STT provider -> each extractor -> field accuracy.
// Run from the repo root: npx --prefix server tsx eval/run.mts   (writes eval/results.md; transcripts cached in eval/out/)
// Build the audio first with: python eval/make_testset.py
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { extractRules, type Extraction, type Survey } from '../server/src/extract/rules.ts'
import { llms } from '../server/src/extract/index.ts'
import { providers } from '../server/src/stt/index.ts'
import { verifyUpdates } from '../server/src/sessions.ts'

const ROOT = import.meta.dirname
const survey: Survey = JSON.parse(readFileSync(path.join(ROOT, '../survey/health_household_v1.json'), 'utf8'))
const items: Item[] = JSON.parse(readFileSync(path.join(ROOT, 'testset.json'), 'utf8')).items
const LEVELS = ['clean', 'low', 'high'] as const
const GROUPS: Record<string, string> = { hi: 'Hindi', hg: 'Hinglish', kn: 'Kannada', ta: 'Tamil' }
const LEVEL_NAMES = { clean: 'clean', low: 'noise 10 dB', high: 'noise 3 dB' }

type Item = { id: string; lang: string; asked: string | null; text: string; expect: Record<string, unknown> }
type Stt = { name: string; ready: boolean; paceMs?: number; transcribe: (file: string, lang: string, item: Item) => Promise<string> }
// `only`: the STT rows this extractor runs on (LLM calls cost quota, so not every row gets them).
type Extractor = { name: string; ready: boolean; only?: string[]; extract: (text: string, item: Item) => Promise<Extraction> }

const LOCAL = process.env.LOCAL_STT_URL || 'http://localhost:8000'
const gpu = await fetch(`${LOCAL}/health`).then((r) => (r.ok ? r.json() : null), () => null)
const STT: Stt[] = [
  // Upper bound: the exact words spoken, so extraction is measured without STT errors.
  { name: 'reference text', ready: true, transcribe: async (_f, _l, it) => it.text },
  { name: 'local Whisper large-v3 (GPU)', ready: !!gpu,
    transcribe: async (file, lang) => {
      const form = new FormData()
      form.append('audio', new Blob([readFileSync(file)], { type: 'audio/webm' }), path.basename(file))
      form.append('language', lang)
      const r = await fetch(`${LOCAL}/transcribe`, { method: 'POST', body: form })
      if (!r.ok) throw new Error(`local STT ${r.status}`)
      return (await r.json()).text
    } },
  // Cloud providers, called exactly as the server calls them. Gemini audio is left out to save its quota.
  ...providers.filter((p) => ['elevenlabs', 'groq-whisper'].includes(p.name)).map((p) => ({
    name: p.name === 'elevenlabs' ? 'ElevenLabs Scribe' : 'Groq Whisper',
    ready: p.ready(),
    transcribe: async (file: string, lang: string) => {
      return p.run(readFileSync(file), 'audio/webm', lang, AbortSignal.timeout(30_000))
    },
    paceMs: p.name === 'groq-whisper' ? 3_100 : 0, // Groq's free Whisper allows 20 requests a minute
  })),
]
// The v2 prompt is ~2.5k tokens a call and Groq's free tier allows 8k tokens a minute, so the LLMs only get the
// reference row (extraction quality without STT errors). The rules extractor runs on every row.
const LLM_ROWS = ['reference text']
const llmCache: Record<string, Record<string, { r: Extraction; ms: number }>> = {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const EXTRACTORS: Extractor[] = [
  { name: 'rules (no key)', ready: true, extract: async (t, it) => extractRules(survey, t, it.asked) },
  // The server's LLMs with its prompt and schema. Results are cached in eval/out/ so a rerun costs nothing;
  // a call that fails 3 times (rate limit) is left out of the score and retried on the next run.
  // EVAL_LLMS=gemini picks which LLMs run (the team shares one Groq key and its per-minute token budget).
  ...llms.filter((l) => (process.env.EVAL_LLMS ?? 'groq,gemini').split(',').includes(l.name)).map((l): Extractor => {
    const file = path.join(ROOT, 'out', `llm-${l.name}.json`)
    const cache = (llmCache[l.name] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})
    return {
      name: l.name === 'groq' ? 'Groq LLM' : 'Gemini', ready: l.ready(),
      only: LLM_ROWS,
      extract: async (t, it) => {
        const key = `${it.asked}|${t}`
        for (let i = 0; !cache[key] && i < 3; i++) {
          const t0 = performance.now()
          try {
            const r = await l.run({ survey: survey as any, answers: {}, askedQuestionId: it.asked ?? undefined, transcript: t, language: it.lang }, AbortSignal.timeout(30_000))
            cache[key] = { r: r as unknown as Extraction, ms: Math.round(performance.now() - t0) }
            writeFileSync(file, JSON.stringify(cache, null, 1))
            if (l.name === 'groq') await sleep(20_000) // stay under Groq's free 8k tokens a minute
          } catch (e) {
            console.error(l.name, it.id, (e as Error).message.slice(0, 120))
            await sleep(15_000)
          }
        }
        if (!cache[key]) throw new Error('no result')
        return cache[key].r
      },
    }
  }),
]
const llmMs = (ex: Extractor, t: string, it: Item) => ex.only ? llmCache[ex.name === 'Groq LLM' ? 'groq' : 'gemini']?.[`${it.asked}|${t}`]?.ms : undefined

const matches = (got: unknown, want: unknown) =>
  Array.isArray(want) ? typeof got === 'string' && want.some((w) => got.toLowerCase().includes(String(w).toLowerCase())) : got === want
const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN)
const p90 = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(xs.length * 0.9))] : NaN)
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '—')

mkdirSync(path.join(ROOT, 'out'), { recursive: true })
const out: string[] = []
const now = new Date().toISOString().slice(0, 16).replace('T', ' ')
out.push('# Eval results', '', `Generated ${now} UTC by \`eval/run.mts\` on ${items.length} answers x 3 noise levels (\`eval/testset.json\`).`, '')
out.push('**Field accuracy** = expected fields filled with the right value / all expected fields. A range ("आठ-दस हज़ार") counts as right at its midpoint; a text field counts as right if it contains an accepted spelling.')
out.push('**Wrong fills** = fields filled that the answer did not contain, or filled with a wrong value. These are worse than misses: the interviewer may not notice them.', '')

for (const stt of STT.filter((s) => s.ready)) {
  const cacheFile = path.join(ROOT, 'out', `stt-${stt.name.replace(/\W+/g, '_')}.json`)
  const cache: Record<string, { text: string; ms: number }> = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {}
  for (const it of items)
    for (const level of LEVELS) {
      const key = `${it.id}.${level}`
      const file = path.join(ROOT, 'audio', `${key}.webm`)
      if (cache[key] || !existsSync(file)) continue
      const t0 = performance.now()
      const text = await stt.transcribe(file, it.lang, it).catch((e) => (console.error(key, e.message), null))
      if (text === null) continue // a failed call is not an empty transcript: retry it on the next run
      cache[key] = { text, ms: Math.round(performance.now() - t0) }
      if (stt.paceMs) await sleep(stt.paceMs)
      writeFileSync(cacheFile, JSON.stringify(cache, null, 1))
    }

  for (const ex of EXTRACTORS.filter((e) => e.ready && (!e.only || e.only.includes(stt.name)))) {
    out.push(`## STT: ${stt.name} · extraction: ${ex.name}`, '')
    out.push(`| Language | ${LEVELS.map((l) => LEVEL_NAMES[l]).join(' | ')} | Wrong fills |`, `|---|${LEVELS.map(() => '---:').join('|')}|---:|`)
    const total = Object.fromEntries(LEVELS.map((l) => [l, { right: 0, all: 0 }]))
    let wrongTotal = 0
    const exMs: number[] = []
    let failed = 0
    for (const [prefix, group] of Object.entries(GROUPS)) {
      const cells: string[] = []
      let wrong = 0
      for (const level of LEVELS) {
        let right = 0
        let all = 0
        for (const it of items.filter((i) => i.id.startsWith(prefix))) {
          const c = cache[`${it.id}.${level}`]
          if (!c) continue
          const t0 = performance.now()
          const res = await ex.extract(c.text, it).catch(() => null)
          if (!res) { failed++; continue }
          // Score what the app would save: the server checks the evidence and converts values to the question's type.
          const got = Object.fromEntries(verifyUpdates(survey as any, c.text, res.updates as any).filter((u) => u.confidence >= 0.6).map((u) => [u.questionId, u.value]))
          exMs.push(llmMs(ex, c.text, it) ?? performance.now() - t0)
          for (const [q, want] of Object.entries(it.expect)) {
            all++
            if (matches(got[q], want)) right++
            else if (q in got) wrong++
          }
          wrong += Object.keys(got).filter((q) => !(q in it.expect)).length
        }
        total[level].right += right
        total[level].all += all
        cells.push(all ? `${pct(right, all)} (${right}/${all})` : '—')
      }
      wrongTotal += wrong
      out.push(`| ${group} | ${cells.join(' | ')} | ${wrong} |`)
    }
    out.push(`| **All** | ${LEVELS.map((l) => `**${pct(total[l].right, total[l].all)}**`).join(' | ')} | ${wrongTotal} |`, '')
    const sttMs = Object.values(cache).map((c) => c.ms)
    out.push(`Latency per answer: STT median ${median(sttMs)} ms, p90 ${p90(sttMs)} ms · extraction median ${median(exMs).toFixed(1)} ms, p90 ${p90(exMs).toFixed(1)} ms.`, '')
    if (failed) out.push(`${failed} answers left out: the extractor failed 3 times (rate limit or timeout).`, '')
  }
}

const skipped = [...STT, ...EXTRACTORS].filter((p) => !p.ready).map((p) => p.name)
if (skipped.length) out.push(`Not run (service down or key not set): ${skipped.join(', ')}.`, '')
out.push('## Caveats', '')
// The GPU's settings, never its URL (the team tunnel URL is private).
if (gpu) out.push(`- GPU row: ${gpu.model} on ${gpu.device}, beam ${gpu.beam ?? 5}, ${/localhost|gpu-stt/.test(LOCAL) ? 'on this machine' : 'through the team tunnel (network time included)'}.`)
out.push('- LLMs (Groq, Gemini) are scored on the reference row only, with the v2 prompt (speakers + translations): Groq’s free tier allows 8k tokens a minute. With the v1 prompt, ElevenLabs → Groq scored 98 / 96 / 96% (#68). Claude is not run (no key in the eval). Gemini audio STT and Sarvam are not run.')
out.push('- The clips are neural TTS voices with mixed-in noise, not field recordings. Real voices will score lower. Team recordings go in `eval/audio/team/` (see `eval/README.md`).')
out.push('- Fields below 0.6 confidence are not counted as filled: the app shows them amber and re-asks.')
writeFileSync(path.join(ROOT, 'results.md'), out.join('\n') + '\n')
console.log(out.join('\n'))
