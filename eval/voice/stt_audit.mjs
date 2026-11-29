// Respondent answers spoken by Sarvam's native voices → real server turns (per-clip STT + extraction).
import { readFileSync } from 'node:fs'
const B = (process.env.BASE ?? 'http://localhost:3000') + '/api'
let cookie = ''
const j = async (m, u, b) => { const r = await fetch(B + u, { method: m, headers: { 'content-type': 'application/json', cookie }, body: b && JSON.stringify(b) }); if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0]; return r }
const tts = async (text, lang) => { const r = await fetch('https://api.sarvam.ai/text-to-speech', { method: 'POST', headers: { 'api-subscription-key': process.env.SARVAM_API_KEY, 'content-type': 'application/json' }, body: JSON.stringify({ text, language_code: `${lang}-IN`, model: 'bulbul:v3', output_audio_codec: 'mp3' }) }); return Buffer.from((await r.json()).audios[0], 'base64') }
await j('POST', '/auth/login', { username: process.env.SURVEY_USER, password: process.env.SURVEY_PASS })
const f = (await (await j('GET', '/forms')).json()).find((x) => Object.values(x.title)[0] === (process.env.FORM ?? 'Village health check'))
const form = await (await j('GET', `/forms/${f.id}`)).json()
const qPeople = form.questions.find((q) => q.type === 'int').id, qRation = form.questions.find((q) => q.type === 'yes_no').id
let pass = 0, total = 0
for (const [name, voice, a1, a2] of JSON.parse(readFileSync(process.argv[2]))) {
  const picked = name.startsWith('hi-picked') ? 'hi' : name === 'hinglish' ? 'hi' : voice
  const s = await (await j('POST', '/sessions', { formId: f.id, language: picked, consent: true })).json()
  const row = []
  for (const [text, q, want] of [[a1, qPeople, 6], [a2, qRation, true]]) {
    const fd = new FormData(); fd.append('audio', new Blob([await tts(text, voice)], { type: 'audio/mpeg' }), 'a.mp3'); fd.append('askedQuestionId', q)
    const t0 = Date.now()
    const r = await (await fetch(`${B}/sessions/${s.id}/turns`, { method: 'POST', headers: { cookie }, body: fd })).json()
    const got = r.session?.answers?.[q]?.value
    const ok = got === want; total++; if (ok) pass++
    row.push(`${ok ? 'OK ' : 'BAD'} ${Date.now() - t0}ms [${r.log?.[0]?.language}] "${r.transcript}" → ${JSON.stringify(got)} (${r.llmProvider})`)
  }
  console.log(`${name.padEnd(20)} ${row.join('  |  ')}`)
}
console.log(`\n${pass}/${total} filled correctly`)
